import { AuthTokenGuard } from "../src/auth/auth.token.guard";

describe("AuthTokenGuard", () => {
  const buildContext = (token: string | null, url = "/api/jobs") => ({
    switchToHttp: () => ({
      getRequest: () => ({
        headers: token ? { authorization: `Bearer ${token}` } : {},
        url,
      }),
    }),
  });

  it("allows api routes by default", () => {
    const guard = new AuthTokenGuard();
    expect(guard.canActivate(buildContext(null) as any)).toBe(true);
  });

  it("skips non-api routes", () => {
    const guard = new AuthTokenGuard();
    expect(guard.canActivate(buildContext(null, "/health") as any)).toBe(true);
  });
});
