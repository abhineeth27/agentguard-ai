import asyncio
import json
import time

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from sqlalchemy import text

from . import auth, lab, manage, operations
from .db import Session
from .telemetry import HTTP, HTTP_LATENCY, SOCKETS, bus, log

app = FastAPI(
    title="AgentGuard AI",
    version="1.0.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    redoc_url=None,
)
for router in (auth.router, manage.router, operations.router, lab.router):
    app.include_router(router, prefix="/api")


@app.exception_handler(RequestValidationError)
async def invalid(_request, error):
    fields = sorted({str(err["loc"][1]) for err in error.errors() if len(err["loc"]) > 1})
    # Report the model field only. Pydantic's default error body can contain submitted secrets.
    return JSONResponse(
        status_code=422, content={"detail": "Invalid request fields.", "fields": fields}
    )


@app.middleware("http")
async def measure(request: Request, call_next):
    started = time.monotonic()
    try:
        response = await call_next(request)
    except Exception as exc:
        log.error(json.dumps({"event": "request_error", "type": type(exc).__name__}))
        response = JSONResponse(status_code=500, content={"detail": "The operation failed safely."})
    route = getattr(request.scope.get("route"), "path", "unmatched")
    if route != "/metrics":
        HTTP.labels(
            request.method
            if request.method in {"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"}
            else "other",
            route,
            str(response.status_code),
        ).inc()
        HTTP_LATENCY.labels(route).observe(time.monotonic() - started)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    log.info(
        json.dumps(
            {
                "event": "http",
                "route": route,
                "status": response.status_code,
                "duration_ms": round((time.monotonic() - started) * 1000),
            }
        )
    )
    return response


@app.get("/health/live")
async def live():
    return {"status": "live"}


@app.get("/health/ready")
async def ready():
    try:
        async with Session() as session:
            await session.execute(text("SELECT 1 FROM alembic_version"))
    except Exception as exc:
        raise HTTPException(503, "Database is not ready.") from exc
    return {"status": "ready"}


@app.get("/metrics", include_in_schema=False)
async def metrics():
    return Response(generate_latest(), headers={"Content-Type": CONTENT_TYPE_LATEST})


async def socket_user(token):
    async with Session() as session:
        user, _ = await auth.resolve(session, token)
        return user


@app.websocket("/api/live")
async def live_events(socket: WebSocket):
    if not auth.trusted_origin(socket.headers):
        await socket.close(code=4403)
        return
    await socket.accept()
    try:
        auth_message = await asyncio.wait_for(socket.receive_json(), 5)
        token = auth_message.get("token") if isinstance(auth_message, dict) else None
        if not isinstance(token, str) or len(token) > 4096:
            raise auth.unauthorized()
        await socket_user(token)
    except (HTTPException, ValueError, TimeoutError, WebSocketDisconnect):
        await socket.close(code=4401)
        return
    queue = bus.subscribe()
    SOCKETS.inc()
    listener = asyncio.create_task(socket.receive())
    try:
        await socket.send_json({"kind": "ready"})
        while True:
            message = asyncio.create_task(queue.get())
            try:
                done, _ = await asyncio.wait(
                    {listener, message}, timeout=15, return_when=asyncio.FIRST_COMPLETED
                )
                if listener in done:
                    if listener.result()["type"] == "websocket.disconnect":
                        break
                    await socket.close(code=4400)
                    break
                user = await socket_user(token)
                if message not in done:
                    await socket.send_json({"kind": "heartbeat"})
                    continue
                event = message.result()
                if user.role != "USER" or (
                    event["actor_id"] == user.id and event["kind"] != "incident"
                ):
                    await socket.send_json(
                        {key: value for key, value in event.items() if key != "actor_id"}
                    )
            finally:
                if not message.done():
                    message.cancel()
    except HTTPException:
        await socket.close(code=4401)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        listener.cancel()
        bus.subscribers.discard(queue)
        SOCKETS.dec()
