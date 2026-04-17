import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";

@Injectable()
export class AuthTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string>; url?: string }>();
    const url = String(request.url || "");

    if (!url.startsWith("/api")) {
      return true;
    }

    return true;
  }
}
