import { createContext, useContext, useEffect, useState } from "react";

let csrfToken = "";

export function setCsrf(value) {
  csrfToken = value ?? "";
}

export class ApiError extends Error {
  constructor(status, body) {
    const detail = body?.detail;
    super(typeof detail === "string" ? detail : detail?.detail ?? "Не удалось выполнить запрос");
    this.status = status;
    this.fields = body?.fields ?? detail?.fields ?? {};
  }
}

export async function api(path, { method = "GET", body, signal } = {}) {
  const headers = { Accept: "application/json" };
  if (method !== "GET") {
    headers["X-Avtoto-Request"] = "1";
    if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
  }
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`/api${path}`, {
    method, headers, signal, body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && !["/login", "/session"].includes(path)) {
      window.dispatchEvent(new Event("avtoto-session-ended"));
    }
    throw new ApiError(response.status, result);
  }
  return result;
}

export const PlanRequest = createContext(api);
export const usePlanRequest = () => useContext(PlanRequest);

export function useResource(path) {
  const request = usePlanRequest();
  const [state, setState] = useState({ path: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request(path, { signal: controller.signal }).then(
      data => { if (!controller.signal.aborted) setState({ path, request, data }); },
      error => {
        if (!controller.signal.aborted) setState({ path, request, error });
      },
    );
    return () => controller.abort();
  }, [path, attempt, request]);
  const current = state.path === path && state.request === request;
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    reload: () => setAttempt(value => value + 1),
  };
}
