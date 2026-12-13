# Limitations and next steps

- The detector is heuristic. False positives include training text with role markers or phone-like numbers. False negatives include paraphrases, obfuscation, non-English phrasing and unfamiliar credentials. Risk describes matching rules and is not calibrated probability.
- The mock provider covers demonstrations with deterministic summaries, FAQ or statistics context and a coordinator. It has limited language understanding. External model behavior depends on the configured service and model.
- Agents use a bounded local planner and one proposed tool per execution. Tools are fixed, side-effect-free, and use synthetic data. Sessions group requests for history. They do not automatically replay previous prompts.
- The lab evaluates fixed synthetic stage inputs against current global policy with a bounded fixture context. It does not simulate external providers or arbitrary systems. The backend and browser suites exercise real gateway routes.
- SQLite is a local alternative with different concurrency and deployment characteristics from PostgreSQL. In PostgreSQL, per-user locking spans root execution and can reduce concurrency when a provider is slow.
- Live delivery is process-local, best effort, and bounded. REST is authoritative. Historical seeded data is written to the database; Prometheus counters record process activity from instrumentation and reset on restart.
- Audit APIs are append-only. Administrators with database access can modify them. Production deployments should consider signed export or write-once retention and stricter database permissions.
- Deployment-managed LLM URLs and credentials require operator review. Add provider retention controls, provider integration tests for each deployed model, and stronger policy evaluation before sending regulated data.
- Authentication uses password-based local accounts. Public signup should be made invitation-only for private deployments. Production identity verification, MFA, password recovery, and distributed anti-abuse controls are future work.
