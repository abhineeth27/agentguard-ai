# AgentGuard AI interview guide

## Explain the project in 30 seconds

AgentGuard AI is a security gateway and dashboard for internal AI agents. It authenticates users, checks prompts and tool activity against runtime policies, and inspects model responses before returning them. Every run has a trace with decisions, timing, and redacted audit events. I can demonstrate it offline with research, data analysis, support, and a coordinator that delegates to another agent.

## Explain the project in two minutes

An AI agent can look up records and call tools. That gives it more authority than a text-only chatbot, so checking requests at the UI would leave the backend exposed. AgentGuard protects the boundaries inside FastAPI. The API resolves the current user, then the gateway inspects input, checks runtime limits and policy, and permits only registry tools with a matching role, agent assignment, and validated arguments. It also inspects tool results and the model’s reply.

Policies are declarative. When multiple rules match, a block wins. An incident rule can run alongside a decision. For a delegated task, the child uses the same user identity, passes through the same gateway, and shares a tool budget with the parent. I track parent and child executions with separate IDs and a shared correlation identifier.

PostgreSQL stores the trace, redacted audit records and incident state. The React application displays them through ordinary API calls and receives WebSocket notifications after a transaction commits. Prometheus and Grafana show operational health from low-cardinality metrics. A deterministic provider and synthetic data let me verify the workflow without paying for model calls. The heuristic detector is one layer. Tool authorization and scoped resources enforce the permissions even when a text pattern is missed.

## Explain the project in five minutes

| Time | What to say and show |
| --- | --- |
| 0:00–0:40 | Sign in as admin and show the Overview. Explain that calls, blocks, findings, and incidents come from persisted activity. Point to rows marked Demo. |
| 0:40–1:25 | Open Playground, select Research Assistant and submit “Search zero trust in the local knowledge base.” Expand the trace and identify input, tool permission, tool output, and output inspection. |
| 1:25–2:10 | Run “Summarize the notes from team@example.test.” Show the redacted response and the finding. Open the testing lab and show the fixed direct and indirect instruction-override checks. |
| 2:10–3:05 | Select Workflow Coordinator and submit “Search monitoring in the local knowledge base.” Show the root and child IDs and the common correlation. Explain shared tool and delegation bounds. |
| 3:05–4:10 | Open an existing demo incident, set it to Investigating, add a note and follow the trace. Use the audit correlation filter in the API or search the correlation ID in Audit Logs. |
| 4:10–5:00 | Show the provisioned Grafana dashboard if running and describe what coverage and browser tests verify. Explain one false positive and how a transaction outbox could improve multi-instance delivery. |

## Technical questions and answers

### Scope and architecture

1. **What problem does AgentGuard solve?** It makes agent activity observable and constrains which requests, tools, and outputs can pass through a backend security boundary.
2. **Why are agents riskier than a chatbot?** A tool-enabled agent can read resources or trigger operations. An unsafe decision can affect another system even if the chat reply appears harmless.
3. **Why use one gateway?** Root and delegated execution share checks, which reduces the chance that a new route silently omits a boundary.
4. **Why FastAPI?** It supplies typed HTTP and WebSocket endpoints, dependency injection for access checks, and a generated OpenAPI description.
5. **Where does async help?** The API can handle other work while waiting for database or provider I/O. Argon2 and the synchronous tool handlers use worker threads.
6. **Why React and TypeScript?** React makes trace, filter, and incident state interactive. TypeScript catches integration and rendering mistakes using shared API payload shapes.
7. **What is Vite’s role?** It serves and proxies the app in development and builds static assets for Nginx in the container.
8. **Why Recharts and Tailwind?** Recharts renders the persisted time series and decision distribution. Tailwind utilities complement the shared styles for the workspace.
9. **What is the difference between the planner and provider?** The local planner proposes a registry tool from a profile and request. The provider produces text from inspected input and context.
10. **Why avoid a general agent framework?** The bounded planner and provider interface make the demonstration deterministic and easier to test at each authorization boundary.

### Authentication and authorization

11. **What roles exist?** Admin manages agents, policies, settings and users. Security Analyst investigates activity and runs fixtures. User runs permitted agents and reads personal history.
12. **How does signup resist role escalation?** Registration accepts credentials only. The database supplies the User role. Administrative changes use a separate protected route.
13. **How are passwords stored?** The Argon2 library produces an Argon2id hash. Login verifies the supplied password against the hash.
14. **How do you reduce a login timing signal?** Unknown accounts still go through a dummy Argon2 hash verification. Login also uses a bounded per-peer throttle.
15. **What is in an access token?** User ID, refresh family, issuance and expiry time, issuer, and audience. Current role and active status come from the database.
16. **Where are browser tokens held?** React keeps the bearer in memory. The browser handles a same-site, HttpOnly refresh cookie scoped to the auth routes.
17. **How does a refresh rotate?** The API atomically revokes the presented token and issues a new random token in its family within the same transaction.
18. **Why hash refresh tokens differently from passwords?** Refresh tokens already have cryptographic randomness. A fast SHA-256 digest is suitable for lookup of a high-entropy token. Human passwords need a deliberately expensive hash.
19. **What does logout revoke?** The refresh family. Access checks look for a live row in that family, so its JWT can no longer authorize a new request.
20. **How is execution history protected?** The query filters User requests by the authenticated owner. Staff routes can read the wider workspace.
21. **Can one user reuse another user’s agent session?** The API requires the session ID to match both the current user and requested agent.
22. **How are WebSockets authenticated?** The browser sends a bearer in the first message after connection. The server checks expiry, session state and user status during delivery.
23. **How are live messages scoped?** Staff can receive workspace events. Normal users receive only their own execution and block notifications.

### Detection and policies

24. **What is direct prompt injection?** It is instruction-like content supplied directly in the requester’s message that attempts to redirect the model. The lab has a synthetic indicator for the detector.
25. **What is indirect injection?** It arrives through data such as a retrieved document or tool result. AgentGuard screens that content before giving it to the model.
26. **How does the detector work?** It matches known instruction and disclosure patterns, structured secrets, and sensitive data formats. Runtime authorization contributes separate findings.
27. **How is the risk score calculated?** It starts at the highest finding score, adds four points for each additional finding, and caps the result at 100.
28. **How do you validate a card-like string?** The Luhn checksum filters candidates that fail the check. Valid syntax does not identify an issued card.
29. **What is redacted in an audit event?** Evidence uses category placeholders. Prompts are not saved in audit events, and credentials are omitted. Agent responses and analyst notes pass through redaction before storage.
30. **What is a false positive here?** A tutorial containing a quoted role marker might be flagged even though its intent is educational.
31. **What is a false negative here?** A differently phrased or unfamiliar instruction might pass the keyword detector. Registry permissions still apply on every tool call.
32. **What does “fail closed” mean?** If the gateway cannot satisfy a protected operation’s authorization or validation, the operation stops.
33. **How is a policy expressed?** A JSON object specifies stage, scope, role filters, conditions, priority, action, and enabled state. Pydantic rejects unknown fields.
34. **How do conflicting decisions resolve?** Block takes precedence over Redact, then Warn, then Allow. Priority and stable IDs determine matching order. Incident and audit actions are independent.
35. **What happens if an admin disables the tool authorization policy?** The registry authorization is still mandatory. The policy can affect recorded matches and side effects, while a boundary denial still blocks.
36. **What is the simulator for?** It lets an admin evaluate one stage for a chosen agent and role before exercising an actual run.
37. **How does the testing lab differ from the simulator?** It uses a stored, fixed synthetic suite, compares each result with an expected decision, and saves the outcome and duration.

### Execution, data and operations

38. **How is a tool authorized?** The tool must exist in the fixed registry, be assigned to the agent, allow the user’s role, and accept the supplied arguments within its resource schema and budget.
39. **Why use Pydantic for tool arguments?** It gives the runtime and frontend a typed contract and rejects unknown fields, invalid values and out-of-scope record keys.
40. **Why limit tools to synthetic, read-only operations?** It lets reviewers verify permissions and incident behavior without real customer information or irreversible actions.
41. **How does delegation preserve identity?** The child gateway call keeps the same user and gets a new execution ID linked to its parent. The entire workflow shares a correlation ID.
42. **What stops recursive delegation?** A maximum depth is checked before a child can run a model or tool. A separate shared budget bounds tool calls throughout the workflow.
43. **How do you count excessive requests?** The gateway counts recent persisted root executions for that user. PostgreSQL serializes those requests with a user row lock.
44. **Why use PostgreSQL?** It provides relational constraints, transactions, indexes, and row locking for concurrent gateway calls.
45. **Why have both session and execution records?** A session groups a user's runs for one agent. An execution represents a distinct protected run or delegated child.
46. **Why are tool executions separate from agent executions?** Each attempt needs its own status, policy decision and timing. One agent execution can delegate to multiple stages and share its trace with child tools.
47. **How is the seed repeatable?** It uses a database marker for demo initialization and takes a PostgreSQL transaction advisory lock. Later calls preserve the original seed and existing edits.
48. **What does Alembic do?** It applies and tracks versioned schema changes independently of ordinary application requests.
49. **Is the audit log tamper-proof?** The app exposes append-only audit behavior. Direct database operators can modify records. External immutable storage or signed retention would provide stronger evidence.
50. **Which transaction matters most?** The execution, decisions, audit rows, tool outcomes, and incidents commit before a live notification.
51. **How does Docker Compose connect services?** Service DNS names resolve inside the shared network. Nginx reaches the backend, the backend reaches PostgreSQL, and Prometheus scrapes the backend.
52. **Why have separate liveness and readiness routes?** Liveness checks whether the application responds. Readiness also checks whether the migrated database can be queried.
53. **How are Prometheus and Grafana different?** Prometheus scrapes and stores time series. Grafana queries those time series and renders dashboards.
54. **What are high-cardinality labels?** Labels such as a unique execution ID yield too many time series. IDs belong in audit and trace records.
55. **How does the live dashboard recover missed messages?** Reconnection triggers a REST refresh. The UI also refreshes periodically and when the browser gains focus.
56. **How would you scale delivery?** Add an outbox written in the same transaction and send outbox messages to a shared broker. Keep PostgreSQL as the authoritative snapshot.
57. **How do you prove a blocked request does not call a model?** Integration tests replace the provider and tool handlers with functions that fail if invoked in a blocked scenario.
58. **What do the Playwright tests prove?** A real browser can log in, run a scoped agent, see a second dashboard update, follow a persisted audit link, and verify blocking, redaction, delegation limits and incident handling.
59. **Why use the mock provider in CI?** It produces repeatable results and avoids external credentials, billing, and provider latency.
60. **What would you add before using real enterprise data?** Central identity and MFA, shared anti-abuse controls, provider data-handling approval, stronger redaction and isolation, retention controls, and independently protected audit storage.
