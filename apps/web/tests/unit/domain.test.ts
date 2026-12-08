import { afterEach, describe, expect, it, vi } from "vitest";
import { configuredOrigin, requiredOrigin } from "../../../../packages/deployment/origin";
import { appOrigin, isScmRequestOrigin } from "../../lib/app-origin";
import { scmAbsoluteUrl } from "../../lib/scm-path";
import { readFileSync } from "node:fs";

afterEach(() => vi.unstubAllEnvs());
describe("domain-independent SCM deployment", () => {
  for (const origin of ["https://academy-one.test", "https://learning-two.test:8443"]) {
    it(`keeps email links, API origin checks and the PWA on ${origin}`, () => {
      vi.stubEnv("NEXT_PUBLIC_APP_URL", origin + "/");
      expect(appOrigin()).toBe(origin);
      expect(scmAbsoluteUrl("/auth/confirm?type=recovery", appOrigin())).toBe(`${origin}/scm/auth/confirm?type=recovery`);
      const request = (value: string) => new Request("http://127.0.0.1:3000/scm/api/academic", { headers: { origin: value, "x-forwarded-host": new URL(origin).host } });
      expect(isScmRequestOrigin(request(origin))).toBe(true);
      expect(isScmRequestOrigin(request("https://retired-domain.test"))).toBe(false);
      expect(isScmRequestOrigin(request("http://127.0.0.1:3000"))).toBe(true);
      const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
      for (const path of [manifest.id, manifest.scope, manifest.start_url, ...manifest.icons.map((icon: { src: string }) => icon.src)]) {
        expect(new URL(path, origin).origin).toBe(origin);
        expect(path.startsWith("/scm/")).toBe(true);
      }
    });
  }
  it("rejects missing, insecure and malformed deployment origins without echoing secrets", () => {
    expect(() => requiredOrigin("", "PUBLIC_ORIGIN")).toThrow("Set PUBLIC_ORIGIN");
    for (const value of ["http://remote.test", "https://user:secret@remote.test", "https://remote.test/scm", "https://remote.test/?token=private", "https://remote.test/#fragment", "//remote.test", "not-a-url"]) {
      expect(() => configuredOrigin(value, "PUBLIC_ORIGIN")).toThrow(/PUBLIC_ORIGIN/);
    }
    expect(configuredOrigin("http://localhost:3000/", "LOCAL_ORIGIN")).toBe("http://localhost:3000");
  });
});
