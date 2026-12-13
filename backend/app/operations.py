import asyncio
import csv
import io
import json
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .audit import record
from .auth import current, staff
from .db import db
from .gateway import Gateway
from .models import (
    Agent,
    AgentSession,
    Audit,
    Detection,
    Execution,
    Incident,
    Note,
    ToolExecution,
    User,
    now,
)
from .schemas import IncidentUpdate, NoteInput, RunInput
from .security import redact
from .telemetry import EXECUTIONS, bus
from .views import item, paging, require_row

router = APIRouter(tags=["operations"])
run_locks = [asyncio.Lock() for _ in range(32)]


def own(model, user):
    return model.user_id == user.id if user.role == "USER" else True


@router.post("/agents/{agent_id}/run")
async def run(agent_id: str, payload: RunInput, user=Depends(current), session=Depends(db)):
    async with run_locks[hash(user.id) % len(run_locks)]:
        # Release the transaction used by authentication before taking the per-user row lock.
        user_id = user.id
        await session.rollback()
        user = require_row(
            await session.scalar(select(User).where(User.id == user_id).with_for_update())
        )
        if not user.active:
            raise HTTPException(403, "The account is disabled.")
        agent = require_row(await session.get(Agent, agent_id))
        existing = None
        if payload.session_id:
            existing = require_row(
                await session.scalar(
                    select(AgentSession).where(
                        AgentSession.id == payload.session_id,
                        AgentSession.user_id == user.id,
                        AgentSession.agent_id == agent.id,
                    )
                )
            )
        gateway = Gateway(session, user)
        result = await gateway.run(
            agent,
            payload.prompt,
            requested_tool=payload.tool,
            arguments=payload.arguments,
            existing_session=existing,
        )
        data = await trace_view(session, result, user)
        await session.commit()
        for execution in data["executions"]:
            EXECUTIONS.labels(execution["decision"], execution["status"]).inc()
        bus.publish(
            "blocked" if result.decision == "BLOCK" else "execution", user.id, result.correlation_id
        )
        if gateway.incidents_created:
            bus.publish("incident", user.id, result.correlation_id)
        return data


@router.get("/executions")
async def executions(
    agent_id: str | None = None,
    decision: str | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(25, ge=1, le=100),
    user=Depends(current),
    session=Depends(db),
):
    query = select(Execution).where(own(Execution, user), Execution.parent_id.is_(None))
    if agent_id:
        query = query.where(Execution.agent_id == agent_id)
    if decision:
        query = query.where(Execution.decision == decision)
    return [
        item(row, "response", "details")
        for row in await session.scalars(paging(query, Execution, offset, limit))
    ]


async def trace_view(session, root, user):
    rows = list(
        await session.scalars(
            select(Execution)
            .where(
                Execution.correlation_id == root.correlation_id,
                own(Execution, user),
            )
            .order_by(Execution.created_at, Execution.id)
        )
    )
    tools = list(
        await session.scalars(
            select(ToolExecution)
            .where(ToolExecution.execution_id.in_([row.id for row in rows]))
            .order_by(ToolExecution.created_at, ToolExecution.id)
        )
    )
    return {
        "execution": item(root),
        "executions": [item(row) for row in rows],
        "tools": [item(tool) for tool in tools],
    }


@router.get("/executions/{execution_id}")
async def trace(execution_id: str, user=Depends(current), session=Depends(db)):
    root = require_row(
        await session.scalar(
            select(Execution).where(
                Execution.id == execution_id,
                own(Execution, user),
            )
        )
    )
    return await trace_view(session, root, user)


def event_query(search, category, severity, decision, correlation_id):
    query = select(Audit)
    if search:
        pattern = search[:120]
        query = query.where(
            or_(
                Audit.category.icontains(pattern, autoescape=True),
                Audit.correlation_id.icontains(pattern, autoescape=True),
                Audit.actor_id.icontains(pattern, autoescape=True),
            )
        )
    for value, column in [
        (category, Audit.category),
        (severity, Audit.severity),
        (decision, Audit.decision),
        (correlation_id, Audit.correlation_id),
    ]:
        if value:
            query = query.where(column == value)
    return query


@router.get("/audit")
async def audit(
    search: str = "",
    category: str = "",
    severity: str = "",
    decision: str = "",
    correlation_id: str = "",
    offset: int = Query(0, ge=0),
    limit: int = Query(25, ge=1, le=100),
    _=Depends(staff),
    session=Depends(db),
):
    query = event_query(search, category, severity, decision, correlation_id)
    total = await session.scalar(select(func.count()).select_from(query.subquery()))
    rows = await session.scalars(paging(query, Audit, offset, limit))
    return {"items": [item(row) for row in rows], "total": total}


@router.get("/audit/export")
async def export_audit(
    search: str = "",
    category: str = "",
    severity: str = "",
    decision: str = "",
    correlation_id: str = "",
    _=Depends(staff),
    session=Depends(db),
):
    query = event_query(search, category, severity, decision, correlation_id)
    bind = session.bind
    query = query.order_by(Audit.created_at.desc(), Audit.id.desc()).execution_options(
        yield_per=100
    )
    columns = [
        "id",
        "created_at",
        "category",
        "severity",
        "actor_id",
        "agent_id",
        "correlation_id",
        "decision",
        "demo",
        "data",
    ]

    async def lines():
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(columns)
        yield buffer.getvalue()
        async with AsyncSession(bind=bind) as export_session:
            stream = await export_session.stream_scalars(query)
            async for row in stream:
                buffer.seek(0)
                buffer.truncate(0)
                data = item(row)
                data["data"] = json.dumps(data["data"], ensure_ascii=False)
                writer.writerow([data[column] for column in columns])
                yield buffer.getvalue()

    return StreamingResponse(
        lines(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="agentguard-audit.csv"'},
    )


@router.get("/incidents")
async def incidents(
    severity: str = "",
    status: str = "",
    offset: int = Query(0, ge=0),
    limit: int = Query(25, ge=1, le=100),
    _=Depends(staff),
    session=Depends(db),
):
    query = select(Incident)
    if severity:
        query = query.where(Incident.severity == severity)
    if status:
        query = query.where(Incident.status == status)
    return [item(row) for row in await session.scalars(paging(query, Incident, offset, limit))]


@router.get("/incidents/{incident_id}")
async def incident(incident_id: str, _=Depends(staff), session=Depends(db)):
    row = require_row(await session.get(Incident, incident_id))
    notes = await session.scalars(
        select(Note).where(Note.incident_id == row.id).order_by(Note.created_at)
    )
    events = await session.scalars(
        select(Audit)
        .where(Audit.correlation_id == row.correlation_id)
        .order_by(Audit.created_at, Audit.id)
    )
    execution = await session.scalar(
        select(Execution).where(
            Execution.correlation_id == row.correlation_id, Execution.parent_id.is_(None)
        )
    )
    return {
        **item(row),
        "notes": [item(note) for note in notes],
        "events": [item(event) for event in events],
        "execution_id": execution.id if execution else None,
    }


@router.patch("/incidents/{incident_id}")
async def update_incident(
    incident_id: str, payload: IncidentUpdate, user=Depends(staff), session=Depends(db)
):
    row = require_row(await session.get(Incident, incident_id))
    previous = row.status
    row.status = payload.status
    record(
        session,
        "incident_status",
        user.id,
        row.agent_id,
        row.correlation_id,
        incident_id=row.id,
        previous=previous,
        status=row.status,
    )
    await session.commit()
    bus.publish("incident", row.user_id, row.correlation_id)
    return item(row)


@router.post("/incidents/{incident_id}/notes", status_code=201)
async def add_note(incident_id: str, payload: NoteInput, user=Depends(staff), session=Depends(db)):
    row = require_row(await session.get(Incident, incident_id))
    note = Note(incident_id=row.id, author_id=user.id, body=redact(payload.body))
    session.add(note)
    record(session, "incident_note", user.id, row.agent_id, row.correlation_id, incident_id=row.id)
    await session.commit()
    bus.publish("incident", row.user_id, row.correlation_id)
    return item(note)


@router.get("/dashboard")
async def dashboard(user=Depends(current), session=Depends(db)):
    base = [own(Execution, user), Execution.parent_id.is_(None)]
    decisions = dict(
        (
            await session.execute(
                select(Execution.decision, func.count()).where(*base).group_by(Execution.decision)
            )
        ).all()
    )
    relevant_exec = select(Execution.id).where(own(Execution, user))
    severities = dict(
        (
            await session.execute(
                select(Detection.severity, func.count())
                .where(Detection.execution_id.in_(relevant_exec))
                .group_by(Detection.severity)
            )
        ).all()
    )
    agents = list(await session.scalars(select(Agent).where(Agent.active.is_(True))))
    latency = await session.scalar(select(func.avg(Execution.latency_ms)).where(*base))
    opened = (
        None
        if user.role == "USER"
        else await session.scalar(
            select(func.count())
            .select_from(Incident)
            .where(Incident.status.in_(["Open", "Investigating"]))
        )
    )
    events = await session.scalars(
        select(Audit)
        .where(
            Audit.actor_id == user.id if user.role == "USER" else True,
            Audit.category.in_(["agent_execution", "detection", "tool_call", "incident_status"]),
        )
        .order_by(Audit.created_at.desc(), Audit.id.desc())
        .limit(7)
    )
    at = now()
    start = at - timedelta(hours=24)
    boundaries = [start + timedelta(hours=2 * i) for i in range(12)]
    bucket = case(
        *[
            (Execution.created_at < point + timedelta(hours=2), i)
            for i, point in enumerate(boundaries[:-1])
        ],
        else_=11,
    )
    points = dict(
        (
            await session.execute(
                select(bucket.label("bucket"), func.count())
                .where(*base, Execution.created_at >= start, Execution.created_at <= at)
                .group_by("bucket")
            )
        ).all()
    )
    return {
        "total_requests": sum(decisions.values()),
        "active_agents": sum(user.role != "USER" or user.role in agent.roles for agent in agents),
        "blocked_requests": decisions.get("BLOCK", 0),
        "detected_threats": sum(severities.values()),
        "open_incidents": opened,
        "average_latency_ms": round(float(latency or 0), 1),
        "decisions": decisions,
        "severities": severities,
        "requests_over_time": [
            {"timestamp": point.isoformat(), "count": points.get(i, 0)}
            for i, point in enumerate(boundaries)
        ],
        "recent_events": [item(e) for e in events],
    }
