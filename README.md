<div align="center">

# ✦ expo-glint

**Animated, tactile components for Expo and React Native. Copy them into your app and make them yours.**

Built with [Skia](https://shopify.github.io/react-native-skia/) and [Reanimated](https://docs.swmansion.com/react-native-reanimated/). Think React Bits or Aceternity UI, but for mobile.

[**Browse the components →**](https://889-dj.github.io/expo-glint/)

<br />

<a href="docs/media/crumple-delete.mp4">
  <img src="docs/media/crumple-delete.png" alt="Crumple Delete: swipe a note and it screws itself into a paper ball, then gets lobbed into the bin" width="300" />
</a>

<sub>Crumple Delete. Swipe a note and it crumples under your finger. Let go and it's thrown in the bin. <a href="docs/media/crumple-delete.mp4">Watch the video</a>.</sub>

</div>

<br />

## Why

Most animation libraries give you a black box and a prop list. expo-glint gives you the source. Every component is one self-contained file that you copy into your project, so you can read it, change it and ship it, with nothing to lock you in.

- **Feels physical.** Paper crumples, wax melts, dominoes topple and glass fogs. The components react to your finger instead of just looping.
- **Runs on the UI thread.** Skia draws, Reanimated drives, and nothing waits on the JS thread.
- **Copy and paste.** No runtime package to install, no theme provider, and no wrappers to fight.
- **Typed.** Everything is TypeScript, with exported props types.
- **New ones keep arriving.** The library grows steadily, and the [docs site](https://889-dj.github.io/expo-glint/) always has the full, current list.

## Quick start

Requires an Expo project (SDK 58 and React Native 0.88 are what everything is checked against).

**1. Install the two runtime dependencies**

```bash
npx expo install @shopify/react-native-skia react-native-reanimated react-native-worklets
```

**2. Add a component**

The CLI is a single file with no dependencies. It copies the component into `components/glint/` and prints the install line for anything extra it needs:

```bash
curl -fsSL https://raw.githubusercontent.com/889-dj/expo-glint/main/packages/cli/bin/glint.mjs | node - add crumple-delete
```

To see everything available, use `list`:

```bash
curl -fsSL https://raw.githubusercontent.com/889-dj/expo-glint/main/packages/cli/bin/glint.mjs | node - list
```

> The CLI isn't on npm yet, so `npx expo-glint add <name>` will work once it's published. The curl form above works today.

**3. Use it**

```tsx
import { CrumpleDelete } from "./components/glint/crumple-delete";

export default function Notes() {
  return (
    <CrumpleDelete
      items={[
        { id: "1", title: "Call mum", subtitle: "Sunday", color: "#ec4899" },
        { id: "2", title: "Water the plants", subtitle: "Every Friday", color: "#4ade80" },
      ]}
      onDelete={(id) => console.log("deleted", id)}
    />
  );
}
```

Every component page on the docs site has the install command, props, full source and a live preview.

## Try the demo app

The demo app shows every component with its props and an install command.

```bash
git clone https://github.com/889-dj/expo-glint.git
cd expo-glint/demo
npm install
npx expo start      # open in Expo Go
```

Skia and Reanimated ship with Expo Go for supported SDKs. If a native module is missing for your SDK, make a development build instead:

```bash
npx expo prebuild && npx expo run:ios   # or run:android
```

## Repository layout

| Path | What's in it |
| --- | --- |
| `demo/` | Expo demo app. Components live in `demo/components/glint/` |
| `registry/registry.json` | The manifest the CLI reads: files and dependencies per component |
| `packages/cli/` | The `expo-glint` CLI (`list`, `add`) |
| `docs/` | The static docs site, with live web previews |

## Contributing

Adding a component takes a few steps:

1. Create `demo/components/glint/<id>.tsx` with one exported component and an exported `Props` type.
2. Add a demo to `demo/showcase/demos.tsx` and an entry to `registry/registry.json`.
3. Type-check with `cd demo && npx tsc --noEmit`.
4. Rebuild the docs with `node docs/build.mjs && node docs/build-app.mjs`.

Some house rules that keep components safe on devices:

- Use `"worklet"` on any helper that runs inside a derived value or frame callback.
- Never pass `NaN`, `undefined` or negative sizes to Skia shapes.
- Keep drawing to the common Skia primitives (paths, gradients, circles, rounded rects) and test on a real device, not only on web.

The docs site's Docs section has the full guide.

## License

MIT
