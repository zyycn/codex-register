import { timingSafeEqual } from "crypto";

import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";

@Injectable()
export class AdminTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      query?: Record<string, string | string[] | undefined>;
      url?: string;
    }>();
    const url = String(request.url || "");

    if (isPublicRoute(url)) {
      return true;
    }

    if (!url.startsWith("/api")) {
      return true;
    }

    const expectedToken = String(process.env.ADMIN_TOKEN || "").trim();
    if (!expectedToken) {
      return true;
    }

    const requestToken = extractBearerToken(request.headers.authorization) || extractQueryToken(request.query);
    if (!requestToken || !safeTokenEquals(requestToken, expectedToken)) {
      throw new UnauthorizedException("Invalid admin token");
    }

    return true;
  }
}

function isPublicRoute(url: string): boolean {
  if (url === "/api/meta" || url.startsWith("/api/meta?")) {
    return true;
  }
  return url === "/auth/callback"
    || url.startsWith("/auth/callback?")
    || url === "/api/auth/callback"
    || url.startsWith("/api/auth/callback?");
}

function extractBearerToken(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  const match = String(value || "").match(/^Bearer\s+(.+)$/i);
  return String(match?.[1] || "").trim();
}

function extractQueryToken(query: Record<string, string | string[] | undefined> | undefined): string {
  const value = query?.token;
  return String(Array.isArray(value) ? value[0] : value || "").trim();
}

function safeTokenEquals(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return timingSafeEqual(actualBuffer, expectedBuffer);
}
