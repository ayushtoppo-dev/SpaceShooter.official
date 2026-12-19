// Release a new version:   node tools/bump.js 2.0.1            (players get an optional update prompt)
//                          node tools/bump.js 2.1.0 2.1.0      (2nd number = minimum version: older ones MUST update)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [version, minVersion] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version || "")) { console.log("Usage: node tools/bump.js 2.0.1 [minVersion]"); process.exit(1); }
const edit = (file, fn) => { const p = path.join(root, file), s = fs.readFileSync(p, "utf8"), t = fn(s); fs.writeFileSync(p, t); console.log("updated", file); };
edit("web/js/config.js", (s) => s.replace(/VERSION: "[^"]*"/, `VERSION: "${version}"`));
edit("web/sw.js", (s) => s.replace(/const VERSION = "[^"]*"/, `const VERSION = "${version}"`));
edit("package.json", (s) => s.replace(/"version": "[^"]*"/, `"version": "${version}"`));
const vj = path.join(root, "web/version.json"), cur = JSON.parse(fs.readFileSync(vj, "utf8"));
fs.writeFileSync(vj, JSON.stringify({ version, minVersion: minVersion || cur.minVersion || "1.0.0" }) + "\n"); console.log("updated web/version.json");
