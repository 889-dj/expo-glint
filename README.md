# expo-glint

Copy-paste animated components for Expo / React Native, powered by Skia and Reanimated — think React Bits / Aceternity UI, for mobile.

## Layout
- `demo/` — Expo demo app; components live in `demo/components/glint/`
- `registry/registry.json` — component manifest
- `packages/cli/` — `expo-glint list | add <name>`

## Run the demo
```bash
cd demo
npx expo prebuild && npx expo run:ios   # or run:android (dev build; Skia may not be in Expo Go)
```

## Try the CLI locally
```bash
GLINT_REGISTRY=$(pwd) node packages/cli/bin/glint.mjs list
```

## Components
- `aurora-background` — Skia shader aurora
- `flow-gallery` — drifting curved image wall; drag to scroll and smudge, hold to lift
- `plasma-background` — Skia shader plasma
- `shuffle-text` — scramble-then-resolve text (no native deps)
- `shiny-text` — Skia text with a sweeping highlight
- `spotlight-card` — card with a light that follows your finger
- `starfield-background` — parallax twinkling stars (Skia shader)
- `gradient-text` — flowing, seamlessly looping gradient text (Skia)
- `split-text` — staggered letter/word reveal
- `count-up` — UI-thread number counter
- `marquee` — endless seamless scroller
- `tilt-card` — 3D tilt toward your finger
- `border-beam` — comet of light around a card's border (Skia)
- `orbs-background` — soft drifting gradient blobs (Skia)
- `dock` — macOS-style magnifying icon row
- `click-spark` — tap bursts of sparks (Skia)
- `glitch-text` — periodic red/cyan glitch
- `goo-trail` — gooey metaball finger trail (Skia)
- `particles-background` — drifting particles that flee your finger (Skia)
- `dot-grid` — dots that swell and shove aside around your finger (Skia shader)
- `swipe-deck` — swipeable card stack
- `rotating-text` — inline word cycler
- `type-text` — typewriter with cursor
- `grain-overlay` — film grain overlay (Skia shader)
- `wave-text` — letters on a sine wave
- `number-ticker` — odometer digits that roll
- `progress-ring` — gradient circular progress (Skia)
- `confetti-burst` — fire-on-demand confetti (Skia)
- `shimmer-skeleton` — loading shimmer blocks (Skia)
- `ripple-water` — touch ripples on a calm surface (Skia shader)
- `flip-card` — tap-to-flip 3D card
- `magnetic-button` — button that leans toward your finger
- `pulse-rings` — radar-style expanding rings
- `sparkles` — twinkling stars around anything (Skia)
- `meteors` — falling streaks with fading tails (Skia)
- `mesh-gradient` — drifting four-color mesh (Skia shader)
- `ripple-button` — ink ripple from the touch point
- `loading-dots` — travelling-wave dots
- `hold-button` — press and hold to confirm
- `slide-confirm` — slide the knob to confirm
- `morph-blob` — shape-shifting gradient blob (Skia)
- `fireflies` — drifting, twinkling glow dots (Skia)

### Shared helper
`use-drag-scrub.ts` makes drags scrub an animation with momentum. Aurora, Plasma, Orbs, Starfield and Marquee use it; the CLI copies it automatically.

## Docs site

`docs/` is a static site (no build step to serve it) with a page per component: install command, props, source, and a live in-browser preview (plus an Expo Snack for devices).

- After changing components or the showcase metadata: `node docs/build.mjs` (regenerates `docs/data.js`)
- Examples shown on each page live in `docs/examples.mjs`; the Docs pages are in `docs/content.js`
- `node docs/build.mjs` also writes `docs/llms.txt`, an index for coding agents
- The live previews are the demo app exported for the web into `docs/app/`. Rebuild it after changing a component: `node docs/build-app.mjs`
- Preview locally: `cd docs && python3 -m http.server 8000`, then open http://localhost:8000
- Deploy: GitHub → Settings → Pages → Deploy from branch `main`, folder `/docs`
