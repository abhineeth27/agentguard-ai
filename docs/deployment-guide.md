# Deployment

The reference deployment is Docker Compose. It starts PostgreSQL, applies Alembic migrations, seeds configured baseline and demo rows, and waits for backend readiness before starting the frontend. Grafana automatically provisions the Prometheus data source and runtime dashboard.

1. Install Git, Docker and Docker Compose v2.
2. From the project directory run `docker compose up --build`.
3. Open the UI on localhost port 8080. Grafana listens on port 3000 and Prometheus on 9090.
4. Run `docker compose ps` to check health and `docker compose logs backend` to investigate failures.
5. Run `docker compose exec backend python -m app.seed` to repeat initialization safely. Run `docker compose down` to stop services and preserve volumes.

## Shared environments

Create a new database with demo mode off, private secrets and HTTPS-only cookies. Put an HTTPS reverse proxy in front of the UI and pass through WebSocket upgrades. Use URI-safe PostgreSQL credentials or encode them in the database URL. Set bootstrap credentials for the initial administrator, then remove the bootstrap password from the startup environment. Restrict access to Grafana and Prometheus and keep their credentials separate from application accounts.

A multi-instance deployment needs a shared event broker and durable publishing strategy. Use a transaction outbox, a broker consumer, and per-role delivery. A shared request limiter can reduce the row-lock time held through model calls, and centralized login throttling can protect all instances consistently. Apply migrations as a separate, single deployment job before horizontally scaling the backend.

Back up the database volume and practice restore. Add credential rotation, TLS certificate maintenance, monitoring alerts, dependency maintenance, and explicit data retention policies for persisted responses and audit events.
