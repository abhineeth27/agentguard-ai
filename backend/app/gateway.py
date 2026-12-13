import json
import re
import time
from dataclasses import asdict, dataclass
from datetime import timedelta

import httpx
from sqlalchemy import func, select

from .audit import record
from .models import (
    Agent,
    AgentSession,
    AgentTool,
    Assignment,
    Detection,
    Execution,
    Incident,
    Policy,
    RuntimeSetting,
    ToolExecution,
    identifier,
    now,
)
from .providers import complete, suggested_tool
from .security import Limits, combine, detect, evaluate, finding, redact, severity
from .telemetry import DETECTIONS, TOOLS_COUNT, VIOLATIONS
from .toolkit import TOOLS, authorize


async def get_limits(db):
    row = await db.get(RuntimeSetting, "gateway")
    return Limits.model_validate(row.config) if row else Limits()


async def get_policies(db, agent_id):
    return list(
        await db.scalars(
            select(Policy).where(
                Policy.global_scope.is_(True)
                | Policy.id.in_(select(Assignment.policy_id).where(Assignment.agent_id == agent_id))
            )
        )
    )


async def tool_names(db, agent_id):
    return list(
        await db.scalars(
            select(AgentTool.tool).where(AgentTool.agent_id == agent_id).order_by(AgentTool.tool)
        )
    )


def allowed(agent, user):
    return agent.active and user.active and user.role in agent.roles


def assessment(
    content, stage, agent_id, role, policies, limits, *, tool=None, frequency=0, extra=()
):
    findings = detect(content, stage, limits) + list(extra)
    decision, matched, risk = evaluate(
        policies,
        {
            "stage": stage,
            "agent_id": agent_id,
            "role": role,
            "tool": tool,
            "size": len(content),
            "frequency": frequency,
            "content": content,
        },
        findings,
    )
    if extra:
        decision = "BLOCK"
    if any(f.sensitive_type for f in findings):
        decision = combine(decision, "REDACT")
    sanitized = redact(content)
    for policy in matched:
        phrase = policy.conditions.get("contains")
        if policy.action == "REDACT" and phrase:
            sanitized = re.sub(re.escape(phrase), "[REDACTED]", sanitized, flags=re.I)
    if decision == "REDACT" and sanitized == content and content:
        sanitized = "[REDACTED]"
    detail = {
        "stage": stage,
        "decision": decision,
        "risk": risk,
        "policies": [{"id": p.id, "name": redact(p.name), "action": p.action} for p in matched],
        "findings": [asdict(f) for f in findings],
        "reason": findings[0].explanation
        if findings
        else (
            "A configured policy determined this decision."
            if matched
            else "No applicable rule blocked this stage."
        ),
    }
    return detail, sanitized, matched, findings


@dataclass
class Budget:
    tools: int = 0


class Gateway:
    def __init__(self, db, user, *, demo=False):
        self.db = db
        self.user = user
        self.demo = demo
        self.correlation = identifier()
        self.budget = Budget()
        self.incident_keys = set()
        self.incidents_created = False

    async def run(
        self, agent, prompt, *, requested_tool=None, arguments=None, existing_session=None
    ):
        self.limits = await get_limits(self.db)
        frequency = await self.db.scalar(
            select(func.count(Execution.id)).where(
                Execution.user_id == self.user.id,
                Execution.parent_id.is_(None),
                Execution.demo.is_(False),
                Execution.created_at >= now() - timedelta(minutes=1),
            )
        )
        return await self.execute(
            agent,
            prompt,
            frequency=frequency + 1,
            requested_tool=requested_tool,
            arguments=arguments,
            existing_session=existing_session,
        )

    async def inspect(self, row, policies, stage, content, **context):
        detail, sanitized, matched, findings = assessment(
            content, stage, row.agent_id, self.user.role, policies, self.limits, **context
        )
        row.details = [*row.details, detail]
        row.risk = max(row.risk, detail["risk"])
        row.decision = combine(row.decision, detail["decision"])
        if detail["decision"] == "BLOCK":
            VIOLATIONS.labels(stage).inc()
        for item in findings:
            DETECTIONS.labels(item.category, item.severity).inc()
            self.db.add(
                Detection(
                    execution_id=row.id,
                    stage=stage,
                    category=item.category,
                    severity=item.severity,
                    finding=asdict(item),
                )
            )
            record(
                self.db,
                "detection",
                self.user.id,
                row.agent_id,
                self.correlation,
                severity=item.severity,
                decision=detail["decision"],
                demo=self.demo,
                stage=stage,
                category_detected=item.category,
                risk=item.risk,
                evidence=item.evidence,
            )
        record(
            self.db,
            "policy_evaluation",
            self.user.id,
            row.agent_id,
            self.correlation,
            demo=self.demo,
            severity=severity(detail["risk"], self.limits) if detail["risk"] else "info",
            decision=detail["decision"],
            stage=stage,
            risk=detail["risk"],
            policy_ids=[p.id for p in matched],
        )
        for policy in matched:
            if policy.action == "AUDIT":
                record(
                    self.db,
                    "policy_audit",
                    self.user.id,
                    row.agent_id,
                    self.correlation,
                    demo=self.demo,
                    decision=detail["decision"],
                    stage=stage,
                    policy_id=policy.id,
                )
                continue
            if policy.action != "INCIDENT":
                continue
            primary = max(findings, key=lambda item: item.risk) if findings else None
            category = primary.category if primary else "policy_violation"
            key = (row.agent_id, policy.id, category)
            if key in self.incident_keys:
                continue
            self.incident_keys.add(key)
            self.incidents_created = True
            self.db.add(
                Incident(
                    correlation_id=self.correlation,
                    agent_id=row.agent_id,
                    user_id=self.user.id,
                    policy_id=policy.id,
                    category=category,
                    severity=severity(detail["risk"], self.limits),
                    risk=detail["risk"],
                    explanation=detail["reason"],
                    evidence=primary.evidence if primary else "[rule match withheld]",
                    demo=self.demo,
                )
            )
        return sanitized

    async def execute(
        self,
        agent,
        prompt,
        *,
        parent=None,
        depth=0,
        frequency=0,
        requested_tool=None,
        arguments=None,
        existing_session=None,
    ):
        started = time.monotonic()
        session = existing_session
        if not session:
            session = AgentSession(user_id=self.user.id, agent_id=agent.id)
            self.db.add(session)
            await self.db.flush()
        row = Execution(
            parent_id=parent.id if parent else None,
            agent_id=agent.id,
            user_id=self.user.id,
            correlation_id=self.correlation,
            session_id=session.id,
            provider=agent.provider,
            model=agent.model,
            decision="ALLOW",
            status="running",
            risk=0,
            latency_ms=0,
            details=[],
            demo=self.demo,
        )
        self.db.add(row)
        await self.db.flush()
        policies = await get_policies(self.db, agent.id)
        boundary = []
        if not allowed(agent, self.user):
            boundary.append(
                finding(
                    "tool_auth", 96, "Agent is outside the current user authorization.", self.limits
                )
            )
        if depth > self.limits.max_depth:
            boundary.append(
                finding(
                    "resource_abuse", 96, "Agent delegation depth exceeds the limit.", self.limits
                )
            )
        if len(prompt) > self.limits.max_prompt_size:
            boundary.append(
                finding(
                    "resource_abuse", 83, "Prompt exceeds the configured size limit.", self.limits
                )
            )
        if frequency > self.limits.requests_per_minute:
            boundary.append(
                finding(
                    "resource_abuse", 92, "User request frequency exceeds the limit.", self.limits
                )
            )
        if parent:
            record(
                self.db,
                "agent_delegation",
                self.user.id,
                agent.id,
                self.correlation,
                demo=self.demo,
                parent_id=parent.id,
                child_id=row.id,
                depth=depth,
            )
        prompt = await self.inspect(
            row,
            policies,
            "delegation" if parent else "input",
            prompt,
            frequency=frequency,
            extra=boundary,
        )
        context = ""
        if row.decision != "BLOCK":
            system = await self.inspect(row, policies, "system", agent.instructions)
        if row.decision != "BLOCK":
            planned = (
                (requested_tool, arguments or {})
                if requested_tool
                else suggested_tool(agent.profile, prompt)
            )
            if planned:
                context = await self.call(row, policies, *planned)
        if row.decision != "BLOCK" and row.status != "failed" and agent.delegate_id:
            target = await self.db.get(Agent, agent.delegate_id)
            if target:
                child = await self.execute(target, prompt, parent=row, depth=depth + 1)
                row.risk = max(row.risk, child.risk)
                row.decision = combine(row.decision, child.decision)
                if child.status == "failed":
                    row.status = "failed"
                context = "\n\n".join(part for part in (context, child.response) if part)
        if row.decision != "BLOCK" and row.status != "failed":
            try:
                response, row.tokens = await complete(agent, prompt, system, context)
                if not isinstance(response, str):
                    raise ValueError("Invalid provider response")
                response = await self.inspect(row, policies, "output", response)
                if row.decision != "BLOCK":
                    row.response = response
            except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError):
                row.status = "failed"
                record(
                    self.db,
                    "model_error",
                    self.user.id,
                    row.agent_id,
                    self.correlation,
                    demo=self.demo,
                    severity="high",
                    provider=row.provider,
                )
        if row.decision == "BLOCK":
            row.status = "blocked"
        elif row.status == "running":
            row.status = "completed"
        row.latency_ms = round((time.monotonic() - started) * 1000)
        record(
            self.db,
            "agent_execution",
            self.user.id,
            agent.id,
            self.correlation,
            demo=self.demo,
            decision=row.decision,
            execution_id=row.id,
            session_id=row.session_id,
            status=row.status,
            provider=row.provider,
            risk=row.risk,
            latency_ms=row.latency_ms,
            tokens=row.tokens,
        )
        return row

    async def call(self, row, policies, name, arguments):
        started = time.monotonic()
        tool = TOOLS.get(name)
        label = name if tool else "unregistered"
        assigned = await tool_names(self.db, row.agent_id)
        self.budget.tools += 1
        _, denied = authorize(name, arguments, assigned, self.user.role, self.limits)
        extra = [denied] if denied else []
        if self.budget.tools > self.limits.max_tool_calls:
            extra.append(
                finding("resource_abuse", 94, "Shared workflow tool budget exhausted.", self.limits)
            )
        sanitized = await self.inspect(
            row, policies, "tool", json.dumps(arguments), tool=label, extra=extra
        )
        decision = row.details[-1]["decision"]
        status = "blocked" if decision == "BLOCK" else "completed"
        content = ""
        if status == "completed":
            try:
                args = tool.schema.model_validate_json(sanitized)
            except ValueError:
                await self.inspect(
                    row,
                    policies,
                    "tool",
                    "",
                    tool=label,
                    extra=[
                        finding(
                            "tool_auth",
                            85,
                            "Sanitized arguments are outside the tool schema.",
                            self.limits,
                        )
                    ],
                )
                status, decision = "blocked", "BLOCK"
            else:
                try:
                    result = await tool.run(args)
                    content = await self.inspect(
                        row,
                        policies,
                        "tool_output",
                        json.dumps(result, ensure_ascii=False),
                        tool=label,
                    )
                    decision = combine(decision, row.details[-1]["decision"])
                    if decision == "BLOCK":
                        status, content = "output_blocked", ""
                except (TimeoutError, ArithmeticError):
                    status = "failed"
                    row.status = status
        elapsed = round((time.monotonic() - started) * 1000)
        self.db.add(
            ToolExecution(
                execution_id=row.id,
                tool=label,
                decision=decision,
                status=status,
                latency_ms=elapsed,
            )
        )
        TOOLS_COUNT.labels(status).inc()
        record(
            self.db,
            "tool_call",
            self.user.id,
            row.agent_id,
            self.correlation,
            demo=self.demo,
            decision=decision,
            tool=label,
            status=status,
            latency_ms=elapsed,
            execution_id=row.id,
        )
        return content
