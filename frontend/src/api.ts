import axios from "axios";
import type { User } from "./types";

type Session = { access_token: string; user: User };
export const api = axios.create({ baseURL: "/api", timeout: 45_000 });
let session: Session | null = null;
let pending: Promise<Session | null> | null = null;
const listeners = new Set<(current: Session | null) => void>();

export function setSession(value: Session | null) {
  session = value;
  listeners.forEach((listener) => listener(value));
}
export function subscribe(listener: (current: Session | null) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export async function refresh() {
  if (!pending) {
    const rotate = async () => {
      try {
        const response = await api.post<Session>("/auth/refresh");
        setSession(response.data);
        return response.data;
      } catch {
        setSession(null);
        return null;
      }
    };
    pending = (
      typeof navigator !== "undefined" && navigator.locks
        ? navigator.locks.request("agentguard-refresh", rotate)
        : rotate()
    ).finally(() => {
      pending = null;
    });
  }
  return pending;
}
api.interceptors.request.use((config) => {
  if (session) config.headers.Authorization = "Bearer " + session.access_token;
  return config;
});
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config;
    if (
      error.response?.status === 401 &&
      request &&
      !request.url?.startsWith("/auth/") &&
      !request._retried
    ) {
      request._retried = true;
      if (await refresh()) return api.request(request);
    }
    throw error;
  },
);

export async function authenticate(
  mode: "login" | "register",
  email: string,
  password: string,
) {
  const { data } = await api.post<Session>("/auth/" + mode, {
    email,
    password,
  });
  setSession(data);
}
export async function signOut() {
  await api.post("/auth/logout");
  setSession(null);
}
export function errorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.detail;
    if (typeof message === "string") {
      const fields = error.response?.data?.fields;
      return Array.isArray(fields) && fields.length
        ? message + " " + fields.join(", ")
        : message;
    }
    if (!error.response)
      return "The application could not reach the API. Check the connection and retry.";
  }
  return "The operation could not be completed. Please retry.";
}
