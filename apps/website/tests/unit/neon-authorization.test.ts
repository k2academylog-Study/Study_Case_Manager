import { describe, expect, it } from "vitest";
import { isNeonAdmin } from "../../lib/neon-auth/authorization";
describe("managed website administrator authorization", () => {
  it("requires the exact trusted admin role", () => {
    for (const user of [null, undefined, {}, { role: "user" }, { role: "superadmin" }, { role: "administrator" }, { role: "not-admin" }]) expect(isNeonAdmin(user)).toBe(false);
    expect(isNeonAdmin({ role: "admin" })).toBe(true);
    expect(isNeonAdmin({ role: "user, admin" })).toBe(true);
  });
});
