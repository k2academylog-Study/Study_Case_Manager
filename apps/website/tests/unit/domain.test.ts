import { afterEach, describe, expect, it, vi } from "vitest";
import { websiteOrigin, isWebsiteRequestOrigin } from "../../lib/website-origin";
import { publicSitemap, websiteMetadata } from "../../lib/seo";
import robots from "../../app/robots";

afterEach(() => vi.unstubAllEnvs());
describe("domain-independent website and administrator", () => {
  for (const origin of ["https://academy-one.test", "https://learning-two.test:8443"]) {
    it(`moves metadata and authenticated request checks to ${origin} using environment only`, () => {
      vi.stubEnv("WEBSITE_URL", origin + "/");
      expect(websiteOrigin()).toBe(origin);
      const request = (value?: string) => new Request("http://127.0.0.1:3001/api/website/admin/content", { headers: value ? { origin: value, host: "forged.test", "x-forwarded-host": "forged.test" } : {} });
      expect(isWebsiteRequestOrigin(request(origin))).toBe(true);
      expect(isWebsiteRequestOrigin(request("https://retired-domain.test"))).toBe(false);
      expect(isWebsiteRequestOrigin(request("https://forged.test"))).toBe(false);
      expect(isWebsiteRequestOrigin(request())).toBe(false);
      const metadata = websiteMetadata("/about", { title: "About" });
      expect(new URL(String(metadata.alternates?.canonical), websiteOrigin()).href).toBe(origin + "/about");
      const sitemap = publicSitemap();
      expect(sitemap.every(entry => new URL(entry.url).origin === origin)).toBe(true);
      expect(sitemap.some(entry => entry.url === origin + "/programmes/jee")).toBe(true);
      expect(sitemap.some(entry => /\/(admin|scm|account|auth|api)(\/|$)/.test(new URL(entry.url).pathname))).toBe(false);
      expect(robots().sitemap).toBe(origin + "/sitemap.xml");
    });
  }
  it("requires a configured HTTPS public origin outside local development", () => {
    vi.stubEnv("WEBSITE_URL", ""); expect(websiteOrigin).toThrow("Set WEBSITE_URL");
    vi.stubEnv("WEBSITE_URL", "http://remote.test"); expect(websiteOrigin).toThrow(/HTTPS/);
  });
});
