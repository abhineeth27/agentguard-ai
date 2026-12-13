# API reference

Use the generated OpenAPI document at `/api/docs`. Routes in the table are relative to `/api`. Send the JWT as `Authorization: Bearer <access_token>`. Use a cookie jar for the HttpOnly refresh cookie outside the browser.

| Method and path | Permission and result |
| --- | --- |
| POST /auth/register, /auth/login | Public. Return a short-lived bearer and current user, with a refresh cookie. |
| POST /auth/refresh, /auth/logout | Refresh cookie. Rotate or revoke the session. |
| GET /auth/me | Authenticated user identity. |
| GET /agents, /tools | Authenticated agent and tool catalog. User visibility is limited to permitted entries. |
| POST /agents, PUT /agents/{id} | Admin agent configuration. |
| POST /agents/{id}/run | Authenticated. Required prompt, optional session_id and scoped tool arguments. Returns execution, descendants and tool attempts, even for a policy block. |
| GET /executions, /executions/{id} | Staff-wide or own for User. Optional agent_id, decision, offset and limit for listing. |
| GET /dashboard | Persisted counts and activity scoped to the current role. |
| GET /incidents, /incidents/{id} | Staff. List filters severity, status, offset and limit. Detail includes notes and correlated events. |
| PATCH /incidents/{id}, POST /incidents/{id}/notes | Staff. Change incident status or append a note. |
| GET /audit, /audit/export | Staff. Search or CSV export with category, severity, decision and correlation filters. JSON list also takes offset and limit. |
| GET or POST /policies, PUT or DELETE /policies/{id} | Admin. Configure declarative policies. |
| POST /policy-simulation | Admin. Inspect a supplied stage for a selected agent and simulated role. |
| GET /settings, PUT /settings | Staff read and admin update for runtime limits. |
| GET /users, PUT /users/{id} | Admin user role and account activation management. |
| GET /lab, POST /lab/run | Staff. Read or evaluate fixed synthetic fixtures and their stored outcomes. |

The WebSocket endpoint `/api/live` expects a JSON message `{"token":"<access_token>"}` within five seconds. It returns a ready event, heartbeats, and role-filtered activity with correlation IDs. Reconnect and fetch current REST data when a connection is interrupted. `/health/live`, `/health/ready` and `/metrics` are backend service paths. Container ingress exposes readiness and forwards the application API, while Prometheus accesses metrics on the private service path.
