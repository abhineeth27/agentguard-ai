import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, field_validator

from .security import Action, Conditions, Role, Stage

Profile = Literal["research", "analyst", "support", "coordinator"]
Status = Literal["Open", "Investigating", "Resolved", "False Positive"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Credentials(Strict):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normal_email(cls, value):
        value = value.strip().lower()
        if not re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}", value):
            raise ValueError("Enter a valid email address")
        return value


class UserUpdate(Strict):
    role: Role
    active: bool


class AgentInput(Strict):
    name: str = Field(min_length=2, max_length=120)
    description: str = Field(min_length=1, max_length=1200)
    instructions: str = Field(min_length=1, max_length=5000)
    provider: Literal["mock", "openai", "ollama"] = "mock"
    model: str = Field(default="agentguard-mock", min_length=1, max_length=120)
    profile: Profile
    roles: list[Role] = Field(max_length=3)
    tools: list[str] = Field(default_factory=list, max_length=12)
    policy_ids: list[str] = Field(default_factory=list, max_length=50)
    delegate_id: str | None = Field(None, max_length=36)
    active: bool = True


class PolicyInput(Strict):
    name: str = Field(min_length=2, max_length=120)
    description: str = Field(default="", max_length=1200)
    priority: int = Field(default=100, ge=0, le=10000)
    roles: list[Role] = Field(default_factory=list, max_length=3)
    stage: Stage = "any"
    conditions: Conditions
    action: Action
    enabled: bool = True
    global_scope: bool = True


class RunInput(Strict):
    prompt: str = Field(min_length=1, max_length=12000)
    session_id: str | None = Field(None, max_length=36)
    tool: str | None = Field(None, max_length=50)
    arguments: dict[str, JsonValue] = Field(default_factory=dict, max_length=10)


class SimInput(Strict):
    agent_id: str = Field(max_length=36)
    role: Role
    stage: Stage
    content: str = Field(max_length=12000)
    tool: str | None = Field(None, max_length=50)
    frequency: int = Field(0, ge=0, le=10000)


class IncidentUpdate(Strict):
    status: Status


class NoteInput(Strict):
    body: str = Field(min_length=1, max_length=5000)
