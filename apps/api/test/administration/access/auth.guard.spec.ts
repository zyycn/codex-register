import { AdminTokenGuard } from "../../../src/administration/access/admin-token.guard";

describe("AdminTokenGuard", () => {
  const buildContext = (
    token: string | null,
    url = "/api/jobs",
    query: Record<string, string | undefined> = {},
  ) => ({
    switchToHttp: () => ({
      getRequest: () => ({
        headers: token ? { authorization: `Bearer ${token}` } : {},
        query,
        url,
      }),
    }),
  });

  const originalAdminToken = process.env.ADMIN_TOKEN;

  afterEach(() => {
    if (originalAdminToken === undefined) {
      delete process.env.ADMIN_TOKEN;
      return;
    }
    process.env.ADMIN_TOKEN = originalAdminToken;
  });

  it("allows api routes by default", () => {
    delete process.env.ADMIN_TOKEN;
    const guard = new AdminTokenGuard();
    expect(guard.canActivate(buildContext(null) as any)).toBe(true);
  });

  it("allows api routes with the configured admin token", () => {
    process.env.ADMIN_TOKEN = "secret-token";
    const guard = new AdminTokenGuard();
    expect(guard.canActivate(buildContext("secret-token") as any)).toBe(true);
  });

  it("allows api stream routes with the configured query token", () => {
    process.env.ADMIN_TOKEN = "secret-token";
    const guard = new AdminTokenGuard();
    expect(guard.canActivate(buildContext(null, "/api/dashboard/stream", { token: "secret-token" }) as any)).toBe(true);
  });

  it("rejects api routes with a wrong admin token", () => {
    process.env.ADMIN_TOKEN = "secret-token";
    const guard = new AdminTokenGuard();
    expect(() => guard.canActivate(buildContext("wrong-token") as any)).toThrow("Invalid admin token");
  });

  it("rejects api routes without a bearer token when admin token is configured", () => {
    process.env.ADMIN_TOKEN = "secret-token";
    const guard = new AdminTokenGuard();
    expect(() => guard.canActivate(buildContext(null) as any)).toThrow("Invalid admin token");
  });

  it("skips non-api routes", () => {
    process.env.ADMIN_TOKEN = "secret-token";
    const guard = new AdminTokenGuard();
    expect(guard.canActivate(buildContext(null, "/health") as any)).toBe(true);
  });

  it("always allows oauth callback urls", () => {
    process.env.ADMIN_TOKEN = "secret-token";
    const guard = new AdminTokenGuard();
    expect(guard.canActivate(buildContext(null, "/auth/callback?code=test&state=test") as any)).toBe(true);
    expect(guard.canActivate(buildContext(null, "/api/auth/callback?code=test&state=test") as any)).toBe(true);
  });

  it("allows app metadata without an admin token", () => {
    process.env.ADMIN_TOKEN = "secret-token";
    const guard = new AdminTokenGuard();
    expect(guard.canActivate(buildContext(null, "/api/meta") as any)).toBe(true);
    expect(guard.canActivate(buildContext(null, "/api/meta?cache=0") as any)).toBe(true);
  });
});
