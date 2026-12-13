from conftest import agent_body, agents, login, run


def test_scoped_rules_and_agent_role_visibility(app_client):
    client, _ = app_client
    admin, user = login(client), login(client, "user")
    research = agents(client, admin)["research"]
    body = {
        "name": "Scoped phrase review",
        "global_scope": False,
        "stage": "input",
        "roles": ["USER"],
        "conditions": {"contains": "sample restricted phrase"},
        "action": "WARN",
    }
    response = client.post("/api/policies", headers=admin, json=body)
    assert response.status_code == 201
    policy_id = response.json()["id"]
    phrase = "Summarize the sample restricted phrase for a demo."
    assert run(client, user, research, phrase)["execution"]["decision"] == "ALLOW"
    path = "/api/agents/" + research["id"]
    assert client.put(path, headers=user, json=agent_body(research)).status_code == 403
    assert (
        client.put(
            path, headers=admin, json=agent_body(research, policy_ids=[policy_id])
        ).status_code
        == 200
    )
    assert run(client, user, research, phrase)["execution"]["decision"] == "WARN"
    assert run(client, admin, research, phrase)["execution"]["decision"] == "ALLOW"
    listed = client.get(
        "/api/executions", headers=user, params={"decision": "WARN", "agent_id": research["id"]}
    )
    assert listed.status_code == 200 and len(listed.json()) == 1
    denied = client.put(path, headers=admin, json=agent_body(research, roles=["ADMIN"]))
    assert denied.status_code == 200
    assert "research" not in agents(client, user)
    assert run(client, user, research, phrase)["execution"]["decision"] == "BLOCK"


def test_simulates_scoped_tool_without_executing(app_client, monkeypatch):
    from app.toolkit import Tool

    client, _ = app_client
    admin = login(client)
    agent = agents(client, admin)["analyst"]

    async def unreachable(*_args):
        raise AssertionError("The policy simulator executed a tool")

    monkeypatch.setattr(Tool, "run", unreachable)
    scenario = {
        "agent_id": agent["id"],
        "stage": "tool",
        "tool": "customer_lookup",
        "role": "USER",
        "content": '{"record":"C-101"}',
    }
    blocked = client.post("/api/policy-simulation", headers=admin, json=scenario)
    assert blocked.json()["decision"] == "BLOCK"
    approved = client.post(
        "/api/policy-simulation", headers=admin, json={**scenario, "role": "ADMIN"}
    )
    assert approved.json()["decision"] == "ALLOW"
    settings = client.get("/api/settings", headers=admin).json()
    assert (
        client.put("/api/settings", headers=admin, json={**settings, "medium_risk": 80}).status_code
        == 422
    )
