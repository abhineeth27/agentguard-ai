from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def now():
    return datetime.now(UTC)


def identifier():
    return str(uuid4())


class Base(DeclarativeBase):
    pass


class Record:
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=identifier)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


class User(Record, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(Text)
    role: Mapped[str] = mapped_column(String(20), default="USER")
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Refresh(Record, Base):
    __tablename__ = "refresh_tokens"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    digest: Mapped[str] = mapped_column(String(64), unique=True)
    expires: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)
    family: Mapped[str] = mapped_column(String(36), index=True)


class Agent(Record, Base):
    __tablename__ = "agents"
    name: Mapped[str] = mapped_column(String(120), unique=True)
    description: Mapped[str] = mapped_column(Text)
    instructions: Mapped[str] = mapped_column(Text)
    provider: Mapped[str] = mapped_column(String(20))
    model: Mapped[str] = mapped_column(String(120))
    profile: Mapped[str] = mapped_column(String(20))
    roles: Mapped[list] = mapped_column(JSON)
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    delegate_id: Mapped[str | None] = mapped_column(ForeignKey("agents.id"))
    active: Mapped[bool] = mapped_column(Boolean)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class AgentTool(Base):
    __tablename__ = "agent_tools"
    agent_id: Mapped[str] = mapped_column(
        ForeignKey("agents.id", ondelete="CASCADE"), primary_key=True
    )
    tool: Mapped[str] = mapped_column(String(50), primary_key=True)


class Policy(Record, Base):
    __tablename__ = "security_policies"
    name: Mapped[str] = mapped_column(String(120), unique=True)
    description: Mapped[str] = mapped_column(Text)
    priority: Mapped[int] = mapped_column(Integer)
    roles: Mapped[list] = mapped_column(JSON)
    stage: Mapped[str] = mapped_column(String(20))
    conditions: Mapped[dict] = mapped_column(JSON)
    action: Mapped[str] = mapped_column(String(16))
    enabled: Mapped[bool] = mapped_column(Boolean)
    global_scope: Mapped[bool] = mapped_column(Boolean)


class Assignment(Base):
    __tablename__ = "agent_policies"
    agent_id: Mapped[str] = mapped_column(
        ForeignKey("agents.id", ondelete="CASCADE"), primary_key=True
    )
    policy_id: Mapped[str] = mapped_column(
        ForeignKey("security_policies.id", ondelete="CASCADE"), primary_key=True
    )


class AgentSession(Record, Base):
    __tablename__ = "agent_sessions"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.id"))


class Execution(Record, Base):
    __tablename__ = "agent_executions"
    __table_args__ = (Index("ix_execution_user_time", "user_id", "created_at"),)
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("agent_executions.id"), index=True)
    correlation_id: Mapped[str] = mapped_column(String(36), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.id"), index=True)
    session_id: Mapped[str] = mapped_column(ForeignKey("agent_sessions.id"))
    provider: Mapped[str] = mapped_column(String(20))
    model: Mapped[str] = mapped_column(String(120))
    decision: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(16))
    risk: Mapped[int] = mapped_column(Integer)
    latency_ms: Mapped[int] = mapped_column(Integer)
    tokens: Mapped[int | None] = mapped_column(Integer)
    response: Mapped[str | None] = mapped_column(Text)
    demo: Mapped[bool] = mapped_column(Boolean, default=False)
    details: Mapped[list] = mapped_column(JSON, default=list)


class ToolExecution(Record, Base):
    __tablename__ = "tool_executions"
    execution_id: Mapped[str] = mapped_column(ForeignKey("agent_executions.id"), index=True)
    tool: Mapped[str] = mapped_column(String(50))
    decision: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(16))
    latency_ms: Mapped[int] = mapped_column(Integer)


class Detection(Record, Base):
    __tablename__ = "security_detections"
    execution_id: Mapped[str] = mapped_column(ForeignKey("agent_executions.id"), index=True)
    stage: Mapped[str] = mapped_column(String(20))
    category: Mapped[str] = mapped_column(String(30), index=True)
    severity: Mapped[str] = mapped_column(String(12))
    finding: Mapped[dict] = mapped_column(JSON)


class Incident(Record, Base):
    __tablename__ = "security_incidents"
    correlation_id: Mapped[str] = mapped_column(String(36), index=True)
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.id"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    policy_id: Mapped[str | None] = mapped_column(
        ForeignKey("security_policies.id", ondelete="SET NULL")
    )
    category: Mapped[str] = mapped_column(String(30))
    severity: Mapped[str] = mapped_column(String(12), index=True)
    risk: Mapped[int] = mapped_column(Integer)
    explanation: Mapped[str] = mapped_column(Text)
    evidence: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="Open", index=True)
    demo: Mapped[bool] = mapped_column(Boolean, default=False)


class Note(Record, Base):
    __tablename__ = "incident_notes"
    incident_id: Mapped[str] = mapped_column(ForeignKey("security_incidents.id"), index=True)
    author_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    body: Mapped[str] = mapped_column(Text)


class Audit(Record, Base):
    __tablename__ = "audit_events"
    category: Mapped[str] = mapped_column(String(40), index=True)
    severity: Mapped[str] = mapped_column(String(12), index=True)
    actor_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True)
    agent_id: Mapped[str | None] = mapped_column(ForeignKey("agents.id"))
    correlation_id: Mapped[str] = mapped_column(String(36), index=True)
    decision: Mapped[str | None] = mapped_column(String(10), index=True)
    data: Mapped[dict] = mapped_column(JSON)
    demo: Mapped[bool] = mapped_column(Boolean, default=False)


class TestCase(Record, Base):
    __tablename__ = "security_test_cases"
    name: Mapped[str] = mapped_column(String(120), unique=True)
    category: Mapped[str] = mapped_column(String(30))
    description: Mapped[str] = mapped_column(Text)
    sample: Mapped[dict] = mapped_column(JSON)
    expected: Mapped[str] = mapped_column(String(10))


class TestResult(Record, Base):
    __tablename__ = "security_test_results"
    case_id: Mapped[str] = mapped_column(ForeignKey("security_test_cases.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    actual: Mapped[str] = mapped_column(String(10))
    passed: Mapped[bool] = mapped_column(Boolean)
    duration_ms: Mapped[int] = mapped_column(Integer)
    details: Mapped[dict] = mapped_column(JSON)


class RuntimeSetting(Base):
    __tablename__ = "runtime_settings"
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    config: Mapped[dict] = mapped_column(JSON)
