export type Role = "ADMIN" | "SECURITY_ANALYST" | "USER";
export type Decision = "ALLOW" | "WARN" | "REDACT" | "BLOCK";
export type Action = Decision | "INCIDENT" | "AUDIT";
export type Agent = {
  id: string;
  name: string;
  description: string;
  instructions?: string;
  provider: "mock" | "openai" | "ollama";
  model: string;
  profile: "research" | "analyst" | "support" | "coordinator";
  roles: Role[];
  tools: string[];
  policy_ids?: string[];
  delegate_id: string | null;
  active: boolean;
  can_run: boolean;
  updated_at: string;
  owner_id: string;
};
export type Policy = {
  id: string;
  name: string;
  description: string;
  priority: number;
  roles: Role[];
  stage: string;
  conditions: Record<string, string | number>;
  action: Action;
  enabled: boolean;
  global_scope: boolean;
};
export type User = { id: string; email: string; role: Role; active: boolean };
export type Event = {
  id: string;
  created_at: string;
  category: string;
  severity: string;
  actor_id: string | null;
  agent_id: string | null;
  correlation_id: string;
  decision: Decision | null;
  data: Record<string, unknown>;
  demo: boolean;
};
export type Finding = {
  category: string;
  severity: string;
  risk: number;
  confidence: number;
  explanation: string;
  evidence: string;
};
export type Assessment = {
  stage: string;
  decision: Decision;
  risk: number;
  reason: string;
  findings: Finding[];
  policies: { id: string; name: string; action: Action }[];
};
export type Execution = {
  id: string;
  created_at: string;
  user_id: string;
  agent_id: string;
  parent_id: string | null;
  session_id: string;
  correlation_id: string;
  provider: string;
  model: string;
  decision: Decision;
  status: string;
  risk: number;
  latency_ms: number;
  tokens: number | null;
  demo: boolean;
  response?: string | null;
  details?: Assessment[];
};
export type Trace = {
  execution: Execution;
  executions: Execution[];
  tools: {
    id: string;
    execution_id: string;
    tool: string;
    decision: Decision;
    status: string;
    latency_ms: number;
  }[];
};
export type IncidentStatus =
  | "Open"
  | "Investigating"
  | "Resolved"
  | "False Positive";
export type Incident = {
  id: string;
  created_at: string;
  category: string;
  severity: string;
  risk: number;
  agent_id: string;
  user_id: string;
  correlation_id: string;
  policy_id: string | null;
  explanation: string;
  evidence: string;
  status: IncidentStatus;
  demo: boolean;
};
export type IncidentDetails = Incident & {
  events: Event[];
  notes: { id: string; author_id: string; body: string; created_at: string }[];
  execution_id: string | null;
};
export type Dashboard = {
  total_requests: number;
  active_agents: number;
  blocked_requests: number;
  detected_threats: number;
  open_incidents: number | null;
  average_latency_ms: number;
  decisions: Record<string, number>;
  severities: Record<string, number>;
  requests_over_time: { timestamp: string; count: number }[];
  recent_events: Event[];
};
export const roles: Role[] = ["ADMIN", "SECURITY_ANALYST", "USER"];
