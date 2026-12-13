# Security model

## Threat model

The platform accepts untrusted browser inputs, model text, and tool data. The main risks are role bypass, unauthorized tool use, instruction override, secret leakage, oversized requests, delegation loops, and misleading audit records. Assumptions include trusted deployment operators, curated synthetic resources, and control over provider endpoints.

## Trust boundaries

- The browser is untrusted. The API derives identity from a signed short-lived JWT, an active refresh family, and the current database user. Registration grants the User role.
- System instructions are administrator-managed. They pass through data inspection and system-stage policies. Prompt and tool content are screened as untrusted text.
- The provider receives a sanitized request, sanitized context, and the system message. Provider output is untrusted text. The backend remains responsible for decisions and tool invocation.
- Tools are predetermined pure functions over synthetic data. Strict Pydantic schemas, role checks, per-agent assignments, record allowlists, timeouts, and shared limits constrain tool access.
- The database contains account emails, password hashes, digests of random refresh tokens, audited identifiers, sanitized responses, and redacted finding metadata. Retain and back up it according to the sensitivity of your deployment.

## Authentication and authorization

Passwords are hashed with Argon2id. The server rotates refresh tokens using a database update and stores only SHA-256 digests. The same-site, HttpOnly refresh cookie is scoped to the authentication path. The browser holds the access JWT in memory. Logout revokes the family and subsequent bearer requests recheck family state. Administrative role and active-status checks run on the server. User traces and session reuse are owner scoped. WebSockets check the origin when provided and revalidate the bearer and current role during delivery.

## Input, tools, and output

The gateway returns a structured decision, risk, matched rules, and withheld-evidence placeholders. Rule configuration uses validated JSON and has no code execution facility. Blocked stages prevent downstream model calls or tool execution. Outputs that fail policy are withheld. The strongest stage decision rolls up to the execution and child decisions roll up to the parent. A configured INCIDENT rule can persist an incident even when another rule allows or redacts the stage.

Heuristics recognize instruction overrides, role markers, some attempts to reveal system text, a restricted-output marker, and structured secret or personal-data patterns. Card-like values require a Luhn checksum. Confidence and risk are rule weights and have no statistical calibration. The engine removes detected values at boundaries and stores placeholders in finding evidence. Audit entries record metadata without duplicating raw prompts or responses. The stored sanitized response is still potentially sensitive because detector coverage is finite.

## Security limitations

Similar words can appear in harmless security training content. Rephrasing, encoding, language variation, and unfamiliar secret formats can evade pattern recognition. The simulator tests a stage, and the lab checks fixed fixtures. End-to-end tests check actual execution boundaries. Local or external providers should only receive data approved for that service. Provider output can be wrong or misleading. In a shared environment, use TLS, penetration testing, dependency review, a retention policy, SSO or MFA, backup protection, and separately managed audit integrity controls. [OWASP LLM Prompt Injection Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html)
