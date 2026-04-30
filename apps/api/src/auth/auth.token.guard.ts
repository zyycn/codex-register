import { timingSafeEqual } from "crypto";

import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";

@Injectable()
export class AuthTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string | string[] | undefined>; url?: string }>();
    const url = String(request.url || "");

    if (!url.startsWith("/api")) {
      return true;
    }

    const expectedToken = String(process.env.ADMIN_TOKEN || "").trim();
    if (!expectedToken) {
      return true;
    }

    const bearerToken = extractBearerToken(request.headers.authorization);
    if (!bearerToken || !safeTokenEquals(bearerToken, expectedToken)) {
      throw new UnauthorizedException("Invalid admin token");
    }

    return true;
  }
}

function extractBearerToken(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  const match = String(value || "").match(/^Bearer\s+(.+)$/i);
  return String(match?.[1] || "").trim();
}

function safeTokenEquals(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return timingSafeEqual(actualBuffer, expectedBuffer);
}
