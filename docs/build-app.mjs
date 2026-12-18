// Exports the demo app for the web into docs/app/ and makes its paths relative, so the site works
// from any folder or URL prefix (GitHub Pages project sites, a plain static server, a subfolder).
// Run: node docs/build-app.mjs
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "app");
fs.rmSync(out, { recursive: true, force: true });
execSync(`npx expo export -p web --output-dir ${JSON.stringify(out)}`, {
  cwd: path.join(here, "..", "demo"),
  stdio: "inherit",
});

const file = path.join(out, "index.html");
let html = fs.readFileSync(file, "utf8");
html = html.replace(/(src|href)="\/(?!\/)/g, '$1="./');
fs.writeFileSync(file, html);
console.log("Patched docs/app/index.html to use relative paths");
