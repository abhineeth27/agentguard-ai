import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app import auth, main
from app.db import db, make_engine
from app.models import Base
from app.seed import PASSWORD, seed


@pytest.fixture
def app_client(tmp_path, monkeypatch):
    url = os.environ.get("AG_TEST_DATABASE_URL")
    schema = "ag_test_" + uuid4().hex
    if url:
        engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    else:
        engine = make_engine(f"sqlite+aiosqlite:///{(tmp_path / 'test.db').as_posix()}")
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async def override():
        async with sessions() as session:
            yield session

    async def setup():
        async with engine.begin() as connection:
            if url:
                await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
            await connection.run_sync(Base.metadata.create_all)
        async with sessions() as session:
            await seed(session)

    async def teardown():
        if url:
            async with engine.begin() as connection:
                await connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        await engine.dispose()

    monkeypatch.setattr(auth, "attempts", {})
    monkeypatch.setattr(main, "Session", sessions)
    main.app.dependency_overrides[db] = override
    try:
        with TestClient(main.app) as client:
            client.portal.call(setup)
            yield client, sessions
            client.portal.call(teardown)
    finally:
        main.app.dependency_overrides.clear()


def login(client, role="admin"):
    response = client.post(
        "/api/auth/login",
        json={
            "email": f"{role}@agentguard.example",
            "password": PASSWORD,
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    return {"Authorization": "Bearer " + body["access_token"]}


def agents(client, headers):
    response = client.get("/api/agents", headers=headers)
    assert response.status_code == 200, response.text
    return {agent["profile"]: agent for agent in response.json()}


def run(client, headers, agent, prompt, **kwargs):
    response = client.post(
        f"/api/agents/{agent['id']}/run", headers=headers, json={"prompt": prompt, **kwargs}
    )
    assert response.status_code == 200, response.text
    return response.json()


def agent_body(agent, **changes):
    fields = {
        "name",
        "description",
        "instructions",
        "provider",
        "model",
        "profile",
        "roles",
        "tools",
        "policy_ids",
        "delegate_id",
        "active",
    }
    return {**{key: agent[key] for key in fields if key in agent}, **changes}
