import { Injectable } from "@nestjs/common";
import {
  fetch as undiciFetch,
  type RequestInit as UndiciRequestInit,
  type Response as UndiciResponse,
} from "undici";

import type { GrokApiAccessResult } from "../../domain/grok-account.types";

const DEFAULT_MODEL = "grok-4.5";
const DEFAULT_TIMEOUT_MS = 30_000;
const GROK_USER_AGENT = "sub2api-grok/1.0";
const GROK_CLI_VERSION = "0.2.93";
const MAX_MESSAGE_LENGTH = 1_000;

export type GrokApiAccessFetch = (
  input: string | URL,
  init: UndiciRequestInit,
) => Promise<UndiciResponse>;

export type GrokApiAccessProbeInput = {
  accessToken: string;
  baseUrl: string;
};

export type GrokApiAccessProbeOptions = {
  fetchImpl?: GrokApiAccessFetch;
  timeoutMs?: number;
};

@Injectable()
export class GrokApiAccessProbeService {
  probe(input: GrokApiAccessProbeInput): Promise<GrokApiAccessResult> {
    return probeGrokApiAccess(input);
  }
}

export async function probeGrokApiAccess(
  input: GrokApiAccessProbeInput,
  options: GrokApiAccessProbeOptions = {},
): Promise<GrokApiAccessResult> {
  const accessToken = String(input.accessToken || "").trim();
  if (!accessToken) {
    return failed("Grok 权限检测缺少 access token");
  }

  let responsesUrl: string;
  try {
    responsesUrl = buildResponsesUrl(input.baseUrl);
  } catch (error) {
    return failed(`Grok 权限检测地址无效: ${safeErrorMessage(error)}`);
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    positiveInteger(options.timeoutMs, DEFAULT_TIMEOUT_MS),
  );
  timeout.unref?.();

  try {
    const response = await (options.fetchImpl ?? undiciFetch)(responsesUrl, {
      method: "POST",
      headers: {
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "User-Agent": GROK_USER_AGENT,
        "X-Grok-Client-Version": GROK_CLI_VERSION,
      },
      body: JSON.stringify({
        model: DEFAULT_MODEL,
        input: "hi",
        stream: true,
      }),
      signal: controller.signal,
    });
    const body = await response.text();

    if (response.status !== 200) {
      const message = `Grok Responses API returned ${response.status}: ${summarizeBody(body)}`;
      return isPermissionDenied(response.status, body)
        ? { status: "no-permission", message: truncateMessage(message) }
        : failed(message);
    }

    const terminal = parseTerminalEvent(body);
    if (terminal.type === "completed") {
      return { status: "normal", message: "Grok Responses API 测试通过" };
    }
    if (terminal.type === "error") {
      return isPermissionDeniedMessage(terminal.message)
        ? { status: "no-permission", message: truncateMessage(terminal.message) }
        : failed(terminal.message);
    }
    return failed("Grok Responses API 流未返回 response.completed");
  } catch (error) {
    if (controller.signal.aborted) {
      return failed("Grok 权限检测超时");
    }
    return failed(`Grok 权限检测请求失败: ${safeErrorMessage(error)}`);
  } finally {
    clearTimeout(timeout);
  }
}

function buildResponsesUrl(baseUrlInput: string): string {
  const baseUrl = String(baseUrlInput || "").trim();
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("仅支持 HTTP/HTTPS");
  }
  const path = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = path.endsWith("/responses") ? path : `${path}/responses`;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

function parseTerminalEvent(body: string):
  | { type: "completed" }
  | { type: "error"; message: string }
  | { type: "missing" } {
  for (const rawLine of String(body || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) {
      continue;
    }
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") {
      continue;
    }
    try {
      const event = JSON.parse(data) as Record<string, unknown>;
      const type = String(event.type || "");
      if (type === "response.completed" || type === "response.done" || type === "test_complete") {
        return { type: "completed" };
      }
      if (type === "error" || type === "response.failed") {
        return { type: "error", message: extractEventError(event) };
      }
    } catch {
      continue;
    }
  }
  return { type: "missing" };
}

function extractEventError(event: Record<string, unknown>): string {
  const direct = String(event.error || "").trim();
  if (direct) {
    return direct;
  }
  const response = readObject(event.response);
  const responseError = readObject(response?.error);
  const nested = String(responseError?.message || "").trim();
  return nested || "Grok Responses API 测试失败";
}

function isPermissionDenied(status: number, body: string): boolean {
  return status === 403 && isPermissionDeniedMessage(body);
}

function isPermissionDeniedMessage(message: string): boolean {
  const normalized = String(message || "").toLowerCase();
  return normalized.includes("permission-denied")
    || normalized.includes("access to the chat endpoint is denied");
}

function summarizeBody(body: string): string {
  const normalized = String(body || "").replace(/\s+/g, " ").trim();
  return normalized || "empty response";
}

function failed(message: string): GrokApiAccessResult {
  return { status: "test-failed", message: truncateMessage(message) };
}

function truncateMessage(message: string): string {
  const normalized = String(message || "").trim();
  return normalized.length <= MAX_MESSAGE_LENGTH
    ? normalized
    : `${normalized.slice(0, MAX_MESSAGE_LENGTH - 1)}…`;
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error || "unknown error");
}

function positiveInteger(value: unknown, fallback: number): number {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function readObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}
