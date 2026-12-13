import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, refresh } from "./api";

export function useApi<T>(endpoint: string | null, revision = 0) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(Boolean(endpoint));
  const [retry, setRetry] = useState(0);
  const reload = useCallback(() => setRetry((n) => n + 1), []);
  useEffect(() => {
    if (!endpoint) return;
    const abort = new AbortController();
    setLoading(true);
    setError("");
    api
      .get<T>(endpoint, { signal: abort.signal })
      .then((response) => {
        if (!abort.signal.aborted) setData(response.data);
      })
      .catch((failure: unknown) => {
        if (!abort.signal.aborted) setError(errorMessage(failure));
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [endpoint, retry, revision]);
  return { data, error, loading, reload };
}

export function useLive(token: string | undefined) {
  const [state, setState] = useState("Connecting");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!token) return;
    let stopped = false;
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    const sync = () => setRevision((n) => n + 1);
    function connect() {
      const scheme = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(scheme + "//" + location.host + "/api/live");
      socket.onopen = () => socket.send(JSON.stringify({ token }));
      socket.onmessage = (message) => {
        if (stopped) return;
        const data = JSON.parse(message.data) as { kind: string };
        if (data.kind === "ready") {
          setState("Live");
          attempts = 0;
        }
        if (data.kind !== "heartbeat") sync();
      };
      socket.onclose = (event) => {
        if (stopped) return;
        setState("Reconnecting");
        if (event.code === 4401) void refresh();
        timer = setTimeout(connect, Math.min(15_000, 500 * 2 ** attempts++));
      };
    }
    connect();
    const periodic = setInterval(sync, 30_000);
    window.addEventListener("focus", sync);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(periodic);
      window.removeEventListener("focus", sync);
      socket?.close();
    };
  }, [token]);
  return { state, revision };
}
