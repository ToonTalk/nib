// Builds the claude.ai edition from index.html:  node tools/build-artifact.mjs
// Writes artifact/index.html (not kept in git): index.html exactly, less its error-report block, which is for
// toontalk.github.io only. Publish THAT file as the artifact's index.html, never index.html itself.
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
// First, before anything else: the block goes, from its begin line to its end line and the newline after it.
const block = /^<!-- error-reports: begin[\s\S]*?^<!-- error-reports: end -->\r?\n/gm, n = (html.match(block) || []).length;
if (n !== 1) throw new Error("the error-report block: expected it once, found it " + n + " times");
html = html.replace(block, "");
if (/sentry|error-reports|__reportOn/i.test(html)) throw new Error("part of the error-report block is still in the copy");
const out = path.join(root, "artifact"); fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "index.html"), html);
console.log("artifact/index.html written: " + html.length + " characters. Publish it as the artifact's index.html.");
