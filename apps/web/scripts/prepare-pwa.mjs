import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
const hash = createHash("sha256");
function scan(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) scan(file);
    else if (/\.(tsx?|css|js|json|html|svg|png|webmanifest)$/.test(entry.name)) {
      let data = readFileSync(file);
      if (entry.name === "sw.js") data = Buffer.from(data.toString().replace(/^const VERSION = .*;$/m, "const VERSION = 'BUILD';"));
      hash.update(path.relative(root, file)); hash.update(data);
    }
  }
}
for (const directory of ["app", "components", "lib", "public"]) scan(path.join(root, directory));
scan(path.join(root, "../../packages/deployment"));
hash.update(readFileSync(path.join(root, "next.config.ts")));
hash.update(readFileSync(path.join(root, "package.json")));
const version = `v1-${hash.digest("hex").slice(0, 16)}`;
const file = path.join(root, "public/sw.js");
const original = readFileSync(file, "utf8");
const updated = original.replace(/^const VERSION = .*;$/m, `const VERSION = "${version}";`);
if (original !== updated) writeFileSync(file, updated);
console.log(`SCM service worker prepared: ${version}`);
