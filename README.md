# AgentGuard AI

AgentGuard AI is a local-first security and governance platform for AI agents. It gives operators a shared view of what agents do, applies policy before protected operations, and records enough redacted metadata to investigate a decision. It was built as an independent engineering portfolio project.

## What you can do

- Sign in as an administrator, security analyst, or end user. Register a new end-user account.
- Run the Research Assistant, Data Analyst, Customer Support Assistant, or Workflow Coordinator against synthetic resources with a deterministic mock provider.
- Inspect role and agent authorization, prompt and tool-result detection, redaction, shared budgets, and policy decisions in the Playground.
- Create and assign declarative policies, preview a single inspection stage, and run a fixed synthetic regression suite.
- Follow root and delegated execution traces, search and export audit events, and resolve or annotate incidents.
- Monitor persisted security counts and recent activity with authenticated live updates. Inspect operational time series in the provisioned Grafana dashboard.

## Stack

FastAPI, SQLAlchemy async, Alembic, PostgreSQL, Pydantic, Argon2id, JWT, React, TypeScript, Vite, Tailwind CSS, Recharts, Lucide, React Router, Axios, Prometheus, Grafana, Docker Compose, GitHub Actions, pytest, Vitest, Testing Library, and Playwright. The production-style container uses Python 3.12. Local SQLite is supported for development.

## Run with Docker

From the repository root, run the following with Docker Compose v2. The default environment is a loopback-only demonstration with a mock model. Copy [.env.example](.env.example) to `.env` to customize settings.

```bash
docker compose up --build
```

| Service | Address |
| --- | --- |
| AgentGuard UI | http://127.0.0.1:8080 |
| Interactive API reference | http://127.0.0.1:8080/api/docs |
| Prometheus | http://127.0.0.1:9090 |
| Grafana | http://127.0.0.1:3000 |

Grafana signs in with `admin` and the local default password `agentguard-local`. Open **Dashboards → AgentGuard AI → AgentGuard AI \| Runtime Observability**. Generate activity in the Playground and allow the five-second scrape interval to pass. Rate panels need at least two samples after the relevant series appears.

| Demo role | Email | Development-only password |
| --- | --- | --- |
| Administrator | `admin@agentguard.example` | `AgentGuard-Demo-2026!` |
| Security analyst | `analyst@agentguard.example` | `AgentGuard-Demo-2026!` |
| User | `user@agentguard.example` | `AgentGuard-Demo-2026!` |

## Run without Docker

Requires Python 3.11 or newer and Node.js 22. Run the backend and frontend in separate terminals. The commands below use PowerShell and SQLite.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e './backend[test]'
.\.venv\Scripts\alembic.exe -c backend/alembic.ini upgrade head
.\.venv\Scripts\python.exe -m app.seed
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1
```

Open http://127.0.0.1:5173. On Unix, use `npm` and replace the executables under `.venv\Scripts\` with their counterparts under `.venv/bin/`. Set `AG_DATABASE_URL` to a PostgreSQL asyncpg URL before running any backend command to use PostgreSQL.

## Architecture

```mermaid
flowchart LR
  Browser["React workspace"] --> Proxy["Nginx or Vite"]
  Proxy --> API["FastAPI HTTP and WebSocket"]
  API --> Gateway["Security gateway"]
  Gateway --> Decisions["Detectors and policies"]
  Gateway --> Tools["Bounded synthetic tools"]
  Gateway --> Child["Authorized child execution"]
  Child --> Gateway
  Gateway --> Provider["Mock or OpenAI-compatible provider"]
  API --> DB[("PostgreSQL")]
  Gateway --> DB
  Prometheus["Prometheus"] --> API
  Grafana["Grafana"] --> Prometheus
```

```mermaid
sequenceDiagram
  actor U as User
  participant A as FastAPI
  participant G as Gateway
  participant T as Authorized tool
  participant M as Model provider
  participant D as Database
  U->>A: Bearer token and agent request
  A->>G: Current identity and validated inputs
  G->>G: Authorization, budget, input and system policies
  alt Blocked input
    G->>D: Persist block, detections, audit and configured incident
  else Input allowed
    opt Tool selected
      G->>G: Authorize role, tool, arguments and scope
      G->>T: Invoke only after checks
      T-->>G: Inspect and minimize result
    end
    G->>M: Sanitized request if checks pass
    M-->>G: Inspect output
    G->>D: Persist result or withheld output and audit
  end
  D-->>A: Commit before notifications
  A-->>U: Decision and redacted trace
```

## Configuration

| Variable | Purpose |
| --- | --- |
| `AG_DATABASE_URL` | Async DB URL. SQLite by default in local development. Compose supplies PostgreSQL. |
| `AG_DEMO` | Populate demo users, agents, fixtures, and historical executions. With false, seed only the baseline and optional initial admin. |
| `AG_JWT_SECRET` | HS256 signing secret. Use a private, high-entropy value in a shared deployment. |
| `AG_COOKIE_SECURE` | Make the refresh cookie HTTPS-only. Required with demo mode disabled. |
| `AG_BOOTSTRAP_EMAIL`, `AG_BOOTSTRAP_PASSWORD` | Optional initial administrator for a non-demo database. |
| `AG_OPENAI_URL`, `AG_OPENAI_KEY` | Optional deployment-controlled OpenAI-compatible API base URL and credential. The URL includes the API version path where required. |
| `AG_OLLAMA_URL` | Optional Ollama OpenAI-compatible base URL, commonly ending in `/v1`. |
| `AG_ACCESS_MINUTES`, `AG_REFRESH_HOURS` | Session lifetimes when starting the backend directly. Defaults are 15 minutes and 168 hours. |
| `POSTGRES_PASSWORD`, `GRAFANA_PASSWORD` | Container service passwords. Compose has development defaults. |

To try an external model, configure the service URL and credential, then edit an agent to use the corresponding provider and model. The model receives minimized content and returns text. AgentGuard selects and authorizes tools itself.

## Tests and API

```powershell
.\.venv\Scripts\ruff.exe check backend
.\.venv\Scripts\ruff.exe format --check backend
.\.venv\Scripts\python.exe -m pytest backend --cov=app --cov-report=term-missing
cd frontend
npm run lint
npm run format
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Run Playwright with both services running. Set `AG_E2E_URL=http://127.0.0.1:8080` to target Compose. Set `AG_TEST_DATABASE_URL` to a dedicated PostgreSQL test database to run backend integration tests against PostgreSQL. The test account needs permission to create and remove its temporary schemas.

The [API reference](docs/api-reference.md) describes authentication, runtime routes, permissions, and WebSocket recovery. OpenAPI is available at `/api/openapi.json`. Run `python -m app.seed` again to check idempotency. Seeded rows are marked **Demo** and included in aggregate activity.

## Verification

The development run passed all 20 pytest tests on Python 3.12 with PostgreSQL 16 and again with SQLite. The PostgreSQL run measured 83.33% backend line coverage. Six Vitest component tests and four Playwright Chromium workflows passed. Ruff, TypeScript, ESLint, Prettier, the frontend production build, Alembic schema checks, and Compose configuration validation passed.

Prometheus scraped the running API, and Grafana loaded the nine-panel dashboard and queried real execution metrics. The host lacked a Docker daemon, so the Compose container build and launch remain unverified on this host. The provider adapter was tested against a synthetic OpenAI-compatible HTTP response.

## Project notes

- [Architecture and consistency](docs/architecture.md)
- [Security model and trust boundaries](docs/security-model.md)
- [Database design](docs/database-design.md)
- [Deployment guide](docs/deployment-guide.md)
- [Limitations and improvements](docs/limitations.md)
- [Interview guide and five-minute demonstration](docs/interview-guide.md)

Keyword and pattern detection can miss unfamiliar threats and can flag benign discussion. Authorization and validated tool scope provide independent enforcement. Multi-instance deployment would require a distributed event transport, shared authentication throttling, and operational controls documented in the deployment guide.
