import { ArrowRight, Download, FlaskConical } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "./api";
import { useApi } from "./hooks";
import { StageResult } from "./AgentPages";
import type {
  Agent,
  Assessment,
  Event,
  Incident,
  IncidentDetails,
  IncidentStatus,
  Role,
  User,
} from "./types";
import { roles } from "./types";
import {
  Badge,
  date,
  EventsTable,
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

const severities = ["critical", "high", "medium", "low"];
const statuses: IncidentStatus[] = [
  "Open",
  "Investigating",
  "Resolved",
  "False Positive",
];
const decisions = ["ALLOW", "BLOCK", "REDACT", "WARN"];

export function Incidents({ revision }: { revision: number }) {
  const [severity, setSeverity] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState("");
  const query = new URLSearchParams({
    severity,
    status,
    offset: String(offset),
  });
  const list = useApi<Incident[]>("/incidents?" + query, revision);
  const agents = useApi<Agent[]>("/agents");
  return (
    <>
      <PageTitle
        title="Security incidents"
        description="Investigate policy violations and record response actions."
      />
      <Panel title="Incident queue">
        <div className="filters">
          <Field label="Severity">
            <select
              value={severity}
              onChange={(e) => {
                setSeverity(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All severities</option>
              {severities.map((value) => (
                <option value={value} key={value}>
                  {name(value)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All statuses</option>
              {statuses.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </Field>
        </div>
        {list.error || !list.data?.length ? (
          <State
            error={list.error}
            loading={list.loading}
            empty="No incidents match the selected filters."
            retry={list.reload}
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Incident</th>
                  <th>Severity</th>
                  <th>Risk</th>
                  <th>Agent</th>
                  <th>Status</th>
                  <th>Time</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((incident) => (
                  <tr key={incident.id}>
                    <td>
                      <strong>{name(incident.category)}</strong>
                      {incident.demo && (
                        <small className="muted ml-2">Demo</small>
                      )}
                    </td>
                    <td>
                      <Badge value={incident.severity} />
                    </td>
                    <td>{incident.risk}/100</td>
                    <td>
                      {agents.data?.find(
                        (agent) => agent.id === incident.agent_id,
                      )?.name || short(incident.agent_id)}
                    </td>
                    <td>
                      <Badge value={incident.status} />
                    </td>
                    <td>{date(incident.created_at)}</td>
                    <td>
                      <button
                        className="icon-button"
                        aria-label={"Investigate " + name(incident.category)}
                        onClick={() => setSelected(incident.id)}
                      >
                        <ArrowRight size={17} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager
          offset={offset}
          next={list.data?.length === 25}
          change={setOffset}
        />
      </Panel>
      {selected && (
        <Modal title="Incident investigation" close={() => setSelected("")}>
          <IncidentDetail
            id={selected}
            revision={revision}
            changed={list.reload}
          />
        </Modal>
      )}
    </>
  );
}
function IncidentDetail({
  id,
  revision,
  changed,
}: {
  id: string;
  revision: number;
  changed: () => void;
}) {
  const incident = useApi<IncidentDetails>("/incidents/" + id, revision);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const data = incident.data;
  async function update(
    path: string,
    body: Record<string, string>,
    method: "patch" | "post",
    message: string,
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api[method]("/incidents/" + id + path, body);
      if (method === "post") setNote("");
      setNotice(message);
      incident.reload();
      changed();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-body form">
      {incident.error || !data ? (
        <State
          loading={incident.loading}
          error={incident.error}
          retry={incident.reload}
        />
      ) : (
        <>
          <div className="actions">
            <Badge value={data.severity} />
            <strong>{name(data.category)}</strong>
            <span className="mono">Risk {data.risk}/100</span>
          </div>
          <p>{data.explanation}</p>
          <dl className="details">
            <div>
              <dt>Redacted evidence</dt>
              <dd>{data.evidence}</dd>
            </div>
            <div>
              <dt>Affected user</dt>
              <dd className="mono">{data.user_id}</dd>
            </div>
            <div>
              <dt>Policy</dt>
              <dd className="mono">{data.policy_id || "Deleted policy"}</dd>
            </div>
            <div>
              <dt>Correlation</dt>
              <dd className="mono">{data.correlation_id}</dd>
            </div>
          </dl>
          <Field label="Investigation status">
            <select
              value={data.status}
              disabled={busy}
              onChange={(e) =>
                void update(
                  "",
                  { status: e.target.value },
                  "patch",
                  "Incident status updated.",
                )
              }
            >
              {statuses.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </Field>
          <Notice value={notice} />
          {error && <State error={error} />}
          <h3>Investigation notes</h3>
          {data.notes.length ? (
            <ul className="notes">
              {data.notes.map((n) => (
                <li key={n.id}>
                  <small>
                    {short(n.author_id)} · {date(n.created_at)}
                  </small>
                  <p>{n.body}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No investigation notes yet.</p>
          )}
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void update(
                "/notes",
                { body: note },
                "post",
                "Investigation note added.",
              );
            }}
          >
            <Field label="New note">
              <textarea
                rows={3}
                maxLength={5000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                required
              />
            </Field>
            <button className="button primary" disabled={busy}>
              Add note
            </button>
          </form>
          <div className="actions">
            <h3>Correlated events</h3>
            {data.execution_id && (
              <Link
                className="text-button"
                to={"/activity/" + data.execution_id}
              >
                Open execution trace <ArrowRight size={15} />
              </Link>
            )}
          </div>
          <EventsTable events={data.events} />
        </>
      )}
    </div>
  );
}

export function Audit({ revision }: { revision: number }) {
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("");
  const [category, setCategory] = useState("");
  const [decision, setDecision] = useState("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Event>();
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const params = new URLSearchParams({ search, severity, category, decision });
  const list = useApi<{ items: Event[]; total: number }>(
    "/audit?" + params + "&offset=" + offset,
    revision,
  );
  async function download() {
    setError("");
    setExporting(true);
    try {
      const { data } = await api.get<Blob>("/audit/export?" + params, {
        responseType: "blob",
      });
      const url = URL.createObjectURL(data);
      const a = document.createElement("a");
      a.href = url;
      a.download = "agentguard-audit.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setExporting(false);
    }
  }
  return (
    <>
      <PageTitle
        title="Audit logs"
        description="Search persisted gateway, authentication, and administrative events."
      >
        <button
          className="button secondary"
          disabled={exporting}
          onClick={download}
        >
          <Download size={16} />
          {exporting ? "Exporting…" : "Export CSV"}
        </button>
      </PageTitle>
      {error && <State error={error} />}
      <Panel
        title="Audit events"
        subtitle={
          list.data ? list.data.total.toLocaleString() + " records" : undefined
        }
      >
        <div className="filters">
          <Field label="Search events">
            <input
              value={search}
              placeholder="Category, actor, or correlation ID"
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
            />
          </Field>
          <Field label="Category">
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All categories</option>
              {[
                "agent_execution",
                "policy_evaluation",
                "detection",
                "tool_call",
                "agent_delegation",
                "incident_status",
                "login",
                "login_failed",
                "agent_config",
                "policy_config",
              ].map((value) => (
                <option key={value} value={value}>
                  {name(value)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Severity">
            <select
              value={severity}
              onChange={(e) => {
                setSeverity(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All severities</option>
              {["info", ...severities].map((value) => (
                <option key={value} value={value}>
                  {name(value)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Decision">
            <select
              value={decision}
              onChange={(e) => {
                setDecision(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All decisions</option>
              {decisions.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </Field>
        </div>
        {list.error || !list.data ? (
          <State
            error={list.error}
            loading={list.loading}
            retry={list.reload}
          />
        ) : (
          <EventsTable events={list.data.items} open={setSelected} />
        )}
        <Pager
          offset={offset}
          next={offset + 25 < (list.data?.total || 0)}
          change={setOffset}
        />
      </Panel>
      {selected && (
        <Modal
          title={name(selected.category)}
          close={() => setSelected(undefined)}
        >
          <div className="modal-body form">
            <div className="actions">
              <Badge value={selected.severity} />
              {selected.decision && <Badge value={selected.decision} />}
            </div>
            <dl className="details">
              <div>
                <dt>Event ID</dt>
                <dd>{selected.id}</dd>
              </div>
              <div>
                <dt>Time</dt>
                <dd>{date(selected.created_at, true)}</dd>
              </div>
              <div>
                <dt>Actor</dt>
                <dd>{selected.actor_id || "Anonymous"}</dd>
              </div>
              <div>
                <dt>Agent</dt>
                <dd>{selected.agent_id || "—"}</dd>
              </div>
              <div>
                <dt>Correlation</dt>
                <dd>{selected.correlation_id}</dd>
              </div>
            </dl>
            <h3>Redacted metadata</h3>
            <pre>{JSON.stringify(selected.data, null, 2)}</pre>
            {typeof selected.data.execution_id === "string" && (
              <Link
                className="text-button"
                to={"/activity/" + selected.data.execution_id}
              >
                Open execution trace <ArrowRight size={15} />
              </Link>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

type Case = {
  id: string;
  name: string;
  category: string;
  description: string;
  expected: string;
  sample: { content: string };
};
type Result = {
  id: string;
  case_id: string;
  actual: string;
  passed: boolean;
  duration_ms: number;
  details: Assessment;
};
export function Lab() {
  const lab = useApi<{ cases: Case[]; results: Result[] }>("/lab");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<{ test: Case; result?: Result }>();
  const rows =
    lab.data?.cases.map((test) => ({
      test,
      result: lab.data?.results.find((r) => r.case_id === test.id),
    })) || [];
  const passed = rows.filter(({ result }) => result?.passed).length;
  return (
    <>
      <PageTitle
        title="Security testing lab"
        description="Check gateway decisions against fixed synthetic fixtures."
      >
        <button
          className="button primary"
          disabled={running || !rows.length}
          onClick={async () => {
            setRunning(true);
            setError("");
            try {
              await api.post("/lab/run");
              lab.reload();
            } catch (failure) {
              setError(errorMessage(failure));
            } finally {
              setRunning(false);
            }
          }}
        >
          <FlaskConical size={16} />{" "}
          {running ? "Running checks…" : "Run all checks"}
        </button>
      </PageTitle>
      {error && <State error={error} />}
      <Panel
        title="Synthetic test cases"
        subtitle={
          rows.length
            ? passed + " of " + rows.length + " cases passing in the latest run"
            : "Detector and policy regression checks"
        }
      >
        {lab.error || !rows.length ? (
          <State error={lab.error} loading={lab.loading} retry={lab.reload} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Check</th>
                  <th>Expected</th>
                  <th>Actual</th>
                  <th>Result</th>
                  <th>Duration</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ test, result }) => (
                  <tr key={test.id}>
                    <td>
                      {test.name}
                      <div className="muted">{name(test.category)}</div>
                    </td>
                    <td>
                      <Badge value={test.expected} />
                    </td>
                    <td>{result ? <Badge value={result.actual} /> : "—"}</td>
                    <td>
                      {result ? (
                        <Badge value={result.passed ? "Pass" : "Fail"} />
                      ) : (
                        "Pending"
                      )}
                    </td>
                    <td>{result ? result.duration_ms + " ms" : "—"}</td>
                    <td>
                      <button
                        className="icon-button"
                        aria-label={"View " + test.name}
                        onClick={() => setSelected({ test, result })}
                      >
                        <ArrowRight size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {selected && (
        <Modal title={selected.test.name} close={() => setSelected(undefined)}>
          <div className="modal-body form">
            <p>{selected.test.description}</p>
            <pre>{selected.test.sample.content}</pre>
            {selected.result && (
              <StageResult assessment={selected.result.details} />
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

type Limits = {
  requests_per_minute: number;
  max_prompt_size: number;
  max_tool_calls: number;
  max_depth: number;
  medium_risk: number;
  high_risk: number;
  critical_risk: number;
};
const labels: Record<keyof Limits, string> = {
  requests_per_minute: "Requests per user per minute",
  max_prompt_size: "Maximum prompt characters",
  max_tool_calls: "Maximum tool calls per workflow",
  max_depth: "Maximum delegation depth",
  medium_risk: "Medium severity threshold",
  high_risk: "High severity threshold",
  critical_risk: "Critical severity threshold",
};
function GatewaySettings({
  settings,
  admin,
  changed,
}: {
  settings: Limits;
  admin: boolean;
  changed: () => void;
}) {
  const [values, setValues] = useState(settings);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await api.put("/settings", values);
      setNotice("Gateway settings saved.");
      changed();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className="panel-body form" onSubmit={save}>
      <div className="form-grid">
        {(Object.keys(labels) as (keyof Limits)[]).map((key) => (
          <Field key={key} label={labels[key]}>
            <input
              type="number"
              required
              disabled={!admin}
              value={values[key]}
              onChange={(e) =>
                setValues({ ...values, [key]: e.target.valueAsNumber })
              }
            />
          </Field>
        ))}
      </div>
      {admin && (
        <button className="button primary" disabled={saving}>
          Save settings
        </button>
      )}
      <Notice value={notice} />
      {error && <State error={error} />}
    </form>
  );
}
export function SettingsPage({ admin, user }: { admin: boolean; user: User }) {
  const limits = useApi<Limits>("/settings");
  const [offset, setOffset] = useState(0);
  const users = useApi<User[]>(admin ? "/users?offset=" + offset : null);
  const [editing, setEditing] = useState<User>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <PageTitle
        title="Settings"
        description="Manage runtime limits and workspace access."
      />
      <Panel title="Gateway configuration">
        {limits.error || !limits.data ? (
          <State
            loading={limits.loading}
            error={limits.error}
            retry={limits.reload}
          />
        ) : (
          <GatewaySettings
            settings={limits.data}
            admin={admin}
            changed={limits.reload}
          />
        )}
      </Panel>
      {admin && (
        <Panel title="User management">
          <Notice value={notice} />
          {users.error || !users.data?.length ? (
            <State
              loading={users.loading}
              error={users.error}
              retry={users.reload}
            />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Access</th>
                  </tr>
                </thead>
                <tbody>
                  {users.data.map((account) => (
                    <tr key={account.id}>
                      <td>{account.email}</td>
                      <td>{name(account.role.toLowerCase())}</td>
                      <td>
                        <Badge value={account.active ? "Active" : "Inactive"} />
                      </td>
                      <td>
                        {account.id === user.id ? (
                          "Current account"
                        ) : (
                          <button
                            className="button secondary"
                            onClick={() => {
                              setError("");
                              setEditing(account);
                            }}
                          >
                            Edit access
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager
            offset={offset}
            size={50}
            next={users.data?.length === 50}
            change={setOffset}
          />
        </Panel>
      )}
      {editing && (
        <Modal title="Edit user access" close={() => setEditing(undefined)}>
          <form
            className="modal-body form"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              try {
                await api.put("/users/" + editing.id, {
                  role: editing.role,
                  active: editing.active,
                });
                setEditing(undefined);
                users.reload();
                setNotice("User access updated.");
              } catch (failure) {
                setError(errorMessage(failure));
              } finally {
                setBusy(false);
              }
            }}
          >
            <p>{editing.email}</p>
            <Field label="Role">
              <select
                value={editing.role}
                onChange={(e) =>
                  setEditing({ ...editing, role: e.target.value as Role })
                }
              >
                {roles.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </select>
            </Field>
            <label className="check">
              <input
                type="checkbox"
                checked={editing.active}
                onChange={(e) =>
                  setEditing({ ...editing, active: e.target.checked })
                }
              />{" "}
              Account is active
            </label>
            {error && <State error={error} />}
            <button className="button primary" disabled={busy}>
              Save access
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
