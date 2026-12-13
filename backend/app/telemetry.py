import asyncio
import logging

from prometheus_client import Counter, Gauge, Histogram

HTTP = Counter("agentguard_http_requests_total", "HTTP responses", ["method", "route", "status"])
HTTP_LATENCY = Histogram("agentguard_http_duration_seconds", "HTTP latency", ["route"])
EXECUTIONS = Counter(
    "agentguard_executions_total", "Committed agent executions", ["decision", "status"]
)
VIOLATIONS = Counter("agentguard_policy_violations_total", "Blocking inspection stages", ["stage"])
DETECTIONS = Counter("agentguard_detections_total", "Security findings", ["category", "severity"])
TOOLS_COUNT = Counter("agentguard_tool_calls_total", "Tool outcomes", ["status"])
LLM_LATENCY = Histogram("agentguard_llm_duration_seconds", "Provider latency", ["provider"])
SOCKETS = Gauge("agentguard_websockets", "Authenticated WebSocket connections")
log = logging.getLogger("uvicorn.error.agentguard")


class Bus:
    def __init__(self):
        self.subscribers = set()

    def subscribe(self):
        queue = asyncio.Queue(maxsize=64)
        self.subscribers.add(queue)
        return queue

    def publish(self, kind, actor_id, correlation_id):
        event = {"kind": kind, "actor_id": actor_id, "correlation_id": correlation_id}
        for queue in self.subscribers:
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(event)


bus = Bus()
