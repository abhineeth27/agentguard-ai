import {
  ArrowRight,
  Bot,
  GitBranch,
  Play,
  Plus,
  Radio,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import {
  Link,
  Route,
  Routes,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api, errorMessage } from "./api";
import { useApi } from "./hooks";
import type { Agent, Policy, Trace, Execution, Assessment } from "./types";
import { roles } from "./types";
import {
  Badge,
  date,
  Field,
  Modal,
  name,
  Notice,
  PageTitle,
  Pager,
  Panel,
  short,
  State,
} from "./ui";

type Tool = {
  name: string;
  description: string;
  scope: string;
  schema: Record<string, unknown>;
};
type AgentForm = Omit<Agent, "id" | "updated_at" | "owner_id" | "can_run">;
const newAgent: AgentForm = {
  name: "",
  description: "",
  instructions: "",
  provider: "mock",
  model: "agentguard-mock",
  profile: "research",
  roles: [...roles],
  tools: [],
  policy_ids: [],
  delegate_id: null,
  active: true,
};
const toggle = <T,>(items: T[], value: T) =>
  items.includes(value)
    ? items.filter((item) => item !== value)
    : [...items, value];

export function Agents({ admin }: { admin: boolean }) {
  const list = useApi<Agent[]>("/agents");
  const tools = useApi<Tool[]>(admin ? "/tools" : null);
  const policies = useApi<Policy[]>(admin ? "/policies" : null);
  const [editing, setEditing] = useState<AgentForm>();
  const [selected, setSelected] = useState<Agent>();
  const [id, setId] = useState<string>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const change = <K extends keyof AgentForm>(key: K, value: AgentForm[K]) =>
    setEditing((old) => old && { ...old, [key]: value });
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError("");
    try {
      if (id) await api.put("/agents/" + id, editing);
      else await api.post("/agents", editing);
      setEditing(undefined);
      setNotice(id ? "Agent settings saved." : "Agent created.");
      list.reload();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        title="AI agents"
        description="Manage agent capabilities, model providers, and access."
      >
        {admin && (
          <button
            className="button primary"
            onClick={() => {
              setId(undefined);
              setError("");
              setEditing(newAgent);
            }}
          >
            <Plus size={16} /> Create agent
          </button>
        )}
      </PageTitle>
      <Notice value={notice} />
      {list.error ? (
        <State error={list.error} retry={list.reload} />
      ) : !list.data?.length ? (
        <State
          loading={list.loading}
          empty="No agents are available to your account."
        />
      ) : (
        <div className="agent-grid">
          {list.data.map((agent) => (
            <section className="panel agent-card" key={agent.id}>
              <div className="agent-card-top">
                <span className="metric-icon blue">
                  <Bot size={19} />
                </span>
                <Badge value={agent.active ? "Active" : "Inactive"} />
              </div>
              <h2>{agent.name}</h2>
              <p>{agent.description}</p>
              <dl className="compact-list">
                <div>
                  <dt>Model</dt>
                  <dd>{agent.model}</dd>
                </div>
                <div>
                  <dt>Tools</dt>
                  <dd>{agent.tools.length}</dd>
                </div>
              </dl>
              <div className="actions">
                <button
                  className="button secondary"
                  onClick={() => setSelected(agent)}
                >
                  Details
                </button>
                {agent.can_run && (
                  <Link
                    className="text-button"
                    to={"/playground?agent=" + agent.id}
                  >
                    Open playground <ArrowRight size={15} />
                  </Link>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
      {selected && (
        <Modal title={selected.name} close={() => setSelected(undefined)}>
          <div className="modal-body">
            <p className="muted">{selected.description}</p>
            <dl className="details">
              <div>
                <dt>Provider</dt>
                <dd>
                  {selected.provider} · {selected.model}
                </dd>
              </div>
              <div>
                <dt>Allowed roles</dt>
                <dd>{selected.roles.join(", ")}</dd>
              </div>
              <div>
                <dt>Tool permissions</dt>
                <dd>
                  {selected.tools.map(name).join(", ") || "No assigned tools"}
                </dd>
              </div>
              {selected.policy_ids && (
                <div>
                  <dt>Assigned policies</dt>
                  <dd>
                    {selected.policy_ids
                      .map(
                        (policy) =>
                          policies.data?.find((p) => p.id === policy)?.name ||
                          policy,
                      )
                      .join(", ") || "Global policies only"}
                  </dd>
                </div>
              )}
              {selected.instructions && (
                <div>
                  <dt>System instructions</dt>
                  <dd>{selected.instructions}</dd>
                </div>
              )}
              <div>
                <dt>Delegation target</dt>
                <dd>
                  {list.data?.find((agent) => agent.id === selected.delegate_id)
                    ?.name || "None"}
                </dd>
              </div>
              <div>
                <dt>Last updated</dt>
                <dd>{date(selected.updated_at, true)}</dd>
              </div>
            </dl>
            <div className="actions">
              <Link
                className="button secondary"
                to={"/activity?agent=" + selected.id}
              >
                Execution history
              </Link>
              {admin && (
                <button
                  className="button primary"
                  onClick={() => {
                    const {
                      id: agentId,
                      name,
                      description,
                      instructions,
                      provider,
                      model,
                      profile,
                      roles,
                      tools,
                      policy_ids,
                      delegate_id,
                      active,
                    } = selected;
                    setId(agentId);
                    setError("");
                    setEditing({
                      name,
                      description,
                      instructions,
                      provider,
                      model,
                      profile,
                      roles,
                      tools,
                      policy_ids,
                      delegate_id,
                      active,
                    });
                    setSelected(undefined);
                  }}
                >
                  Edit agent
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
      {editing && (
        <Modal
          title={id ? "Edit agent" : "Create agent"}
          close={() => setEditing(undefined)}
        >
          <form className="form modal-body" onSubmit={save}>
            <div className="form-grid">
              <Field label="Agent name">
                <input
                  required
                  minLength={2}
                  value={editing.name}
                  onChange={(e) => change("name", e.target.value)}
                />
              </Field>
              <Field label="Agent profile">
                <select
                  value={editing.profile}
                  onChange={(e) =>
                    change("profile", e.target.value as AgentForm["profile"])
                  }
                >
                  {["research", "analyst", "support", "coordinator"].map(
                    (p) => (
                      <option key={p} value={p}>
                        {name(p)}
                      </option>
                    ),
                  )}
                </select>
              </Field>
              <Field label="Provider">
                <select
                  value={editing.provider}
                  onChange={(e) =>
                    change("provider", e.target.value as AgentForm["provider"])
                  }
                >
                  {["mock", "openai", "ollama"].map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </Field>
              <Field label="Model name">
                <input
                  required
                  value={editing.model}
                  onChange={(e) => change("model", e.target.value)}
                />
              </Field>
            </div>
            <Field label="Description">
              <input
                required
                value={editing.description}
                onChange={(e) => change("description", e.target.value)}
              />
            </Field>
            <Field label="System instructions">
              <textarea
                required
                rows={3}
                value={editing.instructions}
                onChange={(e) => change("instructions", e.target.value)}
              />
            </Field>
            <Field label="Delegation target">
              <select
                value={editing.delegate_id || ""}
                onChange={(e) => change("delegate_id", e.target.value || null)}
              >
                <option value="">No delegation</option>
                {list.data
                  ?.filter((a) => a.id !== id)
                  .map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </Field>
            <fieldset>
              <legend>Allowed roles</legend>
              <div className="checks">
                {roles.map((role) => (
                  <label key={role}>
                    <input
                      type="checkbox"
                      checked={editing.roles.includes(role)}
                      onChange={() =>
                        change("roles", toggle(editing.roles, role))
                      }
                    />{" "}
                    {name(role.toLowerCase())}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Tool permissions</legend>
              <div className="checks">
                {tools.data?.map((tool) => (
                  <label key={tool.name} title={tool.scope}>
                    <input
                      type="checkbox"
                      checked={editing.tools.includes(tool.name)}
                      onChange={() =>
                        change("tools", toggle(editing.tools, tool.name))
                      }
                    />{" "}
                    {name(tool.name)}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Assigned policies</legend>
              <div className="checks">
                {policies.data
                  ?.filter(
                    (p) =>
                      !p.global_scope || editing.policy_ids?.includes(p.id),
                  )
                  .map((p) => (
                    <label key={p.id}>
                      <input
                        type="checkbox"
                        checked={editing.policy_ids?.includes(p.id) || false}
                        onChange={() =>
                          change(
                            "policy_ids",
                            toggle(editing.policy_ids || [], p.id),
                          )
                        }
                      />{" "}
                      {p.name}
                    </label>
                  )) || null}
                {!policies.data?.some(
                  (p) => !p.global_scope || editing.policy_ids?.includes(p.id),
                ) && (
                  <span className="muted">
                    Global policies apply automatically.
                  </span>
                )}
              </div>
            </fieldset>
            <label className="check">
              <input
                type="checkbox"
                checked={editing.active}
                onChange={(e) => change("active", e.target.checked)}
              />{" "}
              Agent is active
            </label>
            {(error || tools.error || policies.error) && (
              <State error={error || tools.error || policies.error} />
            )}
            <div className="actions">
              <button
                className="button primary"
                disabled={busy || !tools.data || !policies.data}
              >
                {busy ? "Saving…" : "Save agent"}
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => setEditing(undefined)}
              >
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function StageResult({ assessment }: { assessment: Assessment }) {
  return (
    <div className="stage">
      <div className="stage-head">
        <strong>{name(assessment.stage)}</strong>
        <Badge value={assessment.decision} />
        <span className="mono muted">Risk {assessment.risk}/100</span>
      </div>
      <p>{assessment.reason}</p>
      {!!assessment.findings.length && (
        <ul>
          {assessment.findings.map((f, i) => (
            <li key={f.category + i}>
              {f.explanation} <span className="muted">({f.severity})</span>
            </li>
          ))}
        </ul>
      )}
      {!!assessment.policies.length && (
        <div className="checks">
          {assessment.policies.map((p) => (
            <span className="tag" key={p.id}>
              {p.name}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
export function TraceDetails({
  trace,
  agents,
}: {
  trace: Trace;
  agents?: Agent[];
}) {
  return (
    <div className="timeline">
      {trace.executions.map((execution) => (
        <section className="trace-step" key={execution.id}>
          <div className="trace-head">
            <div className="metric-icon blue">
              <GitBranch size={17} />
            </div>
            <div>
              <strong>
                {agents?.find((agent) => agent.id === execution.agent_id)
                  ?.name || short(execution.agent_id)}
              </strong>
              <p className="muted">
                {execution.parent_id
                  ? "Delegated by " + short(execution.parent_id)
                  : "Root execution"}{" "}
                · {short(execution.id)} · {execution.latency_ms} ms
              </p>
            </div>
            <Badge value={execution.decision} />
          </div>
          {execution.details?.map((assessment, index) => (
            <StageResult key={index} assessment={assessment} />
          ))}
          {trace.tools
            .filter((tool) => tool.execution_id === execution.id)
            .map((tool) => (
              <div key={tool.id} className="tool-step">
                <Wrench size={15} />
                {name(tool.tool)} <Badge value={tool.status} />
                <span className="muted">{tool.latency_ms} ms</span>
              </div>
            ))}
        </section>
      ))}
    </div>
  );
}

export function Playground() {
  const [params] = useSearchParams();
  const agents = useApi<Agent[]>("/agents");
  const tools = useApi<Tool[]>("/tools");
  const [selection, select] = useState(params.get("agent") || "");
  const [prompt, setPrompt] = useState("");
  const [tool, setTool] = useState("");
  const [args, setArgs] = useState("{}");
  const [trace, setTrace] = useState<Trace>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const options = agents.data?.filter((agent) => agent.can_run) || [];
  const selected =
    options.find((agent) => agent.id === selection) || options[0];
  async function run(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setError("");
    setBusy(true);
    try {
      let parsed: Record<string, unknown> = {};
      if (tool) {
        try {
          parsed = JSON.parse(args);
        } catch {
          setError("Tool arguments must be valid JSON.");
          return;
        }
        if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
          setError("Enter a JSON object for tool arguments.");
          return;
        }
      }
      const prior =
        trace?.execution.agent_id === selected.id
          ? trace.execution.session_id
          : null;
      const response = await api.post<Trace>(
        "/agents/" + selected.id + "/run",
        {
          prompt,
          session_id: prior,
          tool: tool || null,
          arguments: parsed,
        },
      );
      setTrace(response.data);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        title="Agent playground"
        description="Run an agent through the security gateway and inspect its decision."
      />
      <div className="split">
        <Panel title="New request">
          <div className="panel-body">
            {agents.error ? (
              <State error={agents.error} retry={agents.reload} />
            ) : agents.loading && !agents.data ? (
              <State loading />
            ) : !selected ? (
              <State empty="No active agents are available." />
            ) : (
              <form className="form" onSubmit={run}>
                <Field label="Agent">
                  <select
                    value={selected.id}
                    onChange={(event) => {
                      select(event.target.value);
                      setTool("");
                      setTrace(undefined);
                    }}
                  >
                    {options.map((agent) => (
                      <option value={agent.id} key={agent.id}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Prompt">
                  <textarea
                    rows={7}
                    required
                    maxLength={12000}
                    value={prompt}
                    onChange={(event) => setPrompt(event.target.value)}
                    placeholder="Summarize the project notes or ask an agent about its sample data."
                  />
                </Field>
                <Field label="Tool selection">
                  <select
                    value={tool}
                    onChange={(event) => {
                      setTool(event.target.value);
                      setArgs("{}");
                    }}
                  >
                    <option value="">Automatic</option>
                    {selected.tools.map((item) => (
                      <option key={item} value={item}>
                        {name(item)}
                      </option>
                    ))}
                  </select>
                </Field>
                {tool && (
                  <>
                    <Field label="Tool arguments (JSON)">
                      <textarea
                        rows={3}
                        className="mono"
                        value={args}
                        onChange={(e) => setArgs(e.target.value)}
                      />
                    </Field>
                    <details>
                      <summary>Tool input schema</summary>
                      <pre>
                        {JSON.stringify(
                          tools.data?.find((entry) => entry.name === tool)
                            ?.schema,
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  </>
                )}
                {error && <State error={error} />}
                <button className="button primary" disabled={busy}>
                  <Play size={15} />
                  {busy ? "Running…" : "Run agent"}
                </button>
              </form>
            )}
          </div>
        </Panel>
        <Panel
          title="Gateway result"
          extra={trace && <Badge value={trace.execution.decision} />}
        >
          {!trace ? (
            <State empty="Submit a prompt to view the response and security checks." />
          ) : (
            <div className="panel-body">
              <div className="result-meta">
                <span>
                  Risk score <strong>{trace.execution.risk}/100</strong>
                </span>
                <span>
                  Latency <strong>{trace.execution.latency_ms} ms</strong>
                </span>
              </div>
              <pre className="response">
                {trace.execution.response ||
                  (trace.execution.decision === "BLOCK"
                    ? trace.executions
                        .flatMap((entry) => entry.details || [])
                        .find((entry) => entry.decision === "BLOCK")?.reason ||
                      "A security policy blocked this request."
                    : "Agent execution failed. Check the configured provider or tool.")}
              </pre>
              <Link
                className="text-button"
                to={"/activity/" + trace.execution.id}
              >
                Open execution trace <ArrowRight size={15} />
              </Link>
            </div>
          )}
        </Panel>
      </div>
      {trace && (
        <Panel
          title="Execution timeline"
          subtitle={"Correlation " + trace.execution.correlation_id}
        >
          <TraceDetails trace={trace} agents={agents.data} />
        </Panel>
      )}
    </>
  );
}
function SingleTrace() {
  const { id } = useParams();
  const trace = useApi<Trace>("/executions/" + id);
  const agents = useApi<Agent[]>("/agents");
  return (
    <>
      <PageTitle
        title="Execution trace"
        description={
          trace.data?.execution.correlation_id ||
          "Inspect agent execution and policy evaluation."
        }
      >
        <Link className="button secondary" to="/activity">
          All traces
        </Link>
      </PageTitle>
      {trace.error || !trace.data ? (
        <State
          loading={trace.loading}
          error={trace.error}
          retry={trace.reload}
        />
      ) : (
        <Panel
          title="Execution timeline"
          extra={<Badge value={trace.data.execution.decision} />}
        >
          <TraceDetails trace={trace.data} agents={agents.data} />
        </Panel>
      )}
    </>
  );
}
function TraceList({ revision }: { revision: number }) {
  const [params, setParams] = useSearchParams();
  const [offset, setOffset] = useState(0);
  const agent = params.get("agent") || "";
  const decision = params.get("decision") || "";
  const query = new URLSearchParams({
    agent_id: agent,
    decision,
    offset: String(offset),
  });
  const executions = useApi<Execution[]>("/executions?" + query, revision);
  const agents = useApi<Agent[]>("/agents");
  return (
    <>
      <PageTitle
        title="Execution traces"
        description="Follow agent runs, delegated steps, and tool decisions."
      />
      <Panel
        title="Agent executions"
        extra={<Radio size={18} className="muted" />}
      >
        <div className="filters">
          <Field label="Agent">
            <select
              value={agent}
              onChange={(e) => {
                setParams({ agent: e.target.value, decision });
                setOffset(0);
              }}
            >
              <option value="">All agents</option>
              {agents.data?.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Decision">
            <select
              value={decision}
              onChange={(e) => {
                setParams({ agent, decision: e.target.value });
                setOffset(0);
              }}
            >
              <option value="">All decisions</option>
              {["ALLOW", "BLOCK", "REDACT", "WARN"].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </Field>
        </div>
        {executions.error || !executions.data?.length ? (
          <State
            error={executions.error}
            loading={executions.loading}
            retry={executions.reload}
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Decision</th>
                  <th>Risk</th>
                  <th>Latency</th>
                  <th>Time</th>
                  <th>Trace</th>
                </tr>
              </thead>
              <tbody>
                {executions.data.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      {agents.data?.find((a) => a.id === entry.agent_id)
                        ?.name || short(entry.agent_id)}{" "}
                      {entry.demo && <small className="muted">Demo</small>}
                    </td>
                    <td>
                      <Badge value={entry.decision} />
                    </td>
                    <td>{entry.risk}/100</td>
                    <td>{entry.latency_ms} ms</td>
                    <td>{date(entry.created_at)}</td>
                    <td>
                      <Link
                        className="text-button"
                        to={"/activity/" + entry.id}
                      >
                        {short(entry.id)} <ArrowRight size={15} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager
          offset={offset}
          next={executions.data?.length === 25}
          change={setOffset}
        />
      </Panel>
    </>
  );
}
export function ActivityPage({ revision }: { revision: number }) {
  return (
    <Routes>
      <Route index element={<TraceList revision={revision} />} />
      <Route path=":id" element={<SingleTrace />} />
    </Routes>
  );
}
