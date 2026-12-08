import { describe, expect, it } from "vitest";
import { homeSchema, defaultHome, isWebsiteLink, statisticFieldNames } from "../../lib/home-content";
import { hashPassword, verifyPassword } from "../../lib/password.mjs";
import { openSecret, sealSecret, totpCode, verifyTotp } from "../../lib/mfa.mjs";

describe("website administrator boundaries", () => {
  it("adds programme background controls to older content while preserving edits and card order", () => {
    const legacy = structuredClone(defaultHome);
    const section = legacy.sections.find(section => section.id === "programmes")!;
    for (const item of section.items) for (const key of ["photo", "photoAlt", "photoCredit", "photoPosition"]) delete item[key];
    [section.items[0], section.items[2]] = [section.items[2], section.items[0]];
    section.items[0].body = "Our saved programme description";
    const upgraded = homeSchema.parse(legacy).sections.find(section => section.id === "programmes")!;
    expect(upgraded.items[0].href).toBe(section.items[0].href);
    expect(upgraded.items[0].body).toBe("Our saved programme description");
    expect(upgraded.items[0].photo).toBe("/images/study.jpg");
    upgraded.items[0].photo = "/images/together.jpg";
    legacy.sections.find(section => section.id === "programmes")!.items = upgraded.items;
    expect(homeSchema.parse(legacy).sections.find(section => section.id === "programmes")!.items[0].photo).toBe("/images/together.jpg");
  });
  it("adds editable academy statistics to saved documents without replacing scorer content", () => {
    const legacy = structuredClone(defaultHome);
    const section = legacy.sections.find(section => section.id === "achievements")!;
    for (const key of Object.keys(statisticFieldNames)) delete section.fields[key];
    section.fields.title = "Our approved achievers";
    section.items[0].name = "Saved student name";
    const upgraded = homeSchema.parse(legacy);
    const statistics = upgraded.sections.find(section => section.id === "achievements")!;
    expect(statistics.fields.studentsValue).toBe("7000+");
    expect(statistics.fields.staffValue).toBe("11+");
    expect(statistics.fields.experienceValue).toBe("23");
    expect(statistics.fields.title).toBe("Our approved achievers");
    expect(statistics.items[0].name).toBe("Saved student name");
    statistics.fields.studentsValue = "8000+";
    expect(homeSchema.parse(upgraded).sections.find(section => section.id === "achievements")!.fields.studentsValue).toBe("8000+");
  });
  it("adds the scorer section to legacy documents without replacing saved text or ordering", () => {
    const legacy = structuredClone(defaultHome);
    legacy.sections = legacy.sections.filter(section => section.id !== "achievements");
    legacy.sections.find(section => section.id === "hero")!.fields.title = "An academy heading";
    const upgraded = homeSchema.parse(legacy);
    expect(upgraded.sections.map(section => section.id)).toEqual(defaultHome.sections.map(section => section.id));
    expect(upgraded.sections[0].fields.title).toBe("An academy heading");
    expect(upgraded.sections[1].items).toHaveLength(3);
    expect(upgraded.sections[1].items.every(item => item.status === "Sample")).toBe(true);
  });
  it("accepts scorer portraits and approved status while rejecting unsupported result statuses", () => {
    const content = structuredClone(defaultHome);
    const item = content.sections.find(section => section.id === "achievements")!.items[0];
    item.status = "Verified";
    item.photo = "/api/website/media/11111111-1111-4111-8111-111111111111";
    expect(homeSchema.safeParse(content).success).toBe(true);
    item.status = "Something else";
    expect(homeSchema.safeParse(content).success).toBe(false);
  });
  it("upgrades the saved single-photo hero to four slides without losing its text or images", () => {
    const legacy = structuredClone(defaultHome);
    const hero = legacy.sections.find(section => section.id === "hero")!;
    hero.items = [];
    hero.fields.title = "An existing edited heading";
    hero.fields.background = "/images/learning.jpg";
    hero.fields.backgroundCredit = "Existing approved caption";
    const upgraded = homeSchema.parse(legacy).sections.find(section => section.id === "hero")!;
    expect(upgraded.items).toHaveLength(3);
    expect(upgraded.fields.title).toBe("An existing edited heading");
    expect(upgraded.fields.photo).toBe(hero.fields.photo);
    expect(upgraded.items[0].photo).toBe("/images/learning.jpg");
    expect(upgraded.items[0].photoCredit).toBe("Existing approved caption");
    expect(upgraded.fields).not.toHaveProperty("background");
    upgraded.items.pop();
    expect(homeSchema.safeParse({ ...legacy, sections: legacy.sections.map(section => section.id === "hero" ? upgraded : section) }).success).toBe(false);
  });
  it("keeps links local and rejects executable or protocol-relative destinations", () => {
    expect(isWebsiteLink("/admissions?programme=jee")).toBe(true);
    for (const value of ["javascript:alert(1)", "//example.com", "https://example.com", "/api/website/admin/content", "/admin/dashboard", "/%2fexample.com"]) expect(isWebsiteLink(value)).toBe(false);
  });
  it("rejects unsupported fields, missing sections and a completely hidden homepage", () => {
    const changed = structuredClone(defaultHome);
    changed.sections[0].fields.script = "alert(1)";
    expect(homeSchema.safeParse(changed).success).toBe(false);
    expect(homeSchema.safeParse({ ...defaultHome, sections: defaultHome.sections.slice(1) }).success).toBe(false);
    expect(homeSchema.safeParse({ ...defaultHome, sections: defaultHome.sections.map(s => ({ ...s, enabled: false })) }).success).toBe(false);
  });
  it("accepts section ordering and rejects duplicate section identities", () => {
    const changed = structuredClone(defaultHome);
    changed.sections.reverse();
    expect(homeSchema.safeParse(changed).success).toBe(true);
    changed.sections[0] = changed.sections[1];
    expect(homeSchema.safeParse(changed).success).toBe(false);
  });
  it("verifies salted password hashes without accepting another password", async () => {
    const hash = await hashPassword("A sample passphrase for verification");
    expect(await verifyPassword("A sample passphrase for verification", hash)).toBe(true);
    expect(await verifyPassword("different password", hash)).toBe(false);
    expect(await hashPassword("A sample passphrase for verification")).not.toBe(hash);
  });
  it("matches the RFC 6238 SHA-1 test vectors truncated to six digits", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    for (const [time, code] of [[59, "287082"], [1111111109, "081804"], [1111111111, "050471"], [1234567890, "005924"], [2000000000, "279037"], [20000000000, "353130"]] as const) expect(totpCode(secret, Math.floor(time / 30))).toBe(code);
  });
  it("rejects replayed authenticator steps and detects encrypted-key tampering", () => {
    const previous = process.env.WEBSITE_ADMIN_KEY;
    process.env.WEBSITE_ADMIN_KEY = "a".repeat(64);
    try {
      const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
      const step = Math.floor(Date.now() / 30000), code = totpCode(secret, step);
      expect(verifyTotp(secret, code, step - 1)).toBe(step);
      expect(verifyTotp(secret, code, step + 1)).toBeNull();
      const sealed = sealSecret(secret);
      expect(openSecret(sealed)).toBe(secret);
      const bytes = Buffer.from(sealed, "base64"); bytes[bytes.length - 1] ^= 1;
      expect(() => openSecret(bytes.toString("base64"))).toThrow();
    } finally { if (previous === undefined) delete process.env.WEBSITE_ADMIN_KEY; else process.env.WEBSITE_ADMIN_KEY = previous; }
  });
});
