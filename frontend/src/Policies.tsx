import { FlaskConical, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "./api";
import { useApi } from "./hooks";
import type { Agent, Assessment, Policy, Role } from "./types";
import { roles } from "./types";
import { StageResult } from "./AgentPages";
import {
  Badge,
  Field,
  Modal,
  name,
  Notice,
  PageTitle,
  Panel,
  State,
} from "./ui";

type Draft = Omit<Policy, "id" | "conditions"> & { conditions: string };
const initial: Draft = {
  name: "",
  description: "",
  priority: 100,
  roles: [],
  stage: "any",
  conditions: "{}",
  action: "BLOCK",
  enabled: true,
  global_scope: true,
};
const stages = [
  "any",
  "input",
  "system",
  "delegation",
  "tool",
  "tool_output",
  "output",
];
const actions = ["ALLOW", "WARN", "REDACT", "BLOCK", "INCIDENT", "AUDIT"];

export function PolicyForm({
  initialValue,
  submit,
  error,
  busy,
  cancel,
}: {
  initialValue: Draft;
  submit: (body: Omit<Policy, "id">) => void;
  error: string;
  busy: boolean;
  cancel: () => void;
}) {
  const [form, set] = useState(initialValue);
  const [invalid, setInvalid] = useState("");
  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    set((old) => ({ ...old, [key]: value }));
  }
  function save(e: FormEvent) {
    e.preventDefault();
    try {
      const conditions = JSON.parse(form.conditions);
      if (
        !conditions ||
        Array.isArray(conditions) ||
        typeof conditions !== "object"
      )
        throw new Error("Invalid JSON object");
      setInvalid("");
      submit({ ...form, conditions });
    } catch {
      setInvalid("Conditions must be a valid JSON object.");
    }
  }
  return (
    <form className="form modal-body" onSubmit={save}>
      <Field label="Policy name">
        <input
          required
          minLength={2}
          value={form.name}
          onChange={(e) => change("name", e.target.value)}
        />
      </Field>
      <Field label="Description">
        <input
          value={form.description}
          onChange={(e) => change("description", e.target.value)}
        />
      </Field>
      <div className="form-grid">
        <Field label="Action">
          <select
            value={form.action}
            onChange={(e) =>
              change("action", e.target.value as Draft["action"])
            }
          >
            {actions.map((action) => (
              <option key={action}>{action}</option>
            ))}
          </select>
        </Field>
        <Field label="Inspection stage">
          <select
            value={form.stage}
            onChange={(e) => change("stage", e.target.value)}
          >
            {stages.map((stage) => (
              <option key={stage} value={stage}>
                {name(stage)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Priority">
          <input
            type="number"
            min={0}
            max={10000}
            required
            value={form.priority}
            onChange={(e) => change("priority", e.target.valueAsNumber)}
          />
        </Field>
      </div>
      <Field label="Conditions (JSON)">
        <textarea
          className="mono"
          rows={4}
          value={form.conditions}
          onChange={(e) => change("conditions", e.target.value)}
        />
      </Field>
      <p className="field-help">
        Conditions are combined with AND. Available fields are category,
        min_risk, role, agent_id, tool, min_size, min_frequency, sensitive_type
        and contains.
      </p>
      <fieldset>
        <legend>Applicable roles</legend>
        <div className="checks">
          {roles.map((role) => (
            <label key={role}>
              <input
                type="checkbox"
                checked={form.roles.includes(role)}
                onChange={() =>
                  change(
                    "roles",
                    form.roles.includes(role)
                      ? form.roles.filter((item) => item !== role)
                      : [...form.roles, role],
                  )
                }
              />
              {name(role.toLowerCase())}
            </label>
          ))}
          {!form.roles.length && <span className="muted">All roles</span>}
        </div>
      </fieldset>
      <div className="checks">
        <label>
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => change("enabled", e.target.checked)}
          />{" "}
          Enabled
        </label>
        <label>
          <input
            type="checkbox"
            checked={form.global_scope}
            onChange={(e) => change("global_scope", e.target.checked)}
          />{" "}
          Apply to every agent
        </label>
      </div>
      {!form.global_scope && (
        <p className="field-help">
          Assign this policy from the agent’s edit form.
        </p>
      )}
      {(invalid || error) && <State error={invalid || error} />}
      <div className="actions">
        <button className="button primary" disabled={busy}>
          {busy ? "Saving…" : "Save policy"}
        </button>
        <button type="button" className="button secondary" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
function Simulator() {
  const agents = useApi<Agent[]>("/agents");
  const [agent, setAgent] = useState("");
  const [role, setRole] = useState<Role>("USER");
  const [stage, setStage] = useState("input");
  const [content, setContent] = useState("");
  const [tool, setTool] = useState("");
  const [frequency, setFrequency] = useState(0);
  const [result, setResult] = useState<
    Assessment & { preview: string | null }
  >();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = agent || agents.data?.[0]?.id;
  return (
    <Panel
      title="Policy simulator"
      subtitle="Inspect sample content without running a model or tool."
    >
      <form
        className="form panel-body"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setResult(undefined);
          setBusy(true);
          try {
            const response = await api.post<
              Assessment & { preview: string | null }
            >("/policy-simulation", {
              agent_id: selected,
              role,
              stage,
              content,
              tool: tool || null,
              frequency,
            });
            setResult(response.data);
          } catch (failure) {
            setError(errorMessage(failure));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          <Field label="Simulated agent">
            <select
              required
              value={selected || ""}
              onChange={(e) => setAgent(e.target.value)}
            >
              <option value="">Select an agent</option>
              {agents.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Simulated role">
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
            >
              {roles.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </Field>
          <Field label="Stage">
            <select value={stage} onChange={(e) => setStage(e.target.value)}>
              {stages.slice(1).map((value) => (
                <option key={value} value={value}>
                  {name(value)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Request frequency">
            <input
              type="number"
              min={0}
              max={10000}
              value={frequency}
              onChange={(e) => setFrequency(e.target.valueAsNumber)}
            />
          </Field>
        </div>
        {(stage === "tool" || stage === "tool_output") && (
          <Field label="Tool identity">
            <input value={tool} onChange={(e) => setTool(e.target.value)} />
          </Field>
        )}
        <Field label="Sample content">
          <textarea
            required
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        </Field>
        {(error || agents.error) && <State error={error || agents.error} />}
        <button className="button primary" disabled={!selected || busy}>
          <FlaskConical size={16} /> {busy ? "Evaluating…" : "Evaluate sample"}
        </button>
        {result && (
          <>
            <StageResult assessment={result} />
            {result.preview != null && <pre>{result.preview}</pre>}
          </>
        )}
      </form>
    </Panel>
  );
}
export function Policies() {
  const { data, error, reload, loading } = useApi<Policy[]>("/policies");
  const [editing, setEditing] = useState<{ id?: string; value: Draft }>();
  const [removing, setRemoving] = useState<Policy>();
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <PageTitle
        title="Security policies"
        description="Configure runtime decisions and test rules against sample inputs."
      >
        <button
          className="button primary"
          onClick={() => {
            setFailure("");
            setEditing({ value: initial });
          }}
        >
          <Plus size={16} /> Create policy
        </button>
      </PageTitle>
      <Notice value={notice} />
      <Panel title="Runtime policies">
        {error || !data?.length ? (
          <State error={error} loading={loading} retry={reload} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Policy</th>
                  <th>Action</th>
                  <th>Stage</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.map(({ id, conditions, name: title, ...policy }) => (
                  <tr key={id}>
                    <td>
                      <strong>{title}</strong>
                      <div className="muted">{policy.description}</div>
                    </td>
                    <td>
                      <Badge value={policy.action} />
                    </td>
                    <td>{name(policy.stage)}</td>
                    <td>{policy.priority}</td>
                    <td>
                      <Badge value={policy.enabled ? "Enabled" : "Disabled"} />
                    </td>
                    <td>
                      <div className="actions">
                        <button
                          className="button secondary"
                          onClick={() => {
                            setFailure("");
                            setEditing({
                              id,
                              value: {
                                name: title,
                                description: policy.description,
                                priority: policy.priority,
                                roles: policy.roles,
                                stage: policy.stage,
                                action: policy.action,
                                enabled: policy.enabled,
                                global_scope: policy.global_scope,
                                conditions: JSON.stringify(conditions, null, 2),
                              },
                            });
                          }}
                        >
                          Edit
                        </button>
                        <button
                          className="icon-button"
                          aria-label={"Delete " + title}
                          onClick={() => {
                            setFailure("");
                            setRemoving({
                              id,
                              name: title,
                              conditions,
                              ...policy,
                            });
                          }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Simulator />
      {editing && (
        <Modal
          title={editing.id ? "Edit policy" : "Create policy"}
          close={() => setEditing(undefined)}
        >
          <PolicyForm
            initialValue={editing.value}
            error={failure}
            busy={busy}
            cancel={() => setEditing(undefined)}
            submit={async (payload) => {
              setBusy(true);
              setFailure("");
              try {
                if (editing.id)
                  await api.put("/policies/" + editing.id, payload);
                else await api.post("/policies", payload);
                setEditing(undefined);
                setNotice(editing.id ? "Policy updated." : "Policy created.");
                reload();
              } catch (error) {
                setFailure(errorMessage(error));
              } finally {
                setBusy(false);
              }
            }}
          />
        </Modal>
      )}
      {removing && (
        <Modal title="Delete policy" close={() => setRemoving(undefined)}>
          <div className="modal-body form">
            <p>Delete {removing.name} and its assignments?</p>
            {failure && <State error={failure} />}
            <div className="actions">
              <button
                className="button danger"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setFailure("");
                  try {
                    await api.delete("/policies/" + removing.id);
                    setRemoving(undefined);
                    setNotice("Policy deleted.");
                    reload();
                  } catch (error) {
                    setFailure(errorMessage(error));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Delete policy
              </button>
              <button
                className="button secondary"
                onClick={() => setRemoving(undefined)}
              >
                Cancel
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
