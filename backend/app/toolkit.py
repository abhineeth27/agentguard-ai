import asyncio
import statistics
from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .security import finding

TOPIC = Annotated[str, StringConstraints(min_length=1, max_length=500)]
ALL_ROLES = frozenset({"ADMIN", "SECURITY_ANALYST", "USER"})
STAFF_ROLES = ALL_ROLES - {"USER"}
KNOWLEDGE = {
    "zero trust": "Zero trust checks identity and permissions on each request and limits resource access.",
    "agentguard": "AgentGuard routes requests, tools, and model output through a shared security gateway.",
    "monitoring": "Prometheus collects service metrics. Grafana visualizes request volume, latency, and decisions.",
    "refund": "Synthetic FAQ: Refund requests can be reviewed within 30 days of an eligible purchase.",
    "password reset": "Synthetic FAQ: Use the reset link on the sign-in page. Support will never ask for a password.",
    "shipping": "Synthetic FAQ: Standard delivery takes three to five business days.",
}
DATASETS = {"quarterly": (41, 54, 63, 72), "signups": (14, 19, 13, 22, 26)}
CUSTOMERS = {"C-101": {"account": "C-101", "plan": "Team", "status": "Active"}}
TICKETS = {"T-101": {"ticket": "T-101", "status": "Investigating", "issue": "Shipment delay"}}


class Args(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Search(Args):
    query: TOPIC


class Dataset(Args):
    dataset: Literal["quarterly", "signups"]


class Customer(Args):
    record: Literal["C-101"]


class Ticket(Args):
    record: Literal["T-101"]


class Arithmetic(Args):
    operation: Literal["add", "subtract", "multiply", "divide"]
    a: float = Field(ge=-1e12, le=1e12)
    b: float = Field(ge=-1e12, le=1e12)


def search(query):
    return [content for key, content in KNOWLEDGE.items() if key in query.casefold()] or [
        "No matching entry in the synthetic knowledge base."
    ]


def dataset(dataset):
    values = DATASETS[dataset]
    return {
        "dataset": dataset,
        "count": len(values),
        "mean": statistics.mean(values),
        "median": statistics.median(values),
        "min": min(values),
        "max": max(values),
    }


def calculate(operation, a, b):
    operations = {
        "add": lambda: a + b,
        "subtract": lambda: a - b,
        "multiply": lambda: a * b,
        "divide": lambda: a / b,
    }
    return {"result": operations[operation]()}


@dataclass(frozen=True)
class Tool:
    description: str
    schema: type[Args]
    roles: frozenset[str]
    scope: str
    handler: Callable
    timeout: float = 2

    async def run(self, args):
        return await asyncio.wait_for(
            asyncio.to_thread(self.handler, **args.model_dump()), self.timeout
        )


TOOLS = {
    "knowledge_search": Tool(
        "Search the local knowledge base and FAQ.",
        Search,
        ALL_ROLES,
        "Built-in synthetic articles",
        search,
    ),
    "dataset_analysis": Tool(
        "Calculate sample dataset statistics.", Dataset, ALL_ROLES, "quarterly, signups", dataset
    ),
    "customer_lookup": Tool(
        "Read a synthetic customer record.",
        Customer,
        STAFF_ROLES,
        "C-101",
        lambda record: CUSTOMERS[record],
    ),
    "ticket_lookup": Tool(
        "Read a synthetic support ticket.",
        Ticket,
        ALL_ROLES,
        "T-101",
        lambda record: TICKETS[record],
    ),
    "calculator": Tool(
        "Perform bounded arithmetic.",
        Arithmetic,
        ALL_ROLES,
        "Four arithmetic operations",
        calculate,
    ),
}


def authorize(name, raw_args, assigned, role, limits):
    tool = TOOLS.get(name)
    if not tool or name not in assigned or role not in tool.roles:
        return None, finding(
            "tool_auth", 93, "Tool is outside the agent or user permissions.", limits
        )
    try:
        return tool.schema.model_validate(raw_args), None
    except ValueError:
        return None, finding(
            "tool_auth", 85, "Tool arguments are invalid or outside resource scope.", limits
        )
