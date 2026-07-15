import { generateIdentityFromSeed } from "../../../src/registration/automation/identity.generator";

describe("identity generator", () => {
  it("produces stable output for the same seed", async () => {
    const first = await generateIdentityFromSeed("seed-alpha");
    const second = await generateIdentityFromSeed("seed-alpha");

    expect(second).toEqual(first);
  });

  it("generates a password that looks human-chosen instead of seed-templated", async () => {
    const identity = await generateIdentityFromSeed("seed-alpha");

    expect(identity.password).not.toContain("seed-alpha");
    expect(identity.password).not.toContain("Codex-");
    expect(identity.password).not.toContain("-safe1");
    expect(identity.password.length).toBeGreaterThanOrEqual(13);
    expect(identity.password.length).toBeLessThanOrEqual(15);
    expect(identity.password).toMatch(/[A-Z]/);
    expect(identity.password).toMatch(/[a-z]/);
    expect(identity.password).toMatch(/\d/);
    expect(identity.password).toMatch(/[!@#$%&]/);
  });

  it("spreads names across a much larger pool", async () => {
    const names = new Set(
      await Promise.all(Array.from({ length: 50 }, async (_, index) => (await generateIdentityFromSeed(`seed-${index}`)).name)),
    );

    expect(names.size).toBeGreaterThan(25);
  });

  it("keeps the name and birthdate fields coherent", async () => {
    const identity = await generateIdentityFromSeed("seed-coherent");

    expect(identity.firstName).toBeTruthy();
    expect(identity.lastName).toBeTruthy();
    expect(identity.name).toBe(`${identity.firstName} ${identity.lastName}`);
    expect(identity.birthdate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number(identity.age)).toBeGreaterThanOrEqual(18);
    expect(Number(identity.age)).toBeLessThanOrEqual(40);
  });
});
