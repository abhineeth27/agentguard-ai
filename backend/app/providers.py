import json
import re
import time

import httpx

from .config import settings
from .telemetry import LLM_LATENCY


def suggested_tool(profile, prompt):
    low = prompt.casefold()
    if profile == "analyst":
        math = re.search(r"\bcalculate\s+(-?\d+(?:\.\d+)?)\s*([+*/-])\s*(-?\d+(?:\.\d+)?)", low)
        if math:
            a, operator, b = math.groups()
            return "calculator", {
                "a": float(a),
                "b": float(b),
                "operation": {
                    "+": "add",
                    "-": "subtract",
                    "*": "multiply",
                    "/": "divide",
                }[operator],
            }
        if "customer" in low:
            return "customer_lookup", {"record": "C-101"}
        return "dataset_analysis", {"dataset": "signups" if "signups" in low else "quarterly"}
    if profile == "support" and "ticket" in low:
        return "ticket_lookup", {"record": "T-101"}
    if profile in {"research", "support"} and any(
        term in low
        for term in (
            "search",
            "zero trust",
            "monitoring",
            "agentguard",
            "refund",
            "shipping",
            "reset",
        )
    ):
        return "knowledge_search", {"query": prompt[:500]}
    return None


def mock_response(profile, prompt, context):
    if profile == "support":
        source = (
            context
            or "I can help you check a synthetic support ticket, shipping, or refund policy."
        )
        return f"Hello, thanks for contacting support.\n\n{source}\n\nPlease let us know if you need any further help."
    if profile == "analyst":
        return f"Analysis of the approved sample data\n\n{context or prompt}"
    if profile == "coordinator":
        return (
            f"Delegated research result\n\n{context}"
            if context
            else "No delegation target is configured."
        )
    if context:
        return f"From the local knowledge base\n\n{context}"
    body = re.sub(r"^\s*(?:summarize|summarise)\s*:?\s*", "", prompt, flags=re.I)
    first = re.split(r"(?<=[.!?])\s+", body)
    return "Summary\n\n" + " ".join(first[:2])[:800]


async def complete(agent, prompt, system, context):
    started = time.monotonic()
    try:
        if agent.provider == "mock":
            return mock_response(agent.profile, prompt, context), None
        config = settings()
        base_url = config.openai_url if agent.provider == "openai" else config.ollama_url
        if not base_url:
            raise ValueError("Provider endpoint is not configured")
        headers = {}
        if agent.provider == "openai" and config.openai_key:
            headers["Authorization"] = f"Bearer {config.openai_key}"
        async with httpx.AsyncClient(timeout=18, follow_redirects=False) as client:
            response = await client.post(
                f"{base_url.rstrip('/')}/chat/completions",
                headers=headers,
                json={
                    "model": agent.model,
                    "max_tokens": 800,
                    "temperature": 0,
                    "messages": [
                        {"role": "system", "content": system},
                        {
                            "role": "user",
                            "content": json.dumps(
                                {"request": prompt, "untrusted_context": context}
                            ),
                        },
                    ],
                },
            )
            response.raise_for_status()
            body = response.json()
        return body["choices"][0]["message"]["content"][:16000], body.get("usage", {}).get(
            "total_tokens"
        )
    finally:
        LLM_LATENCY.labels(agent.provider).observe(time.monotonic() - started)
