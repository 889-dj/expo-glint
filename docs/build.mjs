// Generates docs/data.js from the registry, the component sources and the showcase metadata.
// Run: node docs/build.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COMMON, EXAMPLES } from "./examples.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

const registry = JSON.parse(read("registry/registry.json"));
const demos = read("demo/showcase/demos.tsx");

const meta = {};
const re =
  /id: "([^"]+)",\s+name: "([^"]+)",\s+category: "([^"]+)",[\s\S]*?blurb: "((?:[^"\\]|\\.)*)",\s+props: \[([^\]]*)\]/g;
for (const m of demos.matchAll(re)) {
  meta[m[1]] = {
    name: m[2],
    category: m[3],
    blurb: JSON.parse(`"${m[4]}"`),
    props: JSON.parse(`[${m[5]}]`),
  };
}

const STYLES = `const s = StyleSheet.create({
  stage: { flex: 1, backgroundColor: "#09090b", alignItems: "center", justifyContent: "center", padding: 24, gap: 24 },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  title: { color: "#fafafa", fontSize: 40, fontWeight: "800", letterSpacing: -1, textAlign: "center" },
  sub: { color: "#a1a1aa", fontSize: 16, marginTop: 10, textAlign: "center" },
  big: { color: "#fafafa", fontSize: 46, fontWeight: "800", letterSpacing: -1 },
  label: { color: "#71717a", fontSize: 13, letterSpacing: 0.3 },
  kicker: { color: "#a1a1aa", fontSize: 12, letterSpacing: 2, fontWeight: "700" },
  pill: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.1)", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.22)" },
  pillText: { color: "#fafafa", fontWeight: "600" },
  chip: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.08)", marginRight: 10 },
  chipText: { color: "#fafafa", fontWeight: "600" },
  cardTitle: { color: "#fafafa", fontSize: 20, fontWeight: "700" },
  cardSub: { color: "#a1a1aa", fontSize: 15, lineHeight: 21, marginTop: 4 },
  deckCard: { flex: 1, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.14)", padding: 24, justifyContent: "flex-end" },
  bigButton: { paddingHorizontal: 34, paddingVertical: 20, borderRadius: 999, backgroundColor: "#fafafa" },
  bigButtonText: { color: "#09090b", fontSize: 17, fontWeight: "700" },
});`;

function appFor(id, ex) {
  const lines = [];
  lines.push(`import React, { useState } from "react";`);
  lines.push(`import { Pressable, StyleSheet, Text, View } from "react-native";`);
  lines.push(ex.imports);
  lines.push("");
  const helpers = [];
  for (const [name, code] of Object.entries(COMMON)) {
    if (ex.body.includes(`<${name}`)) helpers.push(code);
  }
  if (ex.body.includes("<Pill")) helpers.push(COMMON.Pill);
  if (ex.helpers) helpers.unshift(ex.helpers);
  const body = ex.full
    ? ex.body
    : `<View style={s.stage}>\n      ${ex.body}\n    </View>`;
  const needsLabel = body.includes("<Label");
  if (needsLabel && !helpers.includes(COMMON.Label)) helpers.push(COMMON.Label);
  const uniq = [...new Set(helpers)];
  if (uniq.length) lines.push(uniq.join("\n\n"), "");
  lines.push(
    `export default function App() {`,
    ex.setup ? `  ${ex.setup}` : null,
    `  return (`,
    `    ${body}`,
    `  );`,
    `}`,
    "",
    STYLES,
    "",
  );
  return lines.filter((l) => l !== null).join("\n");
}

// Components the browser preview can't run: Flow Gallery and the image-shader effects need a runtime-shader
// feature the Skia web build lacks,
// and the two Skia text components rely on system fonts, which don't exist in a browser.
const NO_WEB = new Set(["flow-gallery", "gradient-text", "shiny-text", "chromatic-image", "pixel-transition", "liquid-glass", "glass-reveal", "camera-island", "crumple-delete", "ink-reveal"]);

const CONTROLS = JSON.parse(fs.readFileSync(path.join(here, "..", "registry", "controls.json"), "utf8"));

// Alternative versions of a component are separate components in their own files (not a prop).
const VARIANT_GROUPS = {
  "slide-confirm": [["Key & Lock", "slide-confirm-key"], ["Ripcord", "slide-confirm-ripcord"], ["Rail Lever", "slide-confirm-lever"]],
  "hold-button": [["Fuse", "hold-button-fuse"], ["Pressure Gauge", "hold-button-gauge"], ["Glass Pane", "hold-button-pane"]],
  marquee: [["Theatre Lights", "marquee-lights"], ["Ticker Tape", "marquee-tape"], ["LED Matrix", "marquee-matrix"]],
  "shimmer-skeleton": [["Flashlight", "shimmer-flashlight"], ["Blueprint", "shimmer-blueprint"]],
  "loading-dots": [["Marble Run", "loading-dots-marble"], ["Squash & Bounce", "loading-dots-bounce"], ["Sand", "loading-dots-sand"]],
  "confetti-burst": [["Party Popper", "confetti-popper"], ["Champagne", "confetti-champagne"], ["Piñata", "confetti-pinata"]],
  "toast-stack": [["Corkboard", "toast-corkboard"], ["Toaster", "toast-toaster"]],
};
function variantsFor(id) {
  const g = VARIANT_GROUPS[id];
  if (!g) return null;
  return g.map(([label, file]) => {
    const name = file.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join("");
    const src = read(`demo/components/glint/${file}.tsx`);
    const m = src.match(new RegExp(`export type ${name}Props = \\{([\\s\\S]*?)\\n\\};`));
    const props = m ? [...m[1].matchAll(/^  (\w+)\??:/gm)].map((x) => x[1]) : [];
    return { label, name, file, props, controls: CONTROLS[file] ?? null };
  });
}

const components = [];
const missing = [];
for (const [id, entry] of Object.entries(registry.components)) {
  const m = meta[id];
  const ex = EXAMPLES[id];
  if (!m) missing.push(`${id}: no showcase metadata`);
  if (!ex) missing.push(`${id}: no example`);
  if (!m || !ex) continue;

  const toSnack = (f) => "glint/" + path.basename(f);
  const files = entry.files.map((f) => ({ path: toSnack(f), contents: read(f) }));
  // Examples that import a second component need its source in the Snack too.
  for (const extra of ex.extraFiles ?? []) {
    const e = registry.components[extra];
    for (const f of e.files) {
      if (!files.some((x) => x.path === toSnack(f))) files.push({ path: toSnack(f), contents: read(f) });
    }
  }
  const deps = new Set(entry.dependencies);
  for (const extra of ex.extraFiles ?? []) registry.components[extra].dependencies.forEach((d) => deps.add(d));
  if (deps.has("react-native-reanimated")) deps.add("react-native-worklets");

  components.push({
    id,
    name: m.name,
    category: m.category,
    blurb: m.blurb,
    props: m.props,
    install: `npx expo-glint add ${id}`,
    skia: deps.has("@shopify/react-native-skia"),
    noWeb: NO_WEB.has(id),
    dependencies: [...deps],
    files,
    example: appFor(id, ex),
    controls: CONTROLS[id] ?? null,
    variants: variantsFor(id),
  });
}

if (missing.length) {
  console.error("Missing:\n  " + missing.join("\n  "));
  process.exit(1);
}

const order = ["Backgrounds", "Text", "Buttons", "Loaders", "Cards", "Media", "Touch"];
components.sort(
  (a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name),
);

fs.writeFileSync(
  path.join(here, "data.js"),
  "// Generated by docs/build.mjs — do not edit.\nwindow.GLINT = " + JSON.stringify({ order, components }) + ";\n",
);
console.log(`Wrote docs/data.js with ${components.length} components`);

// llms.txt: a plain-text index for coding agents, linking to the raw source of each component.
const RAW = "https://raw.githubusercontent.com/889-dj/expo-glint/main";
const llms = [
  "# expo-glint",
  "",
  "> Copy-paste animated components for Expo and React Native, built with Skia and Reanimated. You copy the source into your project and own it.",
  "",
  "Add a component with the CLI (run from your Expo project root):",
  "",
  `    npx expo-glint add <component-id>`,
  "",
  "Then install the dependencies the CLI prints, with `npx expo install`.",
  "",
  ...order.flatMap((cat) => [
    `## ${cat}`,
    "",
    ...components
      .filter((c) => c.category === cat)
      .map((c) => {
        const main = c.files[0].path.replace("glint/", "");
        return `- [${c.name}](${RAW}/demo/components/glint/${main}): ${c.blurb} id: ${c.id}; needs ${c.dependencies.join(", ")}; props: ${c.props.join(", ")}`;
      }),
    "",
  ]),
].join("\n");
fs.writeFileSync(path.join(here, "llms.txt"), llms);
console.log("Wrote docs/llms.txt");

// Cache-bust the page's own assets so a deploy shows up straight away.
{
  const f = path.join(here, "index.html");
  const stamp = Date.now().toString(36);
  const html = fs.readFileSync(f, "utf8").replace(/(href|src)="(style\.css|app\.js|data\.js|content\.js)(\?v=\w+)?"/g, `$1="$2?v=${stamp}"`);
  fs.writeFileSync(f, html);
}
