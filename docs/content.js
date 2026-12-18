// Docs pages, written in a small Markdown subset. {{count}} is replaced with the component count.
window.GLINT_DOCS = [
  {
    id: "introduction",
    title: "Introduction",
    md: `
expo-glint is a library of {{count}} animated components for Expo and React Native, built with Skia and Reanimated. You copy the source into your project and own it, the same way you would with shadcn/ui or React Bits on the web.

## What you get

- **Shaders and backgrounds**: aurora, plasma, mesh gradients, ripples, starfields, particles.
- **Text effects**: shuffle, split, glitch, wave, ticker, typewriter and more.
- **Buttons and loaders**: ripple, magnetic, hold-to-confirm, slide-to-confirm, shimmer, progress ring.
- **Cards and touch**: tilt, spotlight, flip, swipe deck, dock, goo trail, flow gallery.

Browse them all on the [components page](#/components). Every page has a live Expo Snack, the source, and the props.

## How it works

1. A registry file lists every component, the files it needs and its dependencies.
2. A tiny CLI reads the registry and copies those files into \`components/glint/\` in your app.
3. You install the listed dependencies and import the component. That is all.

There is nothing to configure and no provider to wrap your app in.

## Principles

- **You own the code.** Components land as source files, so you can change anything.
- **Props first.** The details you would want to tweak are props.
- **Work on the UI thread.** Animation runs in Reanimated worklets and Skia, so JavaScript can stay busy without dropping frames.
- **Cheap by default.** Full-screen shaders render at reduced resolution and are scaled up, and particle effects are drawn in a few batched calls.

## Use motion with care

Two or three effects per screen is plenty. Effects compete for attention and for the GPU, so save them for the moments that matter. Test on a real mid-range phone, not only on a simulator.
`,
  },
  {
    id: "installation",
    title: "Installation",
    md: `
## 1. Requirements

An Expo project. The demo app in this repo is built on Expo SDK 58 with React Native 0.88, so that is the version everything is checked against.

Skia and Reanimated are the only runtime dependencies. Text and touch components that do not use Skia only need Reanimated. Each component page lists exactly what it needs.

## 2. Install the dependencies

\`\`\`bash
npx expo install @shopify/react-native-skia react-native-reanimated react-native-worklets
\`\`\`

Expo's default Babel preset already handles the Reanimated and worklets plugin. If you use a custom \`babel.config.js\`, make sure \`react-native-worklets/plugin\` is the last plugin.

## 3. Add a component

Use the CLI (see [CLI](#/docs/cli)):

\`\`\`bash
curl -fsSL https://raw.githubusercontent.com/889-dj/expo-glint/main/packages/cli/bin/glint.mjs | node - add aurora-background
\`\`\`

Or copy the file by hand: open the component page, go to the **Source** tab, and save it as \`components/glint/<name>.tsx\`. A few components share a helper (\`use-drag-scrub.ts\`); the Source tab lists every file you need.

## 4. Use it

\`\`\`tsx
import { AuroraBackground } from "./components/glint/aurora-background";

export default function Screen() {
  return (
    <AuroraBackground>
      {/* your content */}
    </AuroraBackground>
  );
}
\`\`\`

## Expo Go or a development build?

Skia and Reanimated are included in Expo Go for the SDK versions it supports, so you can try most things there. If a native module is missing for your SDK, or you pin different versions, use a development build:

\`\`\`bash
npx expo prebuild
npx expo run:ios   # or run:android
\`\`\`
`,
  },
  {
    id: "cli",
    title: "CLI",
    md: `
The CLI has two commands.

\`\`\`bash
# list every component
node glint.mjs list

# copy one into ./components/glint/
node glint.mjs add flip-card
\`\`\`

\`add\` writes the component files into \`components/glint/\` in the folder you run it from, then prints the \`npx expo install\` line for its dependencies.

## Running it today

The CLI is a single file with no dependencies, so you can run it straight from GitHub without installing anything:

\`\`\`bash
curl -fsSL https://raw.githubusercontent.com/889-dj/expo-glint/main/packages/cli/bin/glint.mjs | node - list
curl -fsSL https://raw.githubusercontent.com/889-dj/expo-glint/main/packages/cli/bin/glint.mjs | node - add flip-card
\`\`\`

It is not published to npm yet, so \`npx expo-glint add <name>\` will only work once it is. The component pages show the command that works today.

## Using a different registry

Set \`GLINT_REGISTRY\` to a local checkout or to any base URL that serves the repo layout. This is handy for working on components or hosting your own copy:

\`\`\`bash
GLINT_REGISTRY=/path/to/expo-glint node packages/cli/bin/glint.mjs list
\`\`\`
`,
  },
  {
    id: "performance",
    title: "Performance",
    md: `
These components are meant to stay smooth on mid-range phones. A few things to know.

## Shaders render small

Full-screen shader backgrounds (aurora, plasma, orbs, ripple water, mesh gradient) have a \`quality\` prop. They draw at that fraction of the screen resolution and scale up, which is invisible on soft effects and much cheaper. Lower it first if a screen drops frames.

## Few draw calls

Particles, confetti, meteors and fireflies draw all of their points in a handful of batched calls, so raising the count is cheap. Counts still add up on low-end devices, so tune \`count\` for your audience.

## Touch is optional

Interactive backgrounds take an \`interactive\` prop. Turn it off when the surface sits behind content that should own the touches.

## Everything on the UI thread

Animation state lives in Reanimated shared values and Skia derived values. Tapping, dragging and looping do not go through React state, so a busy JS thread will not stutter them.

## Tips

- Use two or three effects per screen.
- Put a grain overlay over flat gradients rather than adding more motion.
- Test on a real device, with a release build when you can. Dev builds are slower.
`,
  },
  {
    id: "ai",
    title: "Working with AI",
    md: `
The site has a few shortcuts for pasting components into a coding agent.

- **Copy for AI** on every component page copies a Markdown summary: description, install command, dependencies, props and the full source.
- **Copy as Markdown** on every docs page copies that page.
- **llms.txt** is a plain-text index of the library with a link to the raw source of every component. Open [llms.txt](llms.txt) and give it to your agent.

A prompt that works well:

\`\`\`text
Add the expo-glint "mesh-gradient" component to this Expo app as the background of my
Home screen. Source and props are in the attached Markdown. Install any missing dependencies.
\`\`\`
`,
  },
  {
    id: "contributing",
    title: "Adding a component",
    md: `
Everything lives in one repo: [github.com/889-dj/expo-glint](https://github.com/889-dj/expo-glint).

1. **Write the component** in \`demo/components/glint/<name>.tsx\`. Keep it dependency-light and put the dependencies and a short description in a comment at the top.
2. **Register it** in \`registry/registry.json\` with its description, files and dependencies.
3. **Add a demo** to \`demo/showcase/demos.tsx\` so it shows up in the demo app. Give it a category, a one-line blurb and the list of key props.
4. **Add a Snack example** to \`docs/examples.mjs\`.
5. **Regenerate the site data:** \`node docs/build.mjs\`.
6. **Typecheck:** \`cd demo && npx tsc --noEmit\`.

## House rules

- Animate on the UI thread. Do not read a Skia clock or a shared value from the JS thread to time things.
- Do not call plain helper functions from inside a worklet. Inline them or mark them as worklets.
- Do not wait for \`onLayout\` before the first frame if you can start from the window size.
- Keep the look quiet: no springs that wobble, no rainbow defaults.
`,
  },
  {
    id: "faq",
    title: "FAQ",
    md: `
## Why isn't this an npm package?

You copy the source so you can change it. Installing a package would make every tweak a fork. The CLI only copies files.

## Do the previews run on the web?

Yes. Each component page embeds the real component, built for the web with Skia's WebAssembly renderer, so it runs in your browser with nothing to start. Click and drag on it. It will be smoother on a phone.

Three components can't run in a browser and show a note instead: Flow Gallery (it needs a Skia feature the browser build lacks), and Gradient Text and Shiny Text (they use system fonts, which Skia can't reach in a browser). Use the **Try in Snack** tab for those.

## Which components need Skia?

Anything marked **Skia + Reanimated** on its card. The rest only need Reanimated.

## A shader component is blank. What now?

In development you will see a warning like \`[expo-glint] ... failed to compile\` if a shader did not compile on your device. Please [open an issue](https://github.com/889-dj/expo-glint/issues) with the warning and your device.

## Can I use these in a bare React Native app?

They only rely on React Native, Reanimated and Skia, so they should work, but the CLI and docs are written for Expo.
`,
  },
];
