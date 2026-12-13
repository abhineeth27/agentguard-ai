# Database design

SQLAlchemy is the persistence API. Alembic migration `0001` creates the schema. PostgreSQL is the Compose default, and SQLite with foreign keys enabled supports local work and fast tests. Application times are written in UTC and returned as UTC ISO timestamps.

| Records | Purpose |
| --- | --- |
| users, refresh_tokens | Unique account email, password hash, current role, active state, unique token digest, expiry, revocation and session family |
| agents, agent_tools, agent_policies | Agent configuration, owner, role allowlist and optional delegation target, unique tool and policy assignments |
| security_policies, runtime_settings | Validated rule conditions, decision actions, applicability, priority and runtime bounds |
| agent_sessions, agent_executions | User ownership, agent identity, root and parent links, request correlation, outcome, latency and sanitized result |
| tool_executions, security_detections | Outcome and timing for every tool attempt and redacted findings by inspection stage |
| security_incidents, incident_notes | Correlated detections, workflow state, impacted identities and redacted analyst notes |
| audit_events | Append-only application API, indexed categories, timing, actor, correlation and decision |
| security_test_cases, security_test_results | Immutable-by-API synthetic fixtures and persisted outcome, elapsed time and explanation |

Foreign keys preserve relationships, including parent execution integrity. Composite keys prevent duplicate assignments. Deleting policies cascades assignments and clears the optional incident policy reference. JSON fields store finite structures such as role lists, policy conditions and redacted stage snapshots. Audit search matches category, actor or correlation ID.

The execution API commits execution, tool, audit, detection and incident records before notifying live clients. Authentication and configuration changes have their own transactions. The demonstration seed uses a database marker and PostgreSQL advisory lock and preserves subsequent user edits. Historical root and child records are intentionally synthetic.
