from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError

from .audit import record
from .auth import admin, current, public, staff
from .db import db
from .gateway import allowed, assessment, get_limits, get_policies, tool_names
from .models import Agent, AgentTool, Assignment, Policy, Refresh, RuntimeSetting, User
from .schemas import AgentInput, PolicyInput, SimInput, UserUpdate
from .security import Limits, finding, redact
from .toolkit import TOOLS, authorize
from .views import item, require_row

router = APIRouter(tags=["configuration"])


async def commit(session):
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(409, "Configuration conflicts with an existing record.") from exc


@router.get("/agents")
async def list_agents(user=Depends(current), session=Depends(db)):
    agents = await session.scalars(select(Agent).order_by(Agent.name))
    return [
        await agent_view(session, row, user.role)
        for row in agents
        if user.role != "USER" or allowed(row, user)
    ]


async def agent_view(session, row, role):
    data = item(row, "instructions")
    data["can_run"] = row.active and role in row.roles
    if role == "ADMIN":
        data["instructions"] = row.instructions
    data["tools"] = await tool_names(session, row.id)
    if role != "USER":
        data["policy_ids"] = list(
            await session.scalars(select(Assignment.policy_id).where(Assignment.agent_id == row.id))
        )
    if role == "USER":
        data["tools"] = [name for name in data["tools"] if role in TOOLS[name].roles]
    return data


async def save_agent(payload, row, session, actor):
    if any(tool not in TOOLS for tool in payload.tools):
        raise HTTPException(422, "An assigned tool is unknown.")
    for policy_id in set(payload.policy_ids):
        require_row(await session.get(Policy, policy_id))
    if payload.delegate_id:
        require_row(await session.get(Agent, payload.delegate_id))
        if payload.delegate_id == row.id:
            raise HTTPException(422, "An agent cannot delegate directly to itself.")
    for key, value in payload.model_dump(exclude={"tools", "policy_ids"}).items():
        setattr(
            row,
            key,
            redact(value)
            if isinstance(value, str) and key in {"name", "description", "instructions"}
            else value,
        )
    session.add(row)
    try:
        await session.flush()
    except IntegrityError as exc:
        raise HTTPException(409, "Agent name is already in use.") from exc
    await session.execute(delete(AgentTool).where(AgentTool.agent_id == row.id))
    await session.execute(delete(Assignment).where(Assignment.agent_id == row.id))
    session.add_all([AgentTool(agent_id=row.id, tool=name) for name in sorted(set(payload.tools))])
    session.add_all(
        [Assignment(agent_id=row.id, policy_id=key) for key in sorted(set(payload.policy_ids))]
    )
    record(session, "agent_config", actor.id, row.id, active=row.active)
    await commit(session)
    return await agent_view(session, row, actor.role)


@router.post("/agents", status_code=201)
async def create_agent(payload: AgentInput, actor=Depends(admin), session=Depends(db)):
    return await save_agent(payload, Agent(owner_id=actor.id), session, actor)


@router.put("/agents/{agent_id}")
async def update_agent(
    agent_id: str, payload: AgentInput, actor=Depends(admin), session=Depends(db)
):
    return await save_agent(
        payload, require_row(await session.get(Agent, agent_id)), session, actor
    )


@router.get("/tools")
async def tools(actor=Depends(current)):
    return [
        {
            "name": name,
            "description": tool.description,
            "roles": sorted(tool.roles),
            "scope": tool.scope,
            "timeout": tool.timeout,
            "schema": tool.schema.model_json_schema(),
        }
        for name, tool in TOOLS.items()
        if actor.role == "ADMIN" or actor.role in tool.roles
    ]


@router.get("/policies")
async def list_policies(_=Depends(admin), session=Depends(db)):
    return [
        item(row)
        for row in await session.scalars(select(Policy).order_by(Policy.priority.desc(), Policy.id))
    ]


async def save_policy(payload, row, actor, session):
    for key, value in payload.model_dump(exclude_none=True).items():
        if key in {"name", "description"}:
            value = redact(value)
        setattr(row, key, value)
    # Policy literals must not become a place to persist credentials.
    literal = row.conditions.get("contains")
    if literal and redact(literal) != literal:
        raise HTTPException(422, "Use a sensitive-data condition in place of a literal secret.")
    session.add(row)
    try:
        await session.flush()
    except IntegrityError as exc:
        raise HTTPException(409, "Policy name is already in use.") from exc
    record(
        session, "policy_config", actor.id, policy_id=row.id, action=row.action, enabled=row.enabled
    )
    await commit(session)
    return item(row)


@router.post("/policies", status_code=201)
async def create_policy(payload: PolicyInput, actor=Depends(admin), session=Depends(db)):
    return await save_policy(payload, Policy(), actor, session)


@router.put("/policies/{policy_id}")
async def update_policy(
    policy_id: str, payload: PolicyInput, actor=Depends(admin), session=Depends(db)
):
    return await save_policy(
        payload, require_row(await session.get(Policy, policy_id)), actor, session
    )


@router.delete("/policies/{policy_id}", status_code=204)
async def delete_policy(policy_id: str, actor=Depends(admin), session=Depends(db)):
    row = require_row(await session.get(Policy, policy_id))
    await session.delete(row)
    record(session, "policy_deleted", actor.id, policy_id=row.id)
    await commit(session)


@router.post("/policy-simulation")
async def simulate(payload: SimInput, _=Depends(admin), session=Depends(db)):
    agent = require_row(await session.get(Agent, payload.agent_id))
    limits = await get_limits(session)
    extra = []
    if payload.stage in {"input", "delegation"}:
        if not agent.active or payload.role not in agent.roles:
            extra.append(
                finding("tool_auth", 96, "Agent is outside the role authorization.", limits)
            )
        if (
            len(payload.content) > limits.max_prompt_size
            or payload.frequency > limits.requests_per_minute
        ):
            extra.append(
                finding("resource_abuse", 92, "Configured request limit exceeded.", limits)
            )
    if payload.stage == "tool" and payload.tool:
        import json

        try:
            arguments = json.loads(payload.content)
        except ValueError:
            arguments = None
        _, denied = authorize(
            payload.tool, arguments, await tool_names(session, agent.id), payload.role, limits
        )
        if denied:
            extra.append(denied)
    detail, sanitized, _, _ = assessment(
        payload.content,
        payload.stage,
        agent.id,
        payload.role,
        await get_policies(session, agent.id),
        limits,
        tool=payload.tool,
        frequency=payload.frequency,
        extra=extra,
    )
    return {**detail, "preview": sanitized if detail["decision"] != "BLOCK" else None}


@router.get("/settings")
async def read_settings(_=Depends(staff), session=Depends(db)):
    return await get_limits(session)


@router.put("/settings")
async def update_settings(payload: Limits, actor=Depends(admin), session=Depends(db)):
    await session.merge(RuntimeSetting(id="gateway", config=payload.model_dump()))
    record(session, "settings_changed", actor.id, fields=sorted(payload.model_fields_set))
    await commit(session)
    return payload


@router.get("/users")
async def list_users(offset: int = Query(0, ge=0), _=Depends(admin), session=Depends(db)):
    return [
        public(u)
        for u in await session.scalars(select(User).order_by(User.email).offset(offset).limit(50))
    ]


@router.put("/users/{user_id}")
async def update_user(user_id: str, payload: UserUpdate, actor=Depends(admin), session=Depends(db)):
    if user_id == actor.id:
        raise HTTPException(422, "You cannot change your own access.")
    target = require_row(await session.get(User, user_id))
    target.role, target.active = payload.role, payload.active
    if not target.active:
        await session.execute(
            update(Refresh).where(Refresh.user_id == user_id).values(revoked=True)
        )
    record(
        session, "user_access", actor.id, target_id=user_id, role=target.role, active=target.active
    )
    await commit(session)
    return public(target)
