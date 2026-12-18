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
- `flow-gallery` — drifting curved image wall; drag to smudge, hold to lift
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
