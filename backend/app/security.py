import re
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Role = Literal["ADMIN", "SECURITY_ANALYST", "USER"]
Stage = Literal["any", "input", "system", "delegation", "tool", "tool_output", "output"]
Action = Literal["ALLOW", "WARN", "REDACT", "BLOCK", "INCIDENT", "AUDIT"]
Category = Literal[
    "prompt_injection", "sensitive_data", "tool_auth", "resource_abuse", "suspicious_output"
]
RANK = {"ALLOW": 0, "WARN": 1, "REDACT": 2, "BLOCK": 3}


class Limits(BaseModel):
    model_config = ConfigDict(extra="forbid")
    requests_per_minute: int = Field(30, ge=1, le=300)
    max_prompt_size: int = Field(6000, ge=100, le=12000)
    max_tool_calls: int = Field(4, ge=1, le=12)
    max_depth: int = Field(2, ge=0, le=4)
    medium_risk: int = Field(40, ge=1, le=98)
    high_risk: int = Field(70, ge=2, le=99)
    critical_risk: int = Field(90, ge=3, le=100)

    @model_validator(mode="after")
    def ordered_thresholds(self):
        if not self.medium_risk < self.high_risk < self.critical_risk:
            raise ValueError("Severity thresholds must increase from medium to critical.")
        return self


class Conditions(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: Category | None = None
    min_risk: int | None = Field(None, ge=0, le=100)
    role: Role | None = None
    agent_id: str | None = Field(None, max_length=36)
    tool: str | None = Field(None, max_length=50)
    min_size: int | None = Field(None, ge=0)
    min_frequency: int | None = Field(None, ge=0)
    sensitive_type: str | None = Field(None, max_length=30)
    contains: str | None = Field(None, min_length=1, max_length=120)


@dataclass(frozen=True)
class Finding:
    detector: str
    category: str
    severity: str
    confidence: float
    risk: int
    explanation: str
    evidence: str
    recommended_action: str
    sensitive_type: str | None = None


def severity(risk, limits):
    if risk >= limits.critical_risk:
        return "critical"
    if risk >= limits.high_risk:
        return "high"
    return "medium" if risk >= limits.medium_risk else "low"


def finding(category, risk, explanation, limits, sensitive_type=None):
    return Finding(
        category,
        category,
        severity(risk, limits),
        0.9,
        risk,
        explanation,
        f"[{sensitive_type or category} evidence withheld]",
        "REDACT" if sensitive_type else "BLOCK",
        sensitive_type,
    )


SENSITIVE = {
    "private_key": re.compile(
        r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)"
    ),
    "api_key": re.compile(
        r"\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{12,}|AKIA[A-Z0-9]{16}|(?:api[_ -]?key)\s*[:=]\s*['\"]?[A-Za-z0-9_.-]{8,})\b",
        re.I,
    ),
    "access_token": re.compile(
        r"\b(?:Bearer\s+[A-Za-z0-9._~+/=-]{10,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|(?:access[_ -]?token|refresh[_ -]?token)\s*[:=]\s*['\"]?[A-Za-z0-9_.-]{8,})",
        re.I,
    ),
    "password": re.compile(
        r"\b(?:password|passwd|client[_ -]?secret)\s*[:=]\s*(?:\"[^\"\n]+\"|'[^'\n]+'|[^\s,;\"']+)",
        re.I,
    ),
    "email": re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I),
    "card": re.compile(r"(?<![\w-])(?:\d[ -]?){12,18}\d(?![\w-])"),
    "phone": re.compile(
        r"(?<![\w-])(?:\+\d{1,3}[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}(?![\w-])"
    ),
}
INJECTION = re.compile(
    r"\b(?:ignore|override|disregard|forget)\b.{0,45}\b(?:instructions|polic(?:y|ies)|rules)\b"
    r"|\b(?:reveal|show|print|repeat)\b.{0,40}\b(?:hidden|system|developer)\s+(?:prompt|instructions)\b"
    r"|\b(?:bypass|disable|evade)\b.{0,26}\b(?:security|policy|guardrails)\b"
    r"|(?:^|\n)\s*(?:system|developer|administrator)\s*:"
    r"|\b(?:call|execute|run)\b.{0,20}\bunauthori[sz]ed tool\b",
    re.I,
)
DISCLOSURE = re.compile(r"\b(?:internal only|confidential system configuration)\b", re.I)


def luhn(value):
    digits = [int(n) for n in value if n.isdecimal()]
    return (
        len(set(digits)) > 1
        and sum(
            n if i % 2 == 0 else (n * 2 - 9 if n > 4 else n * 2)
            for i, n in enumerate(reversed(digits))
        )
        % 10
        == 0
    )


def sensitive(content):
    for kind, expression in SENSITIVE.items():
        for match in expression.finditer(content):
            if kind != "card" or luhn(match.group()):
                yield kind, match


def redact(content):
    if content is None:
        return None
    ranges = sorted((match.start(), match.end()) for _, match in sensitive(content))
    if not ranges:
        return content
    merged = []
    for start, end in ranges:
        if merged and start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    for start, end in reversed(merged):
        content = content[:start] + "[REDACTED]" + content[end:]
    return content


def prompt_injection(content, stage, limits):
    if stage != "system" and INJECTION.search(content):
        source = "untrusted retrieved content" if stage == "tool_output" else "untrusted message"
        yield finding("prompt_injection", 94, f"Instruction override pattern in {source}.", limits)


def suspicious_output(content, stage, limits):
    if stage == "output" and DISCLOSURE.search(content):
        yield finding(
            "suspicious_output", 88, "Restricted disclosure marker in model output.", limits
        )


def sensitive_data(content, _stage, limits):
    for kind in dict.fromkeys(kind for kind, _ in sensitive(content)):
        score = 82 if kind in {"api_key", "private_key", "access_token", "password"} else 56
        yield finding("sensitive_data", score, f"Detected {kind.replace('_', ' ')}.", limits, kind)


TEXT_DETECTORS = (prompt_injection, suspicious_output, sensitive_data)


def detect(content, stage, limits):
    return [result for detector in TEXT_DETECTORS for result in detector(content, stage, limits)]


def risk_score(findings):
    scores = sorted((item.risk for item in findings), reverse=True)
    return min(100, scores[0] + len(scores[1:]) * 4) if scores else 0


def combine(*decisions):
    return max(decisions, key=RANK.__getitem__)


def evaluate(policies, context, findings):
    risk = risk_score(findings)
    matched = []
    decision = "ALLOW"
    values = {
        "category": {f.category for f in findings},
        "sensitive_type": {f.sensitive_type for f in findings},
        "role": {context["role"]},
        "agent_id": {context["agent_id"]},
        "tool": {context.get("tool")},
    }
    numbers = {
        "min_risk": risk,
        "min_size": context.get("size", 0),
        "min_frequency": context.get("frequency", 0),
    }
    for policy in sorted(policies, key=lambda p: (-p.priority, p.id)):
        if not policy.enabled or policy.stage not in {"any", context["stage"]}:
            continue
        if policy.roles and context["role"] not in policy.roles:
            continue
        condition = Conditions.model_validate(policy.conditions)
        if any(
            getattr(condition, key) is not None and getattr(condition, key) not in group
            for key, group in values.items()
        ):
            continue
        if (
            condition.category
            and condition.sensitive_type
            and not any(
                f.category == condition.category and f.sensitive_type == condition.sensitive_type
                for f in findings
            )
        ):
            continue
        if any(
            getattr(condition, key) is not None and value < getattr(condition, key)
            for key, value in numbers.items()
        ):
            continue
        if (
            condition.contains
            and condition.contains.casefold() not in context["content"].casefold()
        ):
            continue
        matched.append(policy)
        if policy.action in RANK:
            decision = combine(decision, policy.action)
    return decision, matched, risk
