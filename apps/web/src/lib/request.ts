// @env browser
import axios, { AxiosHeaders, type AxiosError, type AxiosRequestConfig } from "axios";

import { useAuthStore } from "@/stores/auth";

interface ApiErrorPayload {
  statusCode?: number;
  message?: string;
  error?: string;
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(options: {
    message: string;
    status?: number;
    detail?: string;
  }) {
    super(options.message);
    this.name = "ApiRequestError";
    this.status = Number(options.status || 500);
    this.detail = String(options.detail || "");
  }
}

const service = axios.create({
  baseURL: "/api",
  headers: {
    Accept: "application/json",
    "Content-Type": "application/json",
  },
});

service.interceptors.request.use((config) => {
  const auth = useAuthStore();
  const headers = AxiosHeaders.from(config.headers);
  if (auth.token) {
    headers.set("Authorization", `Bearer ${auth.token}`);
  }
  config.headers = headers;
  return config;
});

const request = async <T = unknown>(config: AxiosRequestConfig): Promise<T> => {
  try {
    const response = await service.request<T>(config);
    return response.data;
  }
  catch (error) {
    throw normalizeError(error as AxiosError<ApiErrorPayload>);
  }
};

export default request;

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function normalizeError(error: AxiosError<ApiErrorPayload>): Error {
  if (error.code === "ERR_CANCELED") {
    const abortError = new Error("Request aborted");
    abortError.name = "AbortError";
    return abortError;
  }

  const payload = error.response?.data;
  if (error.response?.status === 401) {
    useAuthStore().clearToken();
    if (window.location.pathname !== "/login") {
      window.location.assign("/login");
    }
  }

  return new ApiRequestError({
    message: String(payload?.message || payload?.error || error.message || "Request failed"),
    status: error.response?.status,
    detail: payload?.error,
  });
}
