#!/usr/bin/env node
// expo-glint CLI: list / add components into your project.
// Registry source: GLINT_REGISTRY env var (local repo path or raw base URL).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, basename } from "node:path";

const BASE =
  process.env.GLINT_REGISTRY ||
  "https://raw.githubusercontent.com/889-dj/expo-glint/main";

async function load(path) {
  if (/^https?:\/\//.test(BASE)) {
    const res = await fetch(`${BASE}/${path}`);
    if (!res.ok) throw new Error(`Fetch failed (${res.status}): ${path}`);
    return res.text();
  }
  return readFile(join(BASE, path), "utf8");
}

const [cmd, name] = process.argv.slice(2);
const registry = JSON.parse(await load("registry/registry.json"));

if (cmd === "list") {
  for (const [k, v] of Object.entries(registry.components)) console.log(`${k}  —  ${v.description}`);
} else if (cmd === "add" && name) {
  const c = registry.components[name];
  if (!c) { console.error(`Unknown component "${name}". Try: list`); process.exit(1); }
  const outDir = join(process.cwd(), "components", "glint");
  await mkdir(outDir, { recursive: true });
  for (const f of c.files) {
    const dest = join(outDir, basename(f));
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, await load(f));
    console.log(`added ${dest}`);
  }
  if (c.dependencies.length) console.log(`\nInstall deps:\n  npx expo install ${c.dependencies.join(" ")}`);
} else {
  console.log("Usage: expo-glint <list | add <component>>");
}
