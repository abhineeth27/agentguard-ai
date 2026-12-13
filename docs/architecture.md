# Architecture

The browser uses a same-origin API. Docker serves the static React build through Nginx and forwards API and WebSocket calls to FastAPI. Vite plays the same proxy role during local development. FastAPI resolves the user and active session, then passes a validated request to the gateway.

## Execution lifecycle

1. The execution route serializes a user’s root requests using a bounded local lock and a PostgreSQL row lock. The gateway reads recent persisted root executions to determine request frequency.
2. The gateway creates or validates a session, assigns a new root correlation ID, and writes an execution row. It evaluates input permission, rate, size, text findings, and input-stage policies.
3. The gateway checks system instructions. Tool intent comes from the bounded local planner or a typed request. The gateway checks the registry, role, per-agent assignment, typed arguments, resource scope, and budget. It inspects the result before adding it to model context.
4. The gateway can then delegate to a configured target. It keeps the user identity and shared tool budget, checks the depth and target permission, and creates a child execution linked to its parent.
5. The model reply passes through output inspection before persistence or delivery. Revoked access, boundary violations, blocking rules, and provider failures stop the affected operation.
6. Execution, detection, policy, tool, incident, and audit records commit together. The API then publishes a small activity notification. The browser refetches persisted views.

## Policy semantics

Enabled global and assigned policies are filtered by stage and role. The declared conditions are ANDed. Rules are evaluated in descending priority and then stable ID order. The strictest matched decision wins. Incident and explicit audit actions run independently. Hard authorization and budget blocks and observed-data redaction survive policy edits.

## Dashboard and WebSocket

Overview totals count root executions, while detection counts include child stages. The request chart uses two-hour buckets over the previous 24 hours. The policy donut describes persisted root decisions. Server-side visibility filters keep ordinary users within their own traces and omit the security incident count.

The browser sends its access token in the first WebSocket message. After authentication the socket receives committed execution, block, and authorized incident notifications. Reconnecting fetches current REST snapshots. The in-memory queue is bounded and has no replay capability. Periodic REST recovery and focus-triggered refreshes cover gaps. A multi-process deployment can use an outbox and a shared event broker.

## Operational metrics

Prometheus instruments HTTP counts and latency, execution outcomes, detections, policy blocks, tool attempts, provider latency, and active WebSockets. Low-cardinality labels represent application routes, decisions, status, provider, stage, and category. The Grafana dashboard reads time series from the provisioned Prometheus data source.
