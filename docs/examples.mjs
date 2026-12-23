// Per-component Snack examples. Each one becomes the App.tsx of a runnable Expo Snack.
// `body` is JSX; `setup` runs before the return; `full` means the component fills the screen
// itself instead of sitting centered on a dark stage.

export const COMMON = {
  Center: `function Center({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={s.center} pointerEvents="none">
      <Text style={s.title}>{title}</Text>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </View>
  );
}`,
  Label: `function Label({ children }: { children: string }) {
  return <Text style={s.label}>{children}</Text>;
}`,
  Pill: `function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={s.pill}>
      <Text style={s.pillText}>{label}</Text>
    </Pressable>
  );
}`,
};

const ITEMS = `const ITEMS = Array.from({ length: 12 }, (_, i) => ({
  source: "https://picsum.photos/seed/glint-" + i + "/640/400",
  title: "Frame " + (i + 1),
}));`;

export const EXAMPLES = {
  "aurora-background": {
    full: true,
    imports: `import { AuroraBackground } from "./glint/aurora-background";`,
    body: `<AuroraBackground>
      <Center title={"Light that never\\nsits still"} sub="Drag to move the sky." />
    </AuroraBackground>`,
  },
  "plasma-background": {
    full: true,
    imports: `import { PlasmaBackground } from "./glint/plasma-background";`,
    body: `<PlasmaBackground>
      <Center title={"Liquid\\ncolour"} sub="Press and move." />
    </PlasmaBackground>`,
  },
  "orbs-background": {
    full: true,
    imports: `import { OrbsBackground } from "./glint/orbs-background";
import { GrainOverlay } from "./glint/grain-overlay";`,
    extraFiles: ["grain-overlay"],
    body: `<OrbsBackground>
      <Center title={"Quiet,\\nglowing depth"} sub="Soft shapes under a veil of grain." />
      <GrainOverlay amount={0.16} />
    </OrbsBackground>`,
  },
  "starfield-background": {
    full: true,
    imports: `import { StarfieldBackground } from "./glint/starfield-background";`,
    body: `<StarfieldBackground>
      <Center title={"An endless,\\nquiet sky"} sub="Drag up or down to travel." />
    </StarfieldBackground>`,
  },
  "particles-background": {
    full: true,
    imports: `import { ParticlesBackground } from "./glint/particles-background";`,
    body: `<ParticlesBackground count={110}>
      <Center title={"Scatter\\nthe dust"} sub="Put a finger down and push them around." />
    </ParticlesBackground>`,
  },
  "dot-grid": {
    full: true,
    imports: `import { DotGrid } from "./glint/dot-grid";`,
    body: `<DotGrid>
      <Center title={"Every dot\\nis listening"} sub="Drag across the grid." />
    </DotGrid>`,
  },
  "grain-overlay": {
    full: true,
    imports: `import { AuroraBackground } from "./glint/aurora-background";
import { GrainOverlay } from "./glint/grain-overlay";`,
    extraFiles: ["aurora-background"],
    body: `<AuroraBackground colors={["#f97316", "#ec4899", "#6366f1"]} interactive={false}>
      <Center title={"Texture,\\nlike film"} sub="Noise makes flat gradients feel physical." />
      <GrainOverlay amount={0.34} grainSize={1.6} />
    </AuroraBackground>`,
  },
  "ripple-water": {
    full: true,
    imports: `import { RippleWater } from "./glint/ripple-water";`,
    body: `<RippleWater>
      <Center title={"Touch the\\nsurface"} sub="Tap or drag. Rings spread and fade." />
    </RippleWater>`,
  },
  "mesh-gradient": {
    full: true,
    imports: `import { MeshGradient } from "./glint/mesh-gradient";`,
    body: `<MeshGradient style={{ flex: 1 }}>
      <Center title={"Soft, slow,\\nalive"} sub="Four colors, one shader." />
    </MeshGradient>`,
  },
  meteors: {
    full: true,
    imports: `import { Meteors } from "./glint/meteors";`,
    body: `<Meteors style={{ flex: 1, backgroundColor: "#09090b" }}>
      <Center title="Look up" sub="Streaks with fading tails." />
    </Meteors>`,
  },
  fireflies: {
    full: true,
    imports: `import { Fireflies } from "./glint/fireflies";`,
    body: `<Fireflies style={{ flex: 1, backgroundColor: "#09090b" }}>
      <Center title={"After\\ndark"} sub="Drifting, twinkling, cheap." />
    </Fireflies>`,
  },

  "flow-gallery": {
    full: true,
    imports: `import { FlowGallery } from "./glint/flow-gallery";`,
    helpers: ITEMS,
    body: `<FlowGallery items={ITEMS} dark>
      <Center title={"Drift. Smudge.\\nLift."} sub="Drag to scroll · hold a card to lift it" />
    </FlowGallery>`,
  },
  "goo-trail": {
    full: true,
    imports: `import { GooTrail } from "./glint/goo-trail";`,
    body: `<View style={{ flex: 1, backgroundColor: "#0b0b12" }}>
      <GooTrail color="#a78bfa" size={26}>
        <Center title={"Touch is\\nliquid"} sub="Drag a finger anywhere." />
      </GooTrail>
    </View>`,
  },
  dock: {
    imports: `import { Dock, DockEmoji } from "./glint/dock";`,
    body: `<Dock
        items={[
          { key: "a", icon: <DockEmoji emoji="🚀" color="#312e81" /> },
          { key: "b", icon: <DockEmoji emoji="🎨" color="#831843" /> },
          { key: "c", icon: <DockEmoji emoji="⚡️" color="#713f12" /> },
          { key: "d", icon: <DockEmoji emoji="🔥" color="#7f1d1d" /> },
          { key: "e", icon: <DockEmoji emoji="🌊" color="#164e63" /> },
        ]}
      />
      <Label>Slide your finger across the dock</Label>`,
  },
  "click-spark": {
    full: true,
    imports: `import { ClickSpark } from "./glint/click-spark";`,
    body: `<ClickSpark>
      <View style={s.stage}>
        <Text style={s.big}>{"Tap\\nanywhere"}</Text>
        <Label>Sparks follow every touch</Label>
      </View>
    </ClickSpark>`,
  },
  marquee: {
    imports: `import { Marquee } from "./glint/marquee";`,
    body: `<View style={{ alignSelf: "stretch", marginHorizontal: -24, gap: 16 }}>
        <Marquee speed={55}>
          {["Expo", "Reanimated", "Skia", "Haptics", "Router"].map((t) => (
            <View key={t} style={s.chip}><Text style={s.chipText}>{t}</Text></View>
          ))}
        </Marquee>
        <Marquee reverse speed={38}>
          {["Springs", "Shaders", "Gestures", "Skia", "UI thread"].map((t) => (
            <View key={t} style={s.chip}><Text style={s.chipText}>{t}</Text></View>
          ))}
        </Marquee>
      </View>
      <Label>Drag a row sideways</Label>`,
  },

  "spotlight-card": {
    imports: `import { SpotlightCard } from "./glint/spotlight-card";`,
    body: `{[
        ["⚡️", "Instant", "Runs on the UI thread, never blocks JS."],
        ["🎛", "Tunable", "Every colour, size and speed is a prop."],
      ].map(([e, t, sub]) => (
        <SpotlightCard key={t} style={{ alignSelf: "stretch", padding: 22 }}>
          <Text style={{ fontSize: 26, marginBottom: 10 }}>{e}</Text>
          <Text style={s.cardTitle}>{t}</Text>
          <Text style={s.cardSub}>{sub}</Text>
        </SpotlightCard>
      ))}
      <Label>Drag a finger across the cards</Label>`,
  },
  "tilt-card": {
    imports: `import { TiltCard } from "./glint/tilt-card";`,
    body: `<TiltCard style={{ width: 270, height: 350, padding: 26, justifyContent: "space-between" }}>
        <Text style={{ fontSize: 64 }}>🪐</Text>
        <View>
          <Text style={[s.cardTitle, { fontSize: 28 }]}>Saturn</Text>
          <Text style={s.cardSub}>Press and move your finger across the card.</Text>
        </View>
      </TiltCard>`,
  },
  "border-beam": {
    imports: `import { BorderBeam } from "./glint/border-beam";`,
    body: `<BorderBeam style={{ alignSelf: "stretch", padding: 26 }}>
        <Text style={s.kicker}>PRO</Text>
        <Text style={[s.cardTitle, { fontSize: 34, marginTop: 6 }]}>$12 / mo</Text>
        <Text style={[s.cardSub, { marginTop: 8 }]}>Everything in free, plus priority builds.</Text>
      </BorderBeam>`,
  },
  "swipe-deck": {
    imports: `import { SwipeDeck } from "./glint/swipe-deck";`,
    helpers: `const CARDS = [
  ["#6366f1", "#312e81", "Focus", "Block out the noise."],
  ["#ec4899", "#831843", "Create", "Make something new."],
  ["#22d3ee", "#164e63", "Explore", "Go somewhere unplanned."],
  ["#f59e0b", "#713f12", "Build", "Ship the small thing."],
];`,
    body: `<SwipeDeck
        style={{ width: "100%", height: 400 }}
        cards={CARDS.map(([c, d, t, sub]) => (
          <View key={t} style={[s.deckCard, { backgroundColor: d, borderColor: c }]}>
            <Text style={s.cardTitle}>{t}</Text>
            <Text style={s.cardSub}>{sub}</Text>
          </View>
        ))}
      />
      <Label>Swipe the top card away</Label>`,
  },
  "flip-card": {
    imports: `import { FlipCard } from "./glint/flip-card";`,
    helpers: `const face = (bg: string, title: string, sub: string) => (
  <View style={[s.deckCard, { backgroundColor: bg, flex: 1 }]}>
    <Text style={s.cardTitle}>{title}</Text>
    <Text style={s.cardSub}>{sub}</Text>
  </View>
);`,
    body: `<FlipCard
        front={face("#18181b", "Tap to flip", "A 3D turn with real perspective.")}
        back={face("#27272a", "Other side", "Backface hidden, so it stays clean.")}
      />`,
  },
  "elastic-lettering": {
    imports: `import { ElasticLettering } from "./glint/elastic-lettering";`,
    body: `<ElasticLettering text="Pull me apart" fontSize={54} />
      <Label>Drag a letter · tap for a ripple</Label>`,
  },
  "infinite-gallery": {
    imports: `import { InfiniteGallery } from "./glint/infinite-gallery";`,
    helpers: `const WALL = Array.from({ length: 12 }, (_, i) => "https://picsum.photos/seed/glint-wall-" + i + "/480/600");`,
    body: `<InfiniteGallery images={WALL} width={330} height={470} />
      <Label>Drag up and down to fly</Label>`,
  },
  "parallax-carousel": {
    imports: `import { ParallaxCarousel } from "./glint/parallax-carousel";`,
    helpers: `const WALL = Array.from({ length: 12 }, (_, i) => "https://picsum.photos/seed/glint-wall-" + i + "/480/600");`,
    body: `<ParallaxCarousel images={WALL} style={{ width: "100%" }} />
      <Label>Drag sideways · tap a side photo</Label>`,
  },
  "passage-gallery": {
    imports: `import { PassageGallery } from "./glint/passage-gallery";`,
    helpers: `const WIDE = Array.from({ length: 8 }, (_, i) => "https://picsum.photos/seed/glint-pass-" + i + "/600/420");`,
    body: `<PassageGallery images={WIDE} width={330} height={470} />
      <Label>Hold to boost · tap a photo</Label>`,
  },
  "glass-reveal": {
    imports: `import { GlassReveal } from "./glint/glass-reveal";`,
    body: `<GlassReveal source="https://picsum.photos/seed/glint-glass-9/640/800" width={300} height={380} />
      <Label>Drag to clear the glass</Label>`,
  },
  "elastic-sticker": {
    imports: `import { ElasticSticker } from "./glint/elastic-sticker";`,
    body: `<ElasticSticker src="https://picsum.photos/seed/glint-sticker/400/400" width={210} height={210} />
      <Label>Drag it · press a corner</Label>`,
  },
  "receipt-printer": {
    imports: `import { ReceiptPrinter } from "./glint/receipt-printer";`,
    body: `<ReceiptPrinter />`,
  },
  "camera-island": {
    full: true,
    imports: `import { CameraIsland } from "./glint/camera-island";`,
    body: `<View style={{ flex: 1, backgroundColor: "#0b0b0f" }}>
      <CameraIsland />
      <Center title={"Pull the\\nisland down"} sub="Shoot · then shake to develop" />
    </View>`,
  },
  "crumple-delete": {
    imports: `import { CrumpleDelete } from "./glint/crumple-delete";`,
    body: `<CrumpleDelete />`,
  },
  "pull-cord": {
    full: true,
    imports: `import Animated, { interpolateColor, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { PullCord } from "./glint/pull-cord";`,
    setup: `const p = useSharedValue(0);
  const bg = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(p.value, [0, 1], ["#f4f2ec", "#0b0b10"]) }));
  const ink = useAnimatedStyle(() => ({ color: interpolateColor(p.value, [0, 1], ["#18181b", "#fafafa"]) }));
  const sub = useAnimatedStyle(() => ({ color: interpolateColor(p.value, [0, 1], ["#71717a", "#a1a1aa"]) }));`,
    body: `<Animated.View style={[{ flex: 1 }, bg]}>
      <View style={{ flex: 1, justifyContent: "center", padding: 28, gap: 14 }}>
        <Animated.Text style={[{ fontSize: 36, fontWeight: "800", letterSpacing: -1.2, lineHeight: 40 }, ink]}>{"Pull the\\ncord."}</Animated.Text>
        <Animated.Text style={[{ fontSize: 14 }, sub]}>Stretch it past the click to switch light and dark.</Animated.Text>
      </View>
      <PullCord progress={p} style={{ position: "absolute", top: 0, right: 20 }} />
    </Animated.View>`,
  },
  "liquid-ascii": {
    full: true,
    imports: `import { LiquidAscii } from "./glint/liquid-ascii";`,
    body: `<LiquidAscii style={{ flex: 1 }}>
      <Center title={"Water,\\nin text"} sub="Press to ripple · drag to stir" />
    </LiquidAscii>`,
  },
  "metaballs": {
    full: true,
    imports: `import { Metaballs } from "./glint/metaballs";`,
    body: `<Metaballs style={{ flex: 1 }}>
      <Center title={"Soft things\\nthat merge"} sub="Press and drag to add a blob" />
    </Metaballs>`,
  },
  "holographic-card": {
    imports: `import { HolographicCard } from "./glint/holographic-card";`,
    body: `<HolographicCard width={300} height={190}>
        <View style={{ flex: 1, padding: 22, justifyContent: "space-between" }}>
          <Text style={{ color: "#fafafa", fontSize: 20, fontWeight: "800", letterSpacing: 4 }}>GLINT</Text>
          <Text style={{ color: "rgba(250,250,250,0.6)", fontSize: 12, letterSpacing: 1.6 }}>DRAG TO TILT</Text>
        </View>
      </HolographicCard>`,
  },
  "fluid-cursor": {
    full: true,
    imports: `import { FluidCursor } from "./glint/fluid-cursor";`,
    body: `<FluidCursor style={{ flex: 1, backgroundColor: "#05050a" }}>
      <Center title={"Paint with\\nlight"} sub="Drag anywhere" />
    </FluidCursor>`,
  },
  "chromatic-image": {
    imports: `import { ChromaticImage } from "./glint/chromatic-image";`,
    body: `<ChromaticImage source="https://picsum.photos/seed/glint-lens-3/640/800" width={300} height={380} />
      <Label>Press and drag on the image</Label>`,
  },
  "pixel-transition": {
    imports: `import { PixelTransition } from "./glint/pixel-transition";`,
    helpers: `const SLIDES = [0, 1, 2, 3, 4].map((i) => "https://picsum.photos/seed/glint-melt-" + i + "/640/800");`,
    body: `<PixelTransition images={SLIDES} width={300} height={380} interval={5000} />
      <Label>Tap, swipe or pick a dot</Label>`,
  },
  "liquid-glass": {
    imports: `import { LiquidGlass } from "./glint/liquid-glass";`,
    body: `<LiquidGlass source="https://picsum.photos/seed/glint-lens-3/640/800" width={300} height={380} />
      <Label>Press and drag the glass</Label>`,
  },
  "morph-slider": {
    imports: `import { MorphSlider } from "./glint/morph-slider";`,
    helpers: `const SLIDES = [0, 1, 2, 3, 4].map((i) => "https://picsum.photos/seed/glint-melt-" + i + "/640/800");`,
    body: `<MorphSlider images={SLIDES} width={300} height={380} interval={4500} />`,
  },
  "morph-blob": {
    imports: `import { MorphBlob } from "./glint/morph-blob";`,
    body: `<MorphBlob size={280}>
        <Text style={{ color: "#09090b", fontSize: 22, fontWeight: "800" }}>glint</Text>
      </MorphBlob>`,
  },

  "shuffle-text": {
    imports: `import { ShuffleText } from "./glint/shuffle-text";`,
    body: `<ShuffleText text="Make it move." style={s.big} />
      <Label>Tap to replay</Label>`,
  },
  "shiny-text": {
    imports: `import { ShinyText } from "./glint/shiny-text";`,
    body: `<ShinyText text="Premium feel." fontSize={54} color="#52525b" />`,
  },
  "gradient-text": {
    imports: `import { GradientText } from "./glint/gradient-text";`,
    body: `<GradientText text="Flowing colour" fontSize={52} />`,
  },
  "split-text": {
    imports: `import { SplitText } from "./glint/split-text";`,
    body: `<SplitText text="Small details make the whole thing feel alive." style={{ ...s.big, fontSize: 36, lineHeight: 42 }} />
      <Label>Tap to replay</Label>`,
  },
  "rotating-text": {
    imports: `import { RotatingText } from "./glint/rotating-text";`,
    body: `<View style={{ alignItems: "flex-start", gap: 2 }}>
        <Text style={{ ...s.big, fontSize: 38 }}>Built for</Text>
        <RotatingText words={["Expo.", "speed.", "delight.", "shaders."]} style={{ ...s.big, fontSize: 38, color: "#a78bfa" }} />
      </View>`,
  },
  "type-text": {
    imports: `import { TypeText } from "./glint/type-text";`,
    body: `<TypeText
        text={["Animated components for Expo.", "Copy, paste, ship.", "Skia + Reanimated."]}
        loop
        style={{ ...s.big, fontSize: 30, lineHeight: 38 }}
      />`,
  },
  "glitch-text": {
    imports: `import { GlitchText } from "./glint/glitch-text";`,
    body: `<GlitchText text="SIGNAL LOST" style={{ ...s.big, fontSize: 50, fontWeight: "900" }} />
      <Label>Touch it · tap for a burst</Label>`,
  },
  "count-up": {
    imports: `import { CountUp } from "./glint/count-up";`,
    setup: `const [run, setRun] = useState(0);`,
    body: `<View key={run} style={{ gap: 20 }}>
        <CountUp to={12480} suffix="+" style={s.big} />
        <CountUp to={99.9} decimals={1} suffix="%" delay={180} style={s.big} />
      </View>
      <Pill label="↻  Replay" onPress={() => setRun((r) => r + 1)} />`,
  },
  "wave-text": {
    imports: `import { WaveText } from "./glint/wave-text";`,
    body: `<WaveText text="Make waves" amplitude={12} style={{ ...s.big, fontSize: 52 }} />`,
  },
  "number-ticker": {
    imports: `import { NumberTicker } from "./glint/number-ticker";`,
    setup: `const [v, setV] = useState(1284);`,
    body: `<NumberTicker value={v} prefix="$" style={{ ...s.big, fontSize: 64 }} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Pill label="− 137" onPress={() => setV((x) => Math.max(0, x - 137))} />
        <Pill label="+ 842" onPress={() => setV((x) => x + 842)} />
        <Pill label="Random" onPress={() => setV(Math.floor(Math.random() * 99999))} />
      </View>`,
  },
  sparkles: {
    imports: `import { Sparkles } from "./glint/sparkles";`,
    body: `<Sparkles count={16} size={10} bleed={26}>
        <Text style={{ ...s.big, fontSize: 54 }}>Sparkle</Text>
      </Sparkles>`,
  },

  "magnetic-button": {
    imports: `import { MagneticButton } from "./glint/magnetic-button";`,
    body: `<MagneticButton>
        <View style={s.bigButton}><Text style={s.bigButtonText}>Hold and drag</Text></View>
      </MagneticButton>
      <Label>It leans toward your finger</Label>`,
  },
  "ripple-button": {
    imports: `import { RippleButton } from "./glint/ripple-button";`,
    body: `<RippleButton rippleColor="#09090b" intensity={0.22} style={{ borderRadius: 999, backgroundColor: "#fafafa", alignSelf: "stretch" }}>
        <View style={{ paddingVertical: 20, alignItems: "center" }}><Text style={s.bigButtonText}>Tap anywhere on me</Text></View>
      </RippleButton>
      <RippleButton style={{ borderRadius: 999, backgroundColor: "#18181b", alignSelf: "stretch" }}>
        <View style={{ paddingVertical: 20, alignItems: "center" }}><Text style={{ color: "#fafafa", fontSize: 17, fontWeight: "700" }}>Dark variant</Text></View>
      </RippleButton>`,
  },
  "hold-button": {
    imports: `import { HoldButton } from "./glint/hold-button";`,
    body: `<HoldButton />
      <Label>Hold for 1.2 seconds</Label>`,
  },
  "slide-confirm": {
    imports: `import { SlideConfirm } from "./glint/slide-confirm";`,
    body: `<SlideConfirm style={{ alignSelf: "stretch" }} />
      <Label>Drag the knob all the way</Label>`,
  },
  "confetti-burst": {
    full: true,
    imports: `import { ConfettiBurst } from "./glint/confetti-burst";`,
    setup: `const [n, setN] = useState(0);`,
    body: `<View style={{ flex: 1 }}>
      <View style={s.stage}>
        <Text style={{ ...s.big, textAlign: "center" }}>{"You did\\nit."}</Text>
        <Pill label="Celebrate  🎉" onPress={() => setN((x) => x + 1)} />
      </View>
      <ConfettiBurst trigger={n} origin={{ x: 0.5, y: 0.5 }} />
    </View>`,
  },

  "loading-dots": {
    imports: `import { LoadingDots } from "./glint/loading-dots";`,
    body: `<LoadingDots size={14} gap={12} />
      <LoadingDots count={5} size={8} gap={8} color="#71717a" duration={1.6} />
      <Label>Thinking…</Label>`,
  },
  "pulse-rings": {
    imports: `import { PulseRings } from "./glint/pulse-rings";`,
    body: `<PulseRings size={260} rings={4} />`,
  },
  "progress-ring": {
    imports: `import { ProgressRing } from "./glint/progress-ring";
import { NumberTicker } from "./glint/number-ticker";`,
    extraFiles: ["number-ticker"],
    setup: `const [v, setV] = useState(0.72);`,
    body: `<ProgressRing value={v} size={220} strokeWidth={16}>
        <NumberTicker value={Math.round(v * 100)} suffix="%" style={{ ...s.big, fontSize: 46 }} />
      </ProgressRing>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {[0.25, 0.6, 1].map((n) => (
          <Pill key={n} label={n * 100 + "%"} onPress={() => setV(n)} />
        ))}
      </View>`,
  },
  "shimmer-skeleton": {
    imports: `import { Shimmer } from "./glint/shimmer-skeleton";`,
    body: `<View style={[s.deckCard, { alignSelf: "stretch", gap: 18, backgroundColor: "#10101a" }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Shimmer width={52} height={52} borderRadius={26} />
          <View style={{ flex: 1, gap: 10 }}>
            <Shimmer width="55%" height={14} />
            <Shimmer width="35%" height={12} />
          </View>
        </View>
        <Shimmer height={150} borderRadius={18} />
        <View style={{ gap: 10 }}>
          <Shimmer height={12} />
          <Shimmer width="70%" height={12} />
        </View>
      </View>`,
  },
  "burning-paper": {
    imports: "import { BurningPaper } from './glint/burning-paper';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#18181b' }}>\n  <BurningPaper onBurn={() => console.log('burnt')} />\n</View>",
  },
  "frosted-card": {
    full: true,
    imports: "import { Text } from \"react-native\";\nimport { FrostedCard } from \"./glint/frosted-card\";",
    body: "<FrostedCard blur={20} radius={28}>\n  <Text style={{ color: \"#fff\", fontSize: 28, fontWeight: \"800\" }}>Drag me</Text>\n  <Text style={{ color: \"#fff\", opacity: 0.8, marginTop: 8 }}>Everything behind this card is blurred.</Text>\n</FrostedCard>",
  },
  "magnifier-lens": {
    full: true,
    imports: "import { Text, View } from \"react-native\";\nimport { MagnifierLens } from \"./glint/magnifier-lens\";",
    body: "<MagnifierLens zoom={2} size={140}>\n  <View style={{ flex: 1, backgroundColor: \"#0f172a\", padding: 24, paddingTop: 80 }}>\n    <Text style={{ color: \"#fff\", fontSize: 30, fontWeight: \"800\" }}>Fine print</Text>\n    <Text style={{ color: \"#a1a1aa\", fontSize: 10 }}>Tiny words get big under the lens.</Text>\n  </View>\n</MagnifierLens>",
  },
  "morph-tab-bar": {
    imports: "import { MorphTabBar } from \"./glint/morph-tab-bar\";",
    body: "<View style={{ flex: 1, justifyContent: \"flex-end\", padding: 24, backgroundColor: \"#09090b\" }}>\n  <MorphTabBar />\n</View>",
  },
  "paper-plane-send": {
    imports: "import { PaperPlaneSend } from './glint/paper-plane-send';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#18181b' }}>\n  <PaperPlaneSend onSend={() => console.log('sent')} />\n</View>",
  },
  "peel-reveal": {
    imports: "import { PeelReveal } from './glint/peel-reveal';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#18181b' }}>\n  <PeelReveal />\n</View>",
  },
  "rocker-switch": {
    imports: "import { RockerSwitch } from \"./glint/rocker-switch\";",
    body: "<RockerSwitch defaultValue onChange={(v) => console.log(v)} />",
  },
  "slot-counter": {
    imports: "import { SlotCounter } from \"./glint/slot-counter\";",
    body: "<SlotCounter value={1284} prefix=\"$\" />",
  },
  "star-rating": {
    imports: "import { StarRating } from \"./glint/star-rating\";",
    body: "<StarRating defaultValue={3} allowHalf onChange={(v) => console.log(v)} />",
  },
  "tear-ticket": {
    imports: "import { TearTicket } from './glint/tear-ticket';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#18181b' }}>\n  <TearTicket />\n</View>",
  },
  "toast-stack": {
    full: true,
    imports: "import { ToastStack } from \"./glint/toast-stack\";",
    body: "<View style={{ flex: 1, backgroundColor: \"#09090b\" }}>\n      <ToastStack\n        duration={0}\n        defaultToasts={[\n          { id: \"a\", title: \"Welcome back\", message: \"Touch and hold to fan out\", icon: \"👋\", color: \"#60a5fa\" },\n          { id: \"b\", title: \"Upload complete\", message: \"3 photos synced\", icon: \"✓\", color: \"#4ade80\" },\n          { id: \"c\", title: \"New message\", message: \"Swipe me sideways\", icon: \"✉\", color: \"#f472b6\" },\n        ]}\n      />\n    </View>",
  },
  "water-drops": {
    full: true,
    imports: "import { Text, View } from \"react-native\";\nimport { WaterDrops } from \"./glint/water-drops\";",
    body: "<WaterDrops maxDrops={8} rain={0.4}>\n  <View style={{ flex: 1, backgroundColor: \"#0b1b2e\", padding: 28, paddingTop: 90 }}>\n    <Text style={{ color: \"#fff\", fontSize: 38, fontWeight: \"800\" }}>Rainy day</Text>\n    <Text style={{ color: \"#93c5fd\", fontSize: 16 }}>Tap the glass to add a drop.</Text>\n  </View>\n</WaterDrops>",
  },
  "zipper-toggle": {
    imports: "import { ZipperToggle } from \"./glint/zipper-toggle\";",
    body: "<ZipperToggle height={180}><Text style={{ color: \"#fff\", fontSize: 18 }}>Surprise inside</Text></ZipperToggle>",
  },
  "balloon": {
    imports: "import { Balloon } from './glint/balloon';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <Balloon color=\"#ef4444\" maxSize={150} onPop={() => console.log('pop')} />\n</View>",
  },
  "bubble-wrap": {
    imports: "import { BubbleWrap } from './glint/bubble-wrap';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <BubbleWrap rows={7} cols={6} onPop={(n) => console.log(n)} />\n</View>",
  },
  "combination-dial": {
    imports: "import { CombinationDial } from './glint/combination-dial';",
    body: "<CombinationDial code={[12, 28, 7]} onUnlock={() => console.log('open')} />",
  },
  "hourglass": {
    imports: "import { Hourglass } from \"./glint/hourglass\";",
    body: "<View style={{ flex: 1, alignItems: \"center\", justifyContent: \"center\", backgroundColor: \"#14110d\" }}>\n  <Hourglass duration={10000} autoFlip onDone={() => console.log(\"time!\")} />\n</View>",
  },
  "ink-reveal": {
    imports: "import { InkReveal } from './glint/ink-reveal';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0b0b10' }}><InkReveal /></View>",
  },
  "page-curl": {
    imports: "import { PageCurl } from './glint/page-curl';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1c1917' }}><PageCurl /></View>",
  },
  "slingshot-send": {
    imports: "import { SlingshotSend } from './glint/slingshot-send';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <SlingshotSend label=\"Send it\" subtitle=\"Pull back, let go\" onSend={() => console.log('sent')} />\n</View>",
  },
  "snow-globe": {
    imports: "import { SnowGlobe } from \"./glint/snow-globe\";",
    body: "<View style={{ flex: 1, alignItems: \"center\", justifyContent: \"center\", backgroundColor: \"#0b1220\" }}>\n  <SnowGlobe flakes={160} />\n</View>",
  },
  "split-flap-board": {
    imports: "import { SplitFlapBoard } from './glint/split-flap-board';",
    body: "<SplitFlapBoard text={['LONDON  0945', 'TOKYO   1120']} />",
  },
  "vinyl-scrubber": {
    imports: "import { VinylScrubber } from \"./glint/vinyl-scrubber\";",
    body: "<View style={{ flex: 1, alignItems: \"center\", justifyContent: \"center\", backgroundColor: \"#0f0d0c\" }}>\n  <VinylScrubber title=\"Midnight Drive\" artist=\"The Glints\" onScrub={(p) => console.log(p)} />\n</View>",
  },
  "accordion-fold": {
    imports: "import { View } from \"react-native\";\nimport { AccordionFoldCard } from \"./glint/accordion-fold\";",
    body: "<AccordionFoldCard panels={5} width={320} height={200} onToggle={(open) => console.log(open)} />",
  },
  "etch-progress": {
    imports: "import { View } from \"react-native\";\nimport { EtchProgress } from \"./glint/etch-progress\";",
    body: "<EtchProgress progress={0.6} color=\"#d4262c\" onShake={() => console.log(\"shaken\")} />",
  },
  "jelly-button": {
    imports: "import { View } from \"react-native\";\nimport { JellyButton } from \"./glint/jelly-button\";",
    body: "<View style={{ flex: 1, backgroundColor: \"#09090b\", alignItems: \"center\", justifyContent: \"center\" }}>\n  <JellyButton label=\"Squish me\" color=\"#ff4d8d\" onPress={() => {}} />\n</View>",
  },
  "rubber-stamp": {
    imports: "import { View } from \"react-native\";\nimport { RubberStamp } from \"./glint/rubber-stamp\";",
    body: "<RubberStamp label=\"PAID\" color=\"#1d4ed8\" stamps={6} onStamp={(n) => console.log(\"stamped\", n)} />",
  },
  "scratch-off": {
    imports: "import { View } from \"react-native\";\nimport { ScratchOff } from \"./glint/scratch-off\";",
    body: "<ScratchOff width={280} height={170} brushSize={34} onReveal={() => console.log(\"revealed\")} />",
  },
  "wax-seal": {
    imports: "import { View } from \"react-native\";\nimport { WaxSeal } from \"./glint/wax-seal\";",
    body: "<View style={{ flex: 1, backgroundColor: \"#09090b\", alignItems: \"center\", justifyContent: \"center\" }}>\n  <WaxSeal label=\"RW\" color=\"#b3202a\" onSealed={() => {}} onOpen={() => {}} />\n</View>",
  },
  "condensation-window": {
    imports: "import { CondensationWindow } from './glint/condensation-window';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <CondensationWindow regrow={10} droplets={36} />\n</View>",
  },
  "domino-chain": {
    imports: "import { DominoChain } from './glint/domino-chain';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <DominoChain steps={5} color=\"#f97316\" labels={['Cart', 'Ship', 'Pay', 'Pack', 'Done']} onStepChange={(s) => console.log(s)} />\n</View>",
  },
  "match-strike": {
    imports: "import { MatchStrike } from './glint/match-strike';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <MatchStrike burnSeconds={9} onIgnite={() => console.log('lit')} onBurnOut={() => console.log('out')} />\n</View>",
  },
  "newtons-cradle": {
    imports: "import { NewtonsCradle } from './glint/newtons-cradle';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <NewtonsCradle count={5} size={36} />\n</View>",
  },
  "polaroid-develop": {
    imports: "import { PolaroidDevelop } from './glint/polaroid-develop';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <PolaroidDevelop caption=\"summer, 6:42pm\" developSeconds={8} onDeveloped={() => console.log('developed')} />\n</View>",
  },
  "test-tube-rack": {
    imports: "import { TestTubeRack } from './glint/test-tube-rack';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <TestTubeRack progress={0.6} tubes={4} />\n</View>",
  },
  "thermometer-fill": {
    imports: "import { ThermometerFill } from './glint/thermometer-fill';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <ThermometerFill value={0.7} onChange={(v) => console.log(v)} />\n</View>",
  },
  "venetian-blinds": {
    imports: "import { VenetianBlinds } from './glint/venetian-blinds';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <VenetianBlinds slats={14} color=\"#efe8da\" />\n</View>",
  },
  "paper-shredder": {
    imports: "import { PaperShredder } from './glint/paper-shredder';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <PaperShredder onShredded={(count) => {}} />\n</View>",
  },
  "pin-keypad": {
    imports: "import { PinKeypad } from './glint/pin-keypad';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <PinKeypad code=\"1234\" onUnlock={() => {}} />\n</View>",
  },
  "envelope-open": {
    imports: "import { EnvelopeOpen } from './glint/envelope-open';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <EnvelopeOpen title=\"Hello\" message=\"See you soon.\" onOpen={() => {}} />\n</View>",
  },
  "punch-card": {
    imports: "import { PunchCard } from './glint/punch-card';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <PunchCard slots={8} onPunch={() => {}} onComplete={() => {}} />\n</View>",
  },
  "piggy-bank": {
    imports: "import { PiggyBank } from './glint/piggy-bank';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <PiggyBank coinValue={1} goal={25} onDeposit={(total) => {}} />\n</View>",
  },
  "tear-off-calendar": {
    imports: "import { TearOffCalendar } from './glint/tear-off-calendar';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <TearOffCalendar onTear={(date) => {}} />\n</View>",
  },
  "measuring-tape": {
    imports: "import { MeasuringTape } from './glint/measuring-tape';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <MeasuringTape min={0} max={200} unit=\"cm\" onChange={(value) => {}} />\n</View>",
  },
  "radio-tuner": {
    imports: "import { RadioTuner } from './glint/radio-tuner';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <RadioTuner stations={[\"Jazz\", \"News\", \"Rock\"]} onChange={(index, station) => {}} />\n</View>",
  },
  "balance-scale": {
    imports: "import { BalanceScale } from './glint/balance-scale';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <BalanceScale onChange={(left, right) => {}} />\n</View>",
  },
  "ticket-dispenser": {
    imports: "import { TicketDispenser } from './glint/ticket-dispenser';",
    body: "<View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#09090b' }}>\n  <TicketDispenser start={42} onTake={(n) => {}} />\n</View>",
  },
};
