import json
from types import SimpleNamespace

import httpx

from app import providers


async def test_openai_compatible_contract(monkeypatch):
    original = httpx.AsyncClient
    observed = []

    def respond(request):
        observed.append(json.loads(request.content))
        assert request.url.path == "/v1/chat/completions"
        assert request.headers["Authorization"] == "Bearer fixture-provider-credential"
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": "Synthetic service response."}}],
                "usage": {"total_tokens": 17},
            },
        )

    monkeypatch.setattr(
        providers,
        "settings",
        lambda: SimpleNamespace(
            openai_url="https://llm.example.test/v1",
            openai_key="fixture-provider-credential",
        ),
    )
    monkeypatch.setattr(
        providers.httpx,
        "AsyncClient",
        lambda **options: original(transport=httpx.MockTransport(respond), **options),
    )
    agent = SimpleNamespace(provider="openai", model="fixture-model")
    text, tokens = await providers.complete(
        agent, "Sanitized prompt", "Approved instructions", "Local data"
    )
    assert (text, tokens) == ("Synthetic service response.", 17)
    assert observed[0]["model"] == "fixture-model"
    assert observed[0]["messages"][0] == {"role": "system", "content": "Approved instructions"}
    assert json.loads(observed[0]["messages"][1]["content"])["untrusted_context"] == "Local data"
    assert "tools" not in observed[0]
