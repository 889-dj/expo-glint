import { useState } from "react";
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AuroraBackground } from "../components/glint/aurora-background";
import { PlasmaBackground } from "../components/glint/plasma-background";
import { OrbsBackground } from "../components/glint/orbs-background";
import { StarfieldBackground } from "../components/glint/starfield-background";
import { ParticlesBackground } from "../components/glint/particles-background";
import { DotGrid } from "../components/glint/dot-grid";
import { GrainOverlay } from "../components/glint/grain-overlay";
import { FlowGallery, type FlowGalleryItem } from "../components/glint/flow-gallery";
import { ElasticLettering } from "../components/glint/elastic-lettering";
import { InfiniteGallery } from "../components/glint/infinite-gallery";
import { ParallaxCarousel } from "../components/glint/parallax-carousel";
import { PassageGallery } from "../components/glint/passage-gallery";
import { GlassReveal } from "../components/glint/glass-reveal";
import { ElasticSticker } from "../components/glint/elastic-sticker";
import { ReceiptPrinter } from "../components/glint/receipt-printer";
import { CameraIsland } from "../components/glint/camera-island";
import { CrumpleDelete } from "../components/glint/crumple-delete";
import { PullCord } from "../components/glint/pull-cord";
import { LiquidAscii } from "../components/glint/liquid-ascii";
import { Metaballs } from "../components/glint/metaballs";
import { HolographicCard } from "../components/glint/holographic-card";
import { FluidCursor } from "../components/glint/fluid-cursor";
import { ChromaticImage } from "../components/glint/chromatic-image";
import { PixelTransition } from "../components/glint/pixel-transition";
import { LiquidGlass } from "../components/glint/liquid-glass";
import { MorphSlider } from "../components/glint/morph-slider";
import { GooTrail } from "../components/glint/goo-trail";
import { ShuffleText } from "../components/glint/shuffle-text";
import { ShinyText } from "../components/glint/shiny-text";
import { GradientText } from "../components/glint/gradient-text";
import { SplitText } from "../components/glint/split-text";
import { RotatingText } from "../components/glint/rotating-text";
import { TypeText } from "../components/glint/type-text";
import { GlitchText } from "../components/glint/glitch-text";
import { CountUp } from "../components/glint/count-up";
import { Marquee } from "../components/glint/marquee";
import { SpotlightCard } from "../components/glint/spotlight-card";
import { TiltCard } from "../components/glint/tilt-card";
import { BorderBeam } from "../components/glint/border-beam";
import { SwipeDeck } from "../components/glint/swipe-deck";
import { Dock, DockEmoji } from "../components/glint/dock";
import { ClickSpark } from "../components/glint/click-spark";
import { WaveText } from "../components/glint/wave-text";
import { NumberTicker } from "../components/glint/number-ticker";
import { ProgressRing } from "../components/glint/progress-ring";
import { ConfettiBurst } from "../components/glint/confetti-burst";
import { Shimmer } from "../components/glint/shimmer-skeleton";
import { RippleWater } from "../components/glint/ripple-water";
import { FlipCard } from "../components/glint/flip-card";
import { MagneticButton } from "../components/glint/magnetic-button";
import { PulseRings } from "../components/glint/pulse-rings";
import { Sparkles } from "../components/glint/sparkles";
import { Meteors } from "../components/glint/meteors";
import { MeshGradient } from "../components/glint/mesh-gradient";
import { RippleButton } from "../components/glint/ripple-button";
import { LoadingDots } from "../components/glint/loading-dots";
import { MorphBlob } from "../components/glint/morph-blob";
import { HoldButton } from "../components/glint/hold-button";
import { SlideConfirm } from "../components/glint/slide-confirm";
import { Fireflies } from "../components/glint/fireflies";
import { BurningPaper } from "../components/glint/burning-paper";
import { FrostedCard } from "../components/glint/frosted-card";
import { MagnifierLens } from "../components/glint/magnifier-lens";
import { MorphTabBar } from "../components/glint/morph-tab-bar";
import { PaperPlaneSend } from "../components/glint/paper-plane-send";
import { PeelReveal } from "../components/glint/peel-reveal";
import { RockerSwitch } from "../components/glint/rocker-switch";
import { SlotCounter } from "../components/glint/slot-counter";
import { StarRating } from "../components/glint/star-rating";
import { TearTicket } from "../components/glint/tear-ticket";
import { ToastStack } from "../components/glint/toast-stack";
import { WaterDrops } from "../components/glint/water-drops";
import { ZipperToggle } from "../components/glint/zipper-toggle";
import { Balloon } from "../components/glint/balloon";
import { BubbleWrap } from "../components/glint/bubble-wrap";
import { CombinationDial } from "../components/glint/combination-dial";
import { Hourglass } from "../components/glint/hourglass";
import { InkReveal } from "../components/glint/ink-reveal";
import { PageCurl } from "../components/glint/page-curl";
import { SlingshotSend } from "../components/glint/slingshot-send";
import { SnowGlobe } from "../components/glint/snow-globe";
import { SplitFlapBoard } from "../components/glint/split-flap-board";
import { VinylScrubber } from "../components/glint/vinyl-scrubber";
import { AccordionFoldCard } from "../components/glint/accordion-fold";
import { EtchProgress } from "../components/glint/etch-progress";
import { JellyButton } from "../components/glint/jelly-button";
import { RubberStamp } from "../components/glint/rubber-stamp";
import { ScratchOff } from "../components/glint/scratch-off";
import { WaxSeal } from "../components/glint/wax-seal";
import { VARIANTS as V_SLIDE } from "./variants/slide-confirm";
import { VARIANTS as V_HOLD } from "./variants/hold-button";
import { VARIANTS as V_MARQUEE } from "./variants/marquee";
import { VARIANTS as V_SHIMMER } from "./variants/shimmer-skeleton";
import { VARIANTS as V_DOTS } from "./variants/loading-dots";
import { VARIANTS as V_CONFETTI } from "./variants/confetti-burst";
import { VARIANTS as V_TOAST } from "./variants/toast-stack";
import { CondensationWindow } from "../components/glint/condensation-window";
import { DominoChain } from "../components/glint/domino-chain";
import { MatchStrike } from "../components/glint/match-strike";
import { NewtonsCradle } from "../components/glint/newtons-cradle";
import { PolaroidDevelop } from "../components/glint/polaroid-develop";
import { TestTubeRack } from "../components/glint/test-tube-rack";
import { ThermometerFill } from "../components/glint/thermometer-fill";
import { VenetianBlinds } from "../components/glint/venetian-blinds";
import { PaperShredder } from "../components/glint/paper-shredder";
import { PinKeypad } from "../components/glint/pin-keypad";
import { EnvelopeOpen } from "../components/glint/envelope-open";
import { PunchCard } from "../components/glint/punch-card";
import { PiggyBank } from "../components/glint/piggy-bank";
import { TearOffCalendar } from "../components/glint/tear-off-calendar";
import { MeasuringTape } from "../components/glint/measuring-tape";
import { RadioTuner } from "../components/glint/radio-tuner";
import { BalanceScale } from "../components/glint/balance-scale";
import { TicketDispenser } from "../components/glint/ticket-dispenser";
import { Backdrop, Hero, Stage, VariantPicker } from "./ui";
import { colors, type Category } from "./theme";

export type Demo = {
  id: string;
  name: string;
  category: Category;
  blurb: string;
  /** A few key props, shown on the demo screen. */
  props: string[];
  /** Accent used for the card glow. */
  accent: string;
  render: () => React.ReactElement;
};

const TITLES = [
  "Dune Light", "Glasshouse", "North Wing", "Quiet Atrium", "Salt Flats", "Concrete Bloom",
  "Harbour Line", "Ridge House", "Stairwell", "Pavilion", "Low Sun", "Courtyard",
];
const GALLERY: FlowGalleryItem[] = TITLES.map((title, i) => ({
  source: `https://picsum.photos/seed/glint-arch-${i}/640/400`,
  title,
}));

const SLIDES = [0, 1, 2, 3, 4].map((i) => `https://picsum.photos/seed/glint-melt-${i}/640/800`);

const WALL = Array.from({ length: 12 }, (_, i) => `https://picsum.photos/seed/glint-wall-${i}/480/600`);
const WIDE = Array.from({ length: 8 }, (_, i) => `https://picsum.photos/seed/glint-pass-${i}/600/420`);

const PICTURE = "https://picsum.photos/seed/glint-lens-3/640/800";

function HoloDemo() {
  return (
    <Stage>
      <HolographicCard width={300} height={190}>
        <View style={styles.holoBody}>
          <Text style={styles.holoBrand}>GLINT</Text>
          <View>
            <Text style={styles.holoNumber}>4821  0094  7733  2051</Text>
            <Text style={styles.holoName}>Drag to tilt</Text>
          </View>
        </View>
      </HolographicCard>
    </Stage>
  );
}

const big = { color: colors.text, fontWeight: "800" as const, letterSpacing: -1 };

function Label({ children }: { children: string }) {
  return <Text style={styles.label}>{children}</Text>;
}

function FlipDemo() {
  const face = (bg: string, eyebrow: string, title: string, sub: string) => (
    <View style={[styles.flipFace, { backgroundColor: bg }]}>
      <Text style={styles.flipEyebrow}>{eyebrow}</Text>
      <Text style={styles.flipTitle}>{title}</Text>
      <Text style={styles.flipSub}>{sub}</Text>
    </View>
  );
  return (
    <Stage>
      <FlipCard
        front={face("#18181b", "Front", "Tap to flip", "A 3D turn with real perspective.")}
        back={face("#27272a", "Back", "Other side", "Backface hidden, so it stays clean.")}
      />
    </Stage>
  );
}

function MagneticDemo() {
  const [n, setN] = useState(0);
  return (
    <Stage>
      <MagneticButton onPress={() => setN((v) => v + 1)}>
        <View style={styles.bigButton}>
          <Text style={styles.bigButtonText}>Hold and drag</Text>
        </View>
      </MagneticButton>
      <Label>{n === 0 ? "It leans toward your finger" : `Pressed ${n} time${n === 1 ? "" : "s"}`}</Label>
    </Stage>
  );
}

function CountUpDemo() {
  const [run, setRun] = useState(0);
  const stats = [
    { to: 24, suffix: "", label: "components" },
    { to: 12480, suffix: "+", label: "installs this week" },
    { to: 99.9, suffix: "%", label: "UI-thread animation", decimals: 1 },
  ];
  return (
    <Stage>
      <View style={{ gap: 26, alignSelf: "stretch" }}>
        {stats.map((s, i) => (
          <View key={`${run}-${i}`} style={styles.statRow}>
            <CountUp to={s.to} suffix={s.suffix} decimals={s.decimals ?? 0} delay={i * 180} style={styles.stat} />
            <Text style={styles.statLabel}>{s.label}</Text>
          </View>
        ))}
      </View>
      <Pressable onPress={() => setRun((r) => r + 1)} style={styles.pill}>
        <Text style={styles.pillText}>↻  Replay</Text>
      </Pressable>
    </Stage>
  );
}

function DeckDemo() {
  const cards = [
    ["#6366f1", "#312e81", "Focus", "Block out the noise."],
    ["#ec4899", "#831843", "Create", "Make something new."],
    ["#22d3ee", "#164e63", "Explore", "Go somewhere unplanned."],
    ["#f59e0b", "#713f12", "Build", "Ship the small thing."],
    ["#10b981", "#064e3b", "Rest", "Come back sharper."],
  ];
  return (
    <Stage>
      <SwipeDeck
        style={{ width: "100%", height: 400 }}
        cards={cards.map(([c, d, t, s]) => (
          <View key={t} style={[styles.deckCard, { backgroundColor: d, borderColor: c }]}>
            <View style={[styles.deckBadge, { backgroundColor: c }]} />
            <Text style={styles.deckTitle}>{t}</Text>
            <Text style={styles.deckSub}>{s}</Text>
          </View>
        ))}
      />
      <Label>Swipe the top card away</Label>
    </Stage>
  );
}

function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.pill}>
      <Text style={styles.pillText}>{label}</Text>
    </Pressable>
  );
}

function TickerDemo() {
  const [v, setV] = useState(1284);
  return (
    <Stage>
      <NumberTicker value={v} prefix="$" style={{ ...big, fontSize: 64 }} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Pill label="− 137" onPress={() => setV((x) => Math.max(0, x - 137))} />
        <Pill label="+ 842" onPress={() => setV((x) => x + 842)} />
        <Pill label="Random" onPress={() => setV(Math.floor(Math.random() * 99999))} />
      </View>
    </Stage>
  );
}

function RingDemo() {
  const [v, setV] = useState(0.72);
  return (
    <Stage>
      <ProgressRing value={v} size={220} strokeWidth={16}>
        <NumberTicker value={Math.round(v * 100)} suffix="%" style={{ ...big, fontSize: 46 }} />
      </ProgressRing>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {[0.25, 0.6, 1].map((n) => (
          <Pill key={n} label={`${n * 100}%`} onPress={() => setV(n)} />
        ))}
      </View>
    </Stage>
  );
}

function ConfettiDemo() {
  const [n, setN] = useState(0);
  return (
    <View style={{ flex: 1 }}>
      <Stage>
        <Text style={[big, { fontSize: 46, textAlign: "center", lineHeight: 50 }]}>{"You did\nit."}</Text>
        <Pill label="Celebrate  🎉" onPress={() => setN((x) => x + 1)} />
      </Stage>
      <ConfettiBurst trigger={n} origin={{ x: 0.5, y: 0.5 }} />
    </View>
  );
}

function SkeletonDemo() {
  const [loaded, setLoaded] = useState(false);
  return (
    <Stage>
      <View style={styles.skelCard}>
        {loaded ? (
          <>
            <View style={styles.skelRow}>
              <View style={styles.avatar}>
                <Text style={{ fontSize: 24 }}>🌿</Text>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.cardTitle}>Fern Studio</Text>
                <Text style={[styles.cardSub, { marginTop: 0 }]}>Posted 2 minutes ago</Text>
              </View>
            </View>
            <View style={[styles.skelImage, { backgroundColor: "#1f2a24", alignItems: "center", justifyContent: "center" }]}>
              <Text style={{ fontSize: 54 }}>🪴</Text>
            </View>
            <Text style={styles.cardSub}>Loaded. Tap the button to bring the skeleton back.</Text>
          </>
        ) : (
          <>
            <View style={styles.skelRow}>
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
          </>
        )}
      </View>
      <Pill label={loaded ? "Show skeleton" : "Load content"} onPress={() => setLoaded((v) => !v)} />
    </Stage>
  );
}

function CordScene() {
  const p = useSharedValue(0);
  const bg = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(p.value, [0, 1], ["#f4f2ec", "#0b0b10"]) }));
  const card = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(p.value, [0, 1], ["#ffffff", "#17171e"]),
    borderColor: interpolateColor(p.value, [0, 1], ["#e4e4e7", "#2a2a33"]),
  }));
  const ink = useAnimatedStyle(() => ({ color: interpolateColor(p.value, [0, 1], ["#18181b", "#fafafa"]) }));
  const sub = useAnimatedStyle(() => ({ color: interpolateColor(p.value, [0, 1], ["#71717a", "#a1a1aa"]) }));
  return (
    <Animated.View style={[{ flex: 1 }, bg]}>
      <View style={{ flex: 1, justifyContent: "center", padding: 28, gap: 16 }}>
        <Animated.Text style={[{ fontSize: 36, fontWeight: "800", letterSpacing: -1.2, lineHeight: 40 }, ink]}>
          {"Pull the\ncord."}
        </Animated.Text>
        <Animated.Text style={[{ fontSize: 14, lineHeight: 20, maxWidth: 230 }, sub]}>
          Stretch it past the click to switch between light and dark.
        </Animated.Text>
        <Animated.View style={[{ padding: 16, borderRadius: 18, borderWidth: 1, gap: 4, maxWidth: 260 }, card]}>
          <Animated.Text style={[{ fontSize: 15, fontWeight: "700" }, ink]}>Everything fades together</Animated.Text>
          <Animated.Text style={[{ fontSize: 12 }, sub]}>Colours follow the cord's progress value.</Animated.Text>
        </Animated.View>
      </View>
      <PullCord progress={p} style={{ position: "absolute", top: 0, right: 20 }} />
    </Animated.View>
  );
}

export const DEMOS: Demo[] = [
  // ---------------- Backgrounds ----------------
  {
    id: "aurora-background",
    name: "Aurora",
    category: "Backgrounds",
    accent: "#34d399",
    blurb: "Soft curtains of light that drift on their own. Drag up or down to push the sky around.",
    props: ["colors", "amplitude", "blend", "quality", "interactive"],
    render: () => (
      <AuroraBackground>
        <Hero eyebrow="Aurora" title={"Light that never\nsits still"} sub="A shader-drawn sky. Drag to move it, let go and it drifts on." />
      </AuroraBackground>
    ),
  },
  {
    id: "plasma-background",
    name: "Plasma",
    category: "Backgrounds",
    accent: "#ec4899",
    blurb: "Warped, flowing colour. Touch bends it around your finger; dragging scrubs the flow.",
    props: ["colors", "scale", "speed", "interactive", "quality"],
    render: () => (
      <PlasmaBackground>
        <Hero eyebrow="Plasma" title={"Liquid\ncolour"} sub="Press and move. The field bends around you." />
      </PlasmaBackground>
    ),
  },
  {
    id: "orbs-background",
    name: "Orbs",
    category: "Backgrounds",
    accent: "#6366f1",
    blurb: "Big blurred gradient blobs that float and overlap. Drawn small and scaled, so it stays cheap.",
    props: ["colors", "blur", "size", "quality", "interactive"],
    render: () => (
      <OrbsBackground>
        <Hero eyebrow="Orbs" title={"Quiet,\nglowing depth"} sub="Soft shapes drifting under a veil of grain." />
        <GrainOverlay amount={0.16} />
      </OrbsBackground>
    ),
  },
  {
    id: "starfield-background",
    name: "Starfield",
    category: "Backgrounds",
    accent: "#93c5fd",
    blurb: "Three layers of twinkling stars. Drag to fly through them, near layers move faster.",
    props: ["density", "speed", "tint", "interactive", "background"],
    render: () => (
      <StarfieldBackground>
        <Hero eyebrow="Starfield" title={"An endless,\nquiet sky"} sub="Drag up or down to travel. It coasts, then drifts again." buttons={false} />
      </StarfieldBackground>
    ),
  },
  {
    id: "particles-background",
    name: "Particles",
    category: "Backgrounds",
    accent: "#a78bfa",
    blurb: "Drifting specks that scatter away from your finger and settle back.",
    props: ["count", "color", "minSize / maxSize", "repel", "speed"],
    render: () => (
      <ParticlesBackground count={110}>
        <Hero eyebrow="Particles" title={"Scatter\nthe dust"} sub="Put a finger down and push them around." buttons={false} />
      </ParticlesBackground>
    ),
  },
  {
    id: "dot-grid",
    name: "Dot Grid",
    category: "Backgrounds",
    accent: "#8b5cf6",
    blurb: "A field of dots that swell, glow and shove aside around your touch. One shader draws them all.",
    props: ["spacing", "dotRadius", "color", "activeColor", "influence"],
    render: () => (
      <DotGrid>
        <Hero eyebrow="Dot grid" title={"Every dot\nis listening"} sub="Drag across the grid." buttons={false} />
      </DotGrid>
    ),
  },
  {
    id: "grain-overlay",
    name: "Grain",
    category: "Backgrounds",
    accent: "#fbbf24",
    blurb: "Animated film grain you lay over anything. It ignores touches and costs almost nothing.",
    props: ["amount", "grainSize", "fps"],
    render: () => (
      <AuroraBackground colors={["#f97316", "#ec4899", "#6366f1"]} interactive={false}>
        <Hero eyebrow="Grain" title={"Texture,\nlike film"} sub="A touch of noise makes flat gradients feel physical." buttons={false} />
        <GrainOverlay amount={0.34} grainSize={1.6} />
      </AuroraBackground>
    ),
  },

  // ---------------- Touch ----------------
  {
    id: "flow-gallery",
    name: "Flow Gallery",
    category: "Touch",
    accent: "#38bdf8",
    blurb: "A curved wall of images that drifts. Drag to scroll it, smudge it, or hold a card to lift it.",
    props: ["items", "tileWidth", "curvature", "speed", "smudge", "scrollable"],
    render: () => (
      <FlowGallery items={GALLERY} dark>
        <Hero eyebrow="Gallery" title={"Drift. Smudge.\nLift."} sub="Drag to scroll · hold a card to lift it" buttons={false} />
      </FlowGallery>
    ),
  },
  {
    id: "morph-slider",
    name: "Morph Slider",
    category: "Touch",
    accent: "#f472b6",
    blurb: "An image slider that melts from one picture into the next. Swipe, tap a dot, or let it autoplay.",
    props: ["images", "strength", "duration", "interval", "borderRadius"],
    render: () => (
      <Stage>
        <MorphSlider images={SLIDES} width={300} height={380} interval={4500} />
        <Label>Swipe or tap a dot</Label>
      </Stage>
    ),
  },
  {
    id: "elastic-lettering",
    name: "Elastic Lettering",
    category: "Text",
    accent: "#fb7185",
    blurb: "A headline made of rubber bands. Pull a letter and its neighbours stretch with it, then snap back. Tap to send a ripple.",
    props: ["text", "bounce", "reach", "squash", "tensionColor", "pluckStrength"],
    render: () => (
      <Stage>
        <ElasticLettering text="Pull me apart" fontSize={54} style={{ paddingHorizontal: 12 }} />
        <Label>Drag a letter · tap for a ripple</Label>
      </Stage>
    ),
  },
  {
    id: "infinite-gallery",
    name: "Infinite Gallery",
    category: "Media",
    accent: "#38bdf8",
    blurb: "Pictures scattered through depth that you drift through forever. Distant ones fade into fog. Drag to fly, tap one to look closer.",
    props: ["images", "density", "imageSize", "drift", "dragSpeed", "onImageClick"],
    render: () => (
      <Stage>
        <InfiniteGallery images={WALL} width={330} height={470} />
        <Label>Drag up and down to fly</Label>
      </Stage>
    ),
  },
  {
    id: "parallax-carousel",
    name: "Parallax Carousel",
    category: "Media",
    accent: "#f472b6",
    blurb: "A strip of tall photos that slide inside their frames as they move, so the whole strip has depth. Drag, coast, settle.",
    props: ["images", "imageWidth", "imageHeight", "parallax", "snap", "autoplaySpeed"],
    render: () => (
      <Stage>
        <ParallaxCarousel images={WALL} style={{ width: "100%" }} />
        <Label>Drag sideways · tap a side photo</Label>
      </Stage>
    ),
  },
  {
    id: "passage-gallery",
    name: "Passage Gallery",
    category: "Media",
    accent: "#a78bfa",
    blurb: "A tunnel of photos and color panels that you fly through. It leans toward your finger; hold to boost, tap a photo to pull it out.",
    props: ["images", "colors", "slots", "speed", "boost", "children"],
    render: () => (
      <Stage>
        <PassageGallery images={WIDE} width={330} height={470} />
        <Label>Hold to boost · tap a photo</Label>
      </Stage>
    ),
  },
  {
    id: "glass-reveal",
    name: "Glass Reveal",
    category: "Media",
    accent: "#93c5fd",
    blurb: "A picture behind ribbed, frosted glass with a clear window that follows your finger. Outside it the flutes bend and split the light.",
    props: ["source", "size", "shape", "pitch", "distortion", "aberration", "grain"],
    render: () => (
      <Stage>
        <GlassReveal source="https://picsum.photos/seed/glint-glass-9/640/800" width={300} height={380} />
        <Label>Drag to clear the glass</Label>
      </Stage>
    ),
  },
  {
    id: "elastic-sticker",
    name: "Elastic Sticker",
    category: "Cards",
    accent: "#fbbf24",
    blurb: "A die-cut sticker you can pick up. It lifts, tilts with your movement and wobbles to a stop. Press a corner to peel it.",
    props: ["src", "radius", "border", "backColor", "sheen", "tilt", "elasticity", "snapBack"],
    render: () => (
      <Stage>
        <ElasticSticker src="https://picsum.photos/seed/glint-sticker/400/400" width={210} height={210} />
        <Label>Drag it · press a corner</Label>
      </Stage>
    ),
  },
  {
    id: "receipt-printer",
    name: "Receipt Printer",
    category: "Cards",
    accent: "#a1a1aa",
    blurb: "A little thermal printer that feeds a receipt out line by line, holds it, tears it off and prints the next. Pull it up to tear it yourself.",
    props: ["title", "items", "currency", "taxRate", "speed", "hold", "tearable"],
    render: () => (
      <Stage>
        <ReceiptPrinter />
      </Stage>
    ),
  },
  {
    id: "camera-island",
    name: "Camera Island",
    category: "Touch",
    accent: "#f4f4f5",
    blurb: "A pill by the camera that you pull down into a live viewfinder. Take a picture and an instant-film photo slides out, dark and blurry. Shake the phone to develop it.",
    props: ["top", "openHeight", "facing", "shakeThreshold", "developMs", "onCapture"],
    render: () => (
      <View style={{ flex: 1, backgroundColor: "#0b0b0f" }}>
        <CameraIsland />
        <Hero eyebrow="Camera" title={"Pull the\nisland down"} sub="Shoot · then shake to develop" buttons={false} />
      </View>
    ),
  },
  {
    id: "crumple-delete",
    name: "Crumple Delete",
    category: "Touch",
    accent: "#a1a1aa",
    blurb: "Swipe a note sideways and it screws itself into a paper ball under your finger. Let go and it is lobbed into the bin, the lid pops, the bin gulps and the rows close the gap.",
    props: ["items", "onDelete", "width", "rowHeight", "ballSize", "threshold", "paperColor", "binColor"],
    render: () => (
      <Stage>
        <CrumpleDelete />
      </Stage>
    ),
  },
  {
    id: "pull-cord",
    name: "Pull Cord",
    category: "Touch",
    accent: "#fbbf24",
    blurb: "A pull-chain with a sun/moon knob. Stretch it down and it clicks between light and dark, then snaps back and swings. Drive your own colours from its progress value.",
    props: ["mode", "defaultMode", "onChange", "progress", "length", "threshold", "maxStretch"],
    render: () => <CordScene />,
  },
  {
    id: "liquid-ascii",
    name: "Liquid ASCII",
    category: "Backgrounds",
    accent: "#7dd3fc",
    blurb: "A tank of water that sloshes, drawn entirely in text characters. Press to drop a ripple, drag to stir.",
    props: ["color", "deepColor", "cellSize", "level", "speed", "quality"],
    render: () => (
      <LiquidAscii style={{ flex: 1 }}>
        <Hero eyebrow="ASCII" title={"Water,\nin text"} sub="Press to ripple · drag to stir" buttons={false} />
      </LiquidAscii>
    ),
  },
  {
    id: "metaballs",
    name: "Metaballs",
    category: "Backgrounds",
    accent: "#a78bfa",
    blurb: "Blobs that drift, pull toward each other and fuse like liquid. Press to add one of your own.",
    props: ["colors", "count", "speed", "threshold", "interactive", "quality"],
    render: () => (
      <Metaballs style={{ flex: 1 }}>
        <Hero eyebrow="Metaballs" title={"Soft things\nthat merge"} sub="Press and drag to add a blob" buttons={false} />
      </Metaballs>
    ),
  },
  {
    id: "holographic-card",
    name: "Holographic Card",
    category: "Cards",
    accent: "#f0abfc",
    blurb: "A card with a rainbow foil sheen and tiny glints that slide across it as it tilts.",
    props: ["width", "height", "intensity", "maxTilt", "idle"],
    render: () => <HoloDemo />,
  },
  {
    id: "fluid-cursor",
    name: "Fluid Cursor",
    category: "Touch",
    accent: "#22d3ee",
    blurb: "A ribbon of glowing, color-shifting smoke that follows your finger and swirls as it fades.",
    props: ["size", "tightness", "colorSpeed", "quality"],
    render: () => (
      <FluidCursor style={{ flex: 1, backgroundColor: "#05050a" }}>
        <Hero eyebrow="Fluid" title={"Paint with\nlight"} sub="Drag anywhere" buttons={false} />
      </FluidCursor>
    ),
  },
  {
    id: "chromatic-image",
    name: "Chromatic Image",
    category: "Touch",
    accent: "#f87171",
    blurb: "An image whose colors split apart and bulge around your finger. It drifts on its own until you touch it.",
    props: ["source", "split", "radius", "idle", "borderRadius"],
    render: () => (
      <Stage>
        <ChromaticImage source={PICTURE} width={300} height={380} />
        <Label>Press and drag on the image</Label>
      </Stage>
    ),
  },
  {
    id: "pixel-transition",
    name: "Pixel Transition",
    category: "Touch",
    accent: "#4ade80",
    blurb: "One picture breaks into blocks that flip over, in random order, into the next. Tap or swipe.",
    props: ["images", "block", "duration", "interval", "borderRadius"],
    render: () => (
      <Stage>
        <PixelTransition images={SLIDES} width={300} height={380} interval={5000} />
        <Label>Tap, swipe or pick a dot</Label>
      </Stage>
    ),
  },
  {
    id: "liquid-glass",
    name: "Liquid Glass",
    category: "Cards",
    accent: "#7dd3fc",
    blurb: "A pane of glass that bends light over a picture: magnified middle, split colors, a bright rim. Drag it.",
    props: ["source", "lensWidth", "lensHeight", "lensRadius", "strength", "idle"],
    render: () => (
      <Stage>
        <LiquidGlass source={PICTURE} width={300} height={380} />
        <Label>Press and drag the glass</Label>
      </Stage>
    ),
  },
  {
    id: "goo-trail",
    name: "Goo Trail",
    category: "Touch",
    accent: "#a78bfa",
    blurb: "A gooey blob follows your finger and stretches like liquid.",
    props: ["color", "count", "size", "tightness"],
    render: () => (
      <View style={{ flex: 1 }}>
        <Backdrop />
        <GooTrail color="#a78bfa" size={26}>
          <Hero eyebrow="Goo" title={"Touch is\nliquid"} sub="Drag a finger anywhere." buttons={false} />
        </GooTrail>
      </View>
    ),
  },
  {
    id: "dock",
    name: "Dock",
    category: "Touch",
    accent: "#f59e0b",
    blurb: "Icons swell under your finger like the macOS dock. Slide across to magnify neighbours.",
    props: ["items", "size", "maxScale", "spread", "gap"],
    render: () => (
      <Stage>
        <Dock
          items={[
            { key: "a", icon: <DockEmoji emoji="🚀" color="#312e81" /> },
            { key: "b", icon: <DockEmoji emoji="🎨" color="#831843" /> },
            { key: "c", icon: <DockEmoji emoji="⚡️" color="#713f12" /> },
            { key: "d", icon: <DockEmoji emoji="🔥" color="#7f1d1d" /> },
            { key: "e", icon: <DockEmoji emoji="🌊" color="#164e63" /> },
          ]}
        />
        <Label>Slide your finger across the dock</Label>
      </Stage>
    ),
  },
  {
    id: "click-spark",
    name: "Click Spark",
    category: "Touch",
    accent: "#fbbf24",
    blurb: "Wrap anything. Every tap throws a small burst of sparks from the touch point.",
    props: ["color", "count", "size", "radius", "duration"],
    render: () => (
      <ClickSpark>
        <Stage>
          <Text style={[big, { fontSize: 46, textAlign: "center", lineHeight: 50 }]}>{"Tap\nanywhere"}</Text>
          <Label>Sparks follow every touch</Label>
        </Stage>
      </ClickSpark>
    ),
  },
  {
    id: "marquee",
    name: "Marquee",
    category: "Touch",
    accent: "#34d399",
    blurb: "An endless, seamless ticker. Drag it sideways to scroll it yourself — it coasts, then carries on.",
    props: ["speed", "gap", "reverse", "interactive", "pauseOnTouch"],
    render: () => (
      <VariantPicker items={[{ label: "Original", node: (
      <Stage>
        <View style={{ alignSelf: "stretch", marginHorizontal: -24, gap: 16 }}>
          {[false, true].map((rev, row) => (
            <Marquee key={row} reverse={rev} speed={row ? 38 : 55}>
              {(row ? ["Springs", "Shaders", "Gestures", "Skia", "UI thread"] : ["Expo", "Reanimated", "Skia", "Haptics", "Router"]).map((t) => (
                <View key={t} style={styles.chip}>
                  <Text style={styles.chipText}>{t}</Text>
                </View>
              ))}
            </Marquee>
          ))}
        </View>
        <Label>Drag a row sideways</Label>
      </Stage>
    ) }, ...V_MARQUEE]} />
    ),
  },

  // ---------------- Cards ----------------
  {
    id: "spotlight-card",
    name: "Spotlight Card",
    category: "Cards",
    accent: "#8b5cf6",
    blurb: "A soft light follows your finger across the card and lights up the border nearby.",
    props: ["spotlightColor", "radius", "borderRadius", "backgroundColor"],
    render: () => (
      <Stage>
        {[
          ["⚡️", "Instant", "Runs on the UI thread, never blocks JS."],
          ["🎛", "Tunable", "Every colour, size and speed is a prop."],
        ].map(([e, t, s]) => (
          <SpotlightCard key={t} style={{ alignSelf: "stretch", padding: 22 }}>
            <Text style={{ fontSize: 26, marginBottom: 10 }}>{e}</Text>
            <Text style={styles.cardTitle}>{t}</Text>
            <Text style={styles.cardSub}>{s}</Text>
          </SpotlightCard>
        ))}
        <Label>Drag a finger across the cards</Label>
      </Stage>
    ),
  },
  {
    id: "tilt-card",
    name: "Tilt Card",
    category: "Cards",
    accent: "#f472b6",
    blurb: "The card tilts in 3D toward your finger, with a shadow that shifts, then springs back.",
    props: ["maxTilt", "perspective", "pressedScale", "borderRadius"],
    render: () => (
      <Stage>
        <TiltCard style={{ width: 270, height: 350, padding: 26, justifyContent: "space-between" }}>
          <Text style={{ fontSize: 64 }}>🪐</Text>
          <View>
            <Text style={[styles.cardTitle, { fontSize: 28 }]}>Saturn</Text>
            <Text style={styles.cardSub}>Press and move your finger across the card.</Text>
          </View>
        </TiltCard>
      </Stage>
    ),
  },
  {
    id: "border-beam",
    name: "Border Beam",
    category: "Cards",
    accent: "#38bdf8",
    blurb: "A comet of light circles the card's border, with a soft glow.",
    props: ["color", "colorTo", "duration", "length", "glow"],
    render: () => (
      <Stage>
        <BorderBeam style={{ alignSelf: "stretch", padding: 26 }}>
          <Text style={styles.cardKicker}>PRO</Text>
          <Text style={[styles.cardTitle, { fontSize: 34, marginTop: 6 }]}>$12 / mo</Text>
          <Text style={[styles.cardSub, { marginTop: 8 }]}>Everything in free, plus priority builds and team seats.</Text>
          <View style={[styles.primaryBtn, { marginTop: 22 }]}>
            <Text style={styles.primaryBtnText}>Upgrade</Text>
          </View>
        </BorderBeam>
      </Stage>
    ),
  },
  {
    id: "swipe-deck",
    name: "Swipe Deck",
    category: "Cards",
    accent: "#ec4899",
    blurb: "A stack of cards. Throw the top one away and the others rise to take its place.",
    props: ["cards", "visible", "threshold", "loop", "onSwipe"],
    render: () => <DeckDemo />,
  },

  // ---------------- Text ----------------
  {
    id: "shuffle-text",
    name: "Shuffle Text",
    category: "Text",
    accent: "#38bdf8",
    blurb: "Every letter spins like a slot-machine reel and lands in place, left to right. Tap to replay.",
    props: ["text", "duration", "stagger", "rolls", "charset"],
    render: () => (
      <Stage>
        <ShuffleText text="Make it move." style={{ ...big, fontSize: 46 }} />
        <Label>Tap to replay</Label>
      </Stage>
    ),
  },
  {
    id: "shiny-text",
    name: "Shiny Text",
    category: "Text",
    accent: "#e5e7eb",
    blurb: "A highlight sweeps across the letters, then rests before the next pass.",
    props: ["color", "shineColor", "duration", "delay", "angle", "spread"],
    render: () => (
      <Stage>
        <ShinyText text="Premium feel." fontSize={54} color="#52525b" />
        <Label>A calm, repeating shine</Label>
      </Stage>
    ),
  },
  {
    id: "gradient-text",
    name: "Gradient Text",
    category: "Text",
    accent: "#a78bfa",
    blurb: "A gradient flows through the letters and loops with no visible seam.",
    props: ["colors", "duration", "fontSize", "fontWeight"],
    render: () => (
      <Stage>
        <GradientText text="Flowing colour" fontSize={52} />
        <Label>Loops seamlessly</Label>
      </Stage>
    ),
  },
  {
    id: "split-text",
    name: "Split Text",
    category: "Text",
    accent: "#f472b6",
    blurb: "Letters rise and settle one after another. Wraps across lines. Tap to replay.",
    props: ["text", "by", "stagger", "duration", "distance", "align"],
    render: () => (
      <Stage>
        <SplitText text="Small details make the whole thing feel alive." style={{ ...big, fontSize: 36, lineHeight: 42 }} />
        <Label>Tap to replay</Label>
      </Stage>
    ),
  },
  {
    id: "rotating-text",
    name: "Rotating Text",
    category: "Text",
    accent: "#34d399",
    blurb: "Cycles through words with a slide-up transition. Sits inline with the rest of your text.",
    props: ["words", "interval", "duration", "style"],
    render: () => (
      <Stage>
        <View style={{ alignItems: "flex-start", gap: 2 }}>
          <Text style={[big, { fontSize: 38, lineHeight: 46 }]}>Built for</Text>
          <RotatingText words={["Expo.", "speed.", "delight.", "shaders."]} style={{ ...big, fontSize: 38, color: "#a78bfa" }} />
        </View>
      </Stage>
    ),
  },
  {
    id: "type-text",
    name: "Type Text",
    category: "Text",
    accent: "#38bdf8",
    blurb: "A typewriter with a blinking cursor. It can delete and move on to the next line.",
    props: ["text", "speed", "deleteSpeed", "pause", "loop"],
    render: () => (
      <Stage>
        <View style={{ alignSelf: "stretch" }}>
          <Text style={[styles.cardKicker, { marginBottom: 10 }]}>$ expo-glint</Text>
          <TypeText
            text={["Animated components for Expo.", "Copy, paste, ship.", "Skia + Reanimated."]}
            loop
            style={{ ...big, fontSize: 30, lineHeight: 38 }}
          />
        </View>
      </Stage>
    ),
  },
  {
    id: "glitch-text",
    name: "Glitch Text",
    category: "Text",
    accent: "#ff2d55",
    blurb: "Text that looks like a corrupted video feed: colour channels split, slices tear sideways and letters turn to junk. Touch it and it gets worse.",
    props: ["text", "intensity", "tear", "scramble", "interval", "interactive"],
    render: () => (
      <Stage>
        <GlitchText text="SIGNAL LOST" style={{ ...big, fontSize: 50, fontWeight: "900", letterSpacing: 2 }} />
        <Label>Touch it · tap for a burst</Label>
      </Stage>
    ),
  },
  {
    id: "count-up",
    name: "Count Up",
    category: "Text",
    accent: "#fbbf24",
    blurb: "Numbers count smoothly on the UI thread, so the screen never re-renders while they run.",
    props: ["to", "from", "duration", "decimals", "prefix / suffix"],
    render: () => <CountUpDemo />,
  },
  {
    id: "ripple-water",
    name: "Ripple Water",
    category: "Backgrounds",
    accent: "#60a5fa",
    blurb: "A calm surface. Touch it and rings spread, overlap and fade. It drops its own ripples when idle.",
    props: ["colors", "idle", "quality"],
    render: () => (
      <RippleWater>
        <Hero eyebrow="Ripple water" title={"Touch the\nsurface"} sub="Tap or drag. Rings spread and fade." buttons={false} />
      </RippleWater>
    ),
  },
  {
    id: "wave-text",
    name: "Wave Text",
    category: "Text",
    accent: "#38bdf8",
    blurb: "Letters ride a continuous sine wave, each one a beat behind the last.",
    props: ["text", "amplitude", "speed", "spread"],
    render: () => (
      <Stage>
        <WaveText text="Make waves" amplitude={12} style={{ ...big, fontSize: 52 }} />
        <Label>One shared phase drives every letter</Label>
      </Stage>
    ),
  },
  {
    id: "number-ticker",
    name: "Number Ticker",
    category: "Text",
    accent: "#fbbf24",
    blurb: "An odometer. Change the value and each digit rolls to its new place.",
    props: ["value", "decimals", "separator", "prefix / suffix", "duration"],
    render: () => <TickerDemo />,
  },
  {
    id: "progress-ring",
    name: "Progress Ring",
    category: "Loaders",
    accent: "#34d399",
    blurb: "A circular progress arc with a gradient. It glides to each new value; children sit in the middle.",
    props: ["value", "size", "strokeWidth", "colors", "trackColor"],
    render: () => <RingDemo />,
  },
  {
    id: "shimmer-skeleton",
    name: "Shimmer",
    category: "Loaders",
    accent: "#a78bfa",
    blurb: "Loading placeholders with a soft highlight sweeping across. Compose a few to sketch a screen.",
    props: ["width", "height", "borderRadius", "baseColor", "highlightColor"],
    render: () => (
      <VariantPicker items={[{ label: "Original", node: <SkeletonDemo /> }, ...V_SHIMMER]} />
    ),
  },
  {
    id: "confetti-burst",
    name: "Confetti Burst",
    category: "Touch",
    accent: "#f472b6",
    blurb: "Raise a number to fire a burst. Pieces fly up, tumble and fall, then fade.",
    props: ["trigger", "count", "colors", "origin", "spread", "gravity"],
    render: () => (
      <VariantPicker items={[{ label: "Original", node: <ConfettiDemo /> }, ...V_CONFETTI]} />
    ),
  },
  {
    id: "mesh-gradient",
    name: "Mesh Gradient",
    category: "Backgrounds",
    accent: "#94a3b8",
    blurb: "Four colors drift and melt into each other. Quiet enough to sit behind text.",
    props: ["colors", "speed", "quality"],
    render: () => (
      <MeshGradient style={{ flex: 1 }}>
        <Hero eyebrow="Mesh gradient" title={"Soft, slow,\nalive"} sub="Four colors, one shader." buttons={false} />
      </MeshGradient>
    ),
  },
  {
    id: "meteors",
    name: "Meteors",
    category: "Backgrounds",
    accent: "#e4e4e7",
    blurb: "Thin streaks fall at an angle, each with a fading tail. Tails are batched, so it stays cheap.",
    props: ["count", "color", "angle", "length", "speed"],
    render: () => (
      <Meteors style={{ flex: 1, backgroundColor: "#09090b" }}>
        <Hero eyebrow="Meteors" title={"Look up"} sub="Streaks with fading tails." buttons={false} />
      </Meteors>
    ),
  },
  {
    id: "sparkles",
    name: "Sparkles",
    category: "Text",
    accent: "#fde68a",
    blurb: "Four-point stars twinkle in and out around whatever you wrap, each on its own rhythm.",
    props: ["count", "color", "size", "bleed", "speed"],
    render: () => (
      <Stage>
        <Sparkles count={16} size={10} bleed={26}>
          <Text style={{ ...big, fontSize: 54 }}>Sparkle</Text>
        </Sparkles>
      </Stage>
    ),
  },
  {
    id: "pulse-rings",
    name: "Pulse Rings",
    category: "Loaders",
    accent: "#a1a1aa",
    blurb: "Rings expand from a point and fade, like a radar ping or a live indicator.",
    props: ["size", "rings", "color", "duration", "thickness", "core"],
    render: () => (
      <Stage>
        <PulseRings size={260} rings={4} />
        <Label>One shared clock drives every ring</Label>
      </Stage>
    ),
  },
  {
    id: "flip-card",
    name: "Flip Card",
    category: "Cards",
    accent: "#d4d4d8",
    blurb: "Tap to turn a card over in 3D. Uncontrolled, or controlled with a flipped prop.",
    props: ["front", "back", "width", "height", "flipped", "axis", "duration"],
    render: () => <FlipDemo />,
  },
  {
    id: "magnetic-button",
    name: "Magnetic Button",
    category: "Buttons",
    accent: "#d4d4d8",
    blurb: "The button leans toward your finger while held and eases back on release.",
    props: ["strength", "maxShift", "pressScale", "onPress"],
    render: () => <MagneticDemo />,
  },
  {
    id: "fireflies",
    name: "Fireflies",
    category: "Backgrounds",
    accent: "#fde68a",
    blurb: "Soft glowing dots drift and twinkle in the dark. Six draw calls however many there are.",
    props: ["count", "color", "size", "speed"],
    render: () => (
      <Fireflies style={{ flex: 1, backgroundColor: "#09090b" }}>
        <Hero eyebrow="Fireflies" title={"After\ndark"} sub="Drifting, twinkling, cheap." buttons={false} />
      </Fireflies>
    ),
  },
  {
    id: "morph-blob",
    name: "Morph Blob",
    category: "Cards",
    accent: "#e4e4e7",
    blurb: "A gradient blob that slowly changes shape. The outline is rebuilt every frame on the UI thread.",
    props: ["size", "colors", "wobble", "speed"],
    render: () => (
      <Stage>
        <MorphBlob size={280}>
          <Text style={{ color: "#09090b", fontSize: 22, fontWeight: "800", letterSpacing: -0.5 }}>glint</Text>
        </MorphBlob>
        <Label>Fourteen points, smoothed into a curve</Label>
      </Stage>
    ),
  },
  {
    id: "loading-dots",
    name: "Loading Dots",
    category: "Loaders",
    accent: "#d4d4d8",
    blurb: "Dots swell and fade in a travelling wave. One shared phase drives them all.",
    props: ["count", "size", "gap", "color", "duration"],
    render: () => (
      <VariantPicker items={[{ label: "Original", node: (
      <Stage>
        <LoadingDots size={14} gap={12} />
        <LoadingDots count={5} size={8} gap={8} color="#71717a" duration={1.6} />
        <Label>Thinking…</Label>
      </Stage>
    ) }, ...V_DOTS]} />
    ),
  },
  {
    id: "ripple-button",
    name: "Ripple Button",
    category: "Buttons",
    accent: "#fafafa",
    blurb: "An ink ripple spreads from exactly where you touch, then fades.",
    props: ["rippleColor", "intensity", "duration", "onPress"],
    render: () => (
      <Stage>
        <RippleButton rippleColor="#09090b" intensity={0.22} style={styles.rippleLight}>
          <View style={styles.rippleInner}>
            <Text style={styles.bigButtonText}>Tap anywhere on me</Text>
          </View>
        </RippleButton>
        <RippleButton style={styles.rippleDark}>
          <View style={styles.rippleInner}>
            <Text style={styles.rippleDarkText}>Dark variant</Text>
          </View>
        </RippleButton>
      </Stage>
    ),
  },
  {
    id: "hold-button",
    name: "Hold Button",
    category: "Buttons",
    accent: "#d4d4d8",
    blurb: "Press and hold to confirm. A fill sweeps across; let go early and it drains back.",
    props: ["label", "doneLabel", "holdMs", "onConfirm", "fillColor"],
    render: () => (
      <VariantPicker items={[{ label: "Original", node: (
      <Stage>
        <HoldButton />
        <Label>Hold for 1.2 seconds</Label>
      </Stage>
    ) }, ...V_HOLD]} />
    ),
  },
  {
    id: "slide-confirm",
    name: "Slide to Confirm",
    category: "Buttons",
    accent: "#d4d4d8",
    blurb: "Drag the knob across to confirm. Stop short and it eases back; the label fades as you slide.",
    props: ["label", "doneLabel", "onConfirm", "knobSize"],
    render: () => (
      <VariantPicker items={[{ label: "Original", node: (
      <Stage>
        <SlideConfirm style={{ alignSelf: "stretch" }} />
        <Label>Drag the knob all the way</Label>
      </Stage>
    ) }, ...V_SLIDE]} />
    ),
  },
  {
    id: "burning-paper",
    name: "Burning Paper",
    category: "Touch",
    accent: "#ff7a18",
    blurb: "Tap the note and it ignites at the edge nearest your finger. A glowing ragged ember line eats across it, scorching ahead and leaving charred flakes, with sparks and ash drifting up. Tap the ash to restore.",
    props: ["children","width","height","paperColor","emberColor","duration","restorable","onBurn"],
    render: () => (
      <Stage><BurningPaper /></Stage>
    ),
  },
  {
    id: "frosted-card",
    name: "Frosted Card",
    category: "Cards",
    accent: "#a5b4fc",
    blurb: "A pane of frosted glass over a drifting colourful backdrop. Drag it around: whatever is behind blurs and tints, and a bright specular edge catches the light. Let go with speed and it glides.",
    props: ["blur","tint","radius","width","height","backdrop","glide","children"],
    render: () => (
      <FrostedCard>
        <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700", letterSpacing: 1.5, opacity: 0.8 }}>FROSTED</Text>
        <Text style={{ color: "#fff", fontSize: 30, fontWeight: "800", marginTop: 6 }}>Drag me</Text>
        <Text style={{ color: "#fff", fontSize: 14, opacity: 0.8, marginTop: 8 }}>Everything behind this card is blurred and tinted.</Text>
      </FrostedCard>
    ),
  },
  {
    id: "magnifier-lens",
    name: "Magnifier Lens",
    category: "Touch",
    accent: "#fcd34d",
    blurb: "A round glass lens that magnifies whatever is under it. Drag it over the content; it trails your finger with weight, lifts while held, and keeps a glass rim, shadow and highlight.",
    props: ["zoom","size","rimColor","idle","children"],
    render: () => (
      <MagnifierLens zoom={2.2}>
        <View style={{ flex: 1, backgroundColor: "#0f172a", padding: 24, paddingTop: 80, gap: 14 }}>
              <Text style={{ color: "#fafafa", fontSize: 30, fontWeight: "800" }}>Fine print</Text>
              <Text style={{ color: "#a1a1aa", fontSize: 13, lineHeight: 19 }}>Tiny words get big under the lens. Drag it around, or let it drift.</Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                {["#f472b6", "#fbbf24", "#34d399", "#60a5fa"].map((c) => (
                  <View key={c} style={{ flex: 1, height: 70, borderRadius: 14, backgroundColor: c }} />
                ))}
              </View>
              <Text style={{ color: "#e4e4e7", fontSize: 9, lineHeight: 13 }}>{"Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. ".repeat(3)}</Text>
            </View>
      </MagnifierLens>
    ),
  },
  {
    id: "morph-tab-bar",
    name: "Morph Tab Bar",
    category: "Touch",
    accent: "#a78bfa",
    blurb: "A liquid-notch bottom bar with a perfectly round notch hugging a glossy bubble. Tap a tab and the bubble hops across with a gooey trail, or grab it and slide it along the bar: it snaps to the nearest tab.",
    props: ["tabs","value","defaultValue","onChange","colors","height"],
    render: () => (
      <Stage>
        <MorphTabBar style={{ alignSelf: "stretch" }} />
        <Label>Tap a tab or drag the bubble</Label>
      </Stage>
    ),
  },
  {
    id: "paper-plane-send",
    name: "Paper Plane Send",
    category: "Touch",
    accent: "#0ea5e9",
    blurb: "Swipe the message card up (the fold follows your finger) or tap Send: it folds into a paper plane, dips, and flies off. A fresh card fades back in afterwards.",
    props: ["children","to","message","width","height","paperColor","accent","onSend"],
    render: () => (
      <Stage><PaperPlaneSend /></Stage>
    ),
  },
  {
    id: "peel-reveal",
    name: "Peel Reveal",
    category: "Cards",
    accent: "#f97316",
    blurb: "Drag the corner of a card and it peels back like a sticker, with a curled flap, back side and soft shadow, revealing what is underneath. Peel far enough and it lifts away; tap to restore.",
    props: ["children","back","width","height","peelColor","threshold","restPeel","onPeel"],
    render: () => (
      <Stage><PeelReveal /></Stage>
    ),
  },
  {
    id: "rocker-switch",
    name: "Rocker Switch",
    category: "Buttons",
    accent: "#22c55e",
    blurb: "A real wall rocker switch on a faceplate with screws. Press and the half under your finger dips, then it clicks over on its pivot while the I mark and the LED light up.",
    props: ["value","defaultValue","onChange","onColor","offColor","housingColor","size","disabled","showLabels"],
    render: () => (
      <Stage><RockerSwitch /></Stage>
    ),
  },
  {
    id: "slot-counter",
    name: "Slot Counter",
    category: "Text",
    accent: "#f43f5e",
    blurb: "Digits spin like mechanical slot reels and lock in one after another with a tiny settle squash. Change the value and every reel spins again.",
    props: ["value","prefix","suffix","duration","stagger","fontSize","color","fontWeight"],
    render: () => (
      <Stage><SlotCounter value={1284} prefix="$" /></Stage>
    ),
  },
  {
    id: "star-rating",
    name: "Star Rating",
    category: "Touch",
    accent: "#fbbf24",
    blurb: "Tap a star and it pops and bursts into sparks. Drag across the row to fill stars continuously, then it settles on a whole or half star.",
    props: ["value","defaultValue","onChange","count","size","color","emptyColor","allowHalf","gap","readOnly"],
    render: () => (
      <Stage><StarRating defaultValue={3} allowHalf /></Stage>
    ),
  },
  {
    id: "tear-ticket",
    name: "Tear Ticket",
    category: "Cards",
    accent: "#f59e0b",
    blurb: "Drag down along the perforation and the ticket tears open with a ragged edge; the stub rips free and tumbles away. Let go early and the tear closes. It resets itself, or tap to restore.",
    props: ["children","stub","width","height","stubWidth","color","threshold","onTear"],
    render: () => (
      <Stage><TearTicket /></Stage>
    ),
  },
  {
    id: "toast-stack",
    name: "Toast Stack",
    category: "Cards",
    accent: "#60a5fa",
    blurb: "Notifications pile up like cards with depth. Touch and hold to fan them out, swipe sideways to dismiss, or let them auto-dismiss.",
    props: ["toasts","defaultToasts","onDismiss","position","duration","maxVisible","toastHeight","ref"],
    render: () => (
      <VariantPicker items={[{ label: "Original", node: (
      <View style={{ flex: 1, paddingTop: 56 }}><Stage>
        <ToastStack
          duration={0}
          defaultToasts={[
            { id: "a", title: "Welcome back", message: "Touch and hold to fan out", icon: "👋", color: "#60a5fa" },
            { id: "b", title: "Upload complete", message: "3 photos synced", icon: "✓", color: "#4ade80" },
            { id: "c", title: "New message", message: "Swipe me sideways", icon: "✉", color: "#f472b6" },
          ]}
        />
      </Stage></View>
    ) }, ...V_TOAST]} />
    ),
  },
  {
    id: "water-drops",
    name: "Water Drops",
    category: "Backgrounds",
    accent: "#7dd3fc",
    blurb: "Rain on a window. Droplets sit on the glass, then slide, merge and leave beaded trails; each one shows an upside-down magnified copy of what is behind it. Tap to add a drop.",
    props: ["maxDrops","magnify","invert","maxRadius","rain","initial","tint","children"],
    render: () => (
      <WaterDrops>
        <View style={{ flex: 1, backgroundColor: "#0b1b2e", padding: 28, paddingTop: 90, gap: 14 }}>
          <Text style={{ color: "#fafafa", fontSize: 38, fontWeight: "800" }}>Rainy day</Text>
          <Text style={{ color: "#93c5fd", fontSize: 16 }}>Tap the glass to add a drop.</Text>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
            {["#f472b6", "#fbbf24", "#34d399", "#60a5fa"].map((c) => (
              <View key={c} style={{ flex: 1, height: 90, borderRadius: 16, backgroundColor: c }} />
            ))}
          </View>
          <Text style={{ color: "#e4e4e7", fontSize: 18, lineHeight: 26, marginTop: 10 }}>Watch the letters flip upside down inside every drop.</Text>
        </View>
      </WaterDrops>
    ),
  },
  {
    id: "zipper-toggle",
    name: "Zipper Toggle",
    category: "Touch",
    accent: "#f59e0b",
    blurb: "Drag the zipper pull to unzip a section: teeth stay locked ahead of the slider and part behind it while the fabric peels open. Stop anywhere and it stays; flick it to run to the end.",
    props: ["open","defaultOpen","onChange","children","height","color","teethColor","pullColor","contentColor"],
    render: () => (
      <Stage><ZipperToggle /></Stage>
    ),
  },
  {
    id: "balloon",
    name: "Balloon",
    category: "Touch",
    accent: "#ef4444",
    blurb: "Hold to inflate a glossy balloon; the skin thins and creaks as it nears its limit. Let go and it floats on its string (tap to deflate or re-inflate). Hold too long and it pops into shreds and confetti.",
    props: ["color","maxSize","minSize","onPop","onInflate","resetDelay","confetti"],
    render: () => (
      <Stage><Balloon /></Stage>
    ),
  },
  {
    id: "bubble-wrap",
    name: "Bubble Wrap",
    category: "Touch",
    accent: "#8fd3ff",
    blurb: "A sheet of glossy bubble wrap. Press a bubble and it squashes, then pops with a shockwave; popped bubbles stay flat and crinkled. Drag a finger across the sheet to pop them continuously.",
    props: ["rows","cols","size","color","gap","onPop","resetKey"],
    render: () => (
      <Stage><BubbleWrap /></Stage>
    ),
  },
  {
    id: "combination-dial",
    name: "Combination Dial",
    category: "Touch",
    accent: "#ff5a36",
    blurb: "A steel safe door with a real combination dial. Spin it with your finger, let it coast and click over each number, then dial right, left, right to the code. The bolt slides back and the door swings open; a wrong number shakes it shut.",
    props: ["code","size","color","maxNumber","onUnlock","onStep","showHint","relockMs"],
    render: () => (
      <Stage><CombinationDial /></Stage>
    ),
  },
  {
    id: "hourglass",
    name: "Hourglass",
    category: "Loaders",
    accent: "#f2c46d",
    blurb: "Sand runs through the neck of a glass hourglass in a thin stream, a funnel sinking above and a cone growing below. Tap it, or drag and flick it over, and it turns with the sand sloshing behind; it can flip itself when the time is up.",
    props: ["duration","running","autoFlip","onDone","color","progress","frameColor","size"],
    render: () => (
      <Stage a="#5a4326" b="#2a2f45"><Hourglass autoFlip duration={10000} /></Stage>
    ),
  },
  {
    id: "ink-reveal",
    name: "Ink Reveal",
    category: "Touch",
    accent: "#7c3aed",
    blurb: "Tap anywhere and an ink drop lands under your finger and bleeds outward in an irregular blob with finger-like tendrils and a dark wet rim, revealing the next theme. Tap again and the old theme bleeds back in.",
    props: ["from","to","duration","color","onReveal","width","height","borderRadius"],
    render: () => (
      <Stage><InkReveal /></Stage>
    ),
  },
  {
    id: "page-curl",
    name: "Page Curl",
    category: "Cards",
    accent: "#d97706",
    blurb: "Drag or swipe a page leftwards and it curls over like real paper, with a shaded roll, the paper's back side and a shadow on the page below. Let go past halfway to finish the turn, or it unrolls back.",
    props: ["pages","width","height","curlRadius","peek","backColor","initialPage","onPage"],
    render: () => (
      <Stage><PageCurl /></Stage>
    ),
  },
  {
    id: "slingshot-send",
    name: "Slingshot Send",
    category: "Cards",
    accent: "#f59e0b",
    blurb: "A card sits in a wooden slingshot. Pull it back and the rubber bands stretch and thin while a dotted arc previews the shot; let go and it is flung away with a twang, then a fresh card drops in.",
    props: ["label","subtitle","accent","power","width","onSend","children"],
    render: () => (
      <Stage><SlingshotSend /></Stage>
    ),
  },
  {
    id: "snow-globe",
    name: "Snow Globe",
    category: "Touch",
    accent: "#7fb0d8",
    blurb: "A glass globe with a tiny cabin and pines inside. Drag or flick it and the flakes swirl with your finger, shake the phone and the whole drift lifts off, then it all settles into a lazy fall and piles back up at the bottom.",
    props: ["flakes","size","sceneColor","snowColor","glassColor","shake","onShake"],
    render: () => (
      <Stage a="#2c4a72" b="#1d3350"><SnowGlobe /></Stage>
    ),
  },
  {
    id: "split-flap-board",
    name: "Split Flap Board",
    category: "Text",
    accent: "#ffd24a",
    blurb: "An airport departures board where every character is a hinged split-flap. Tap it and each cell clacks through the alphabet in order, left to right and row by row, until it lands on its letter.",
    props: ["text","cycle","rows","cols","cellWidth","cellHeight","color","flapColor","charset","stagger","flipMs","onSettled"],
    render: () => (
      <Stage><SplitFlapBoard /></Stage>
    ),
  },
  {
    id: "vinyl-scrubber",
    name: "Vinyl Scrubber",
    category: "Media",
    accent: "#e8452c",
    blurb: "A turntable with a grooved record and a tonearm that creeps toward the label as the track plays. Turn the record with your finger to scrub, forward or back, and the needle slides across the grooves; tap the label to play or pause with a real spin-up and spin-down.",
    props: ["progress","playing","title","artist","onScrub","color","size","duration"],
    render: () => (
      <Stage a="#4a2a24" b="#26253a"><VinylScrubber /></Stage>
    ),
  },
  {
    id: "accordion-fold",
    name: "Accordion Fold Card",
    category: "Cards",
    accent: "#ee6a3c",
    blurb: "A card folded like a paper concertina. Drag sideways or tap and it unfolds in 3D: panels hinge on alternating edges, shade light and dark as they turn, cast soft shadows on each other, and the picture runs continuous across every fold. Release and it springs open or shut.",
    props: ["children","panels","width","height","color","defaultOpen","onToggle"],
    render: () => (
      <View style={{ flex: 1, backgroundColor: "#09090b", alignItems: "center", justifyContent: "center" }}>
        <AccordionFoldCard />
      </View>
    ),
  },
  {
    id: "etch-progress",
    name: "Etch Progress",
    category: "Loaders",
    accent: "#d4262c",
    blurb: "An Etch A Sketch as a progress bar: one right-angled line zigzags across the grey screen with the stylus at its tip while the knobs turn. Shake it (quick drag or the button) and the line crumbles to dust.",
    props: ["progress","autoPlay","color","onShake","width","duration"],
    render: () => (
      <View style={{ flex: 1, backgroundColor: "#09090b", alignItems: "center", justifyContent: "center" }}>
        <EtchProgress />
      </View>
    ),
  },
  {
    id: "jelly-button",
    name: "Jelly Button",
    category: "Touch",
    accent: "#ff4d8d",
    blurb: "A button made of jelly. The press point dents the skin while the body squashes wider and flatter with its volume preserved. Let go and the outline wobbles on springs, overshoots into a stretch and settles, with the label and gloss deforming along.",
    props: ["onPress","label","color","size","labelColor","style"],
    render: () => (
      <View style={{ flex: 1, backgroundColor: "#09090b", alignItems: "center", justifyContent: "center" }}>
        <JellyButton label="Squish me" />
      </View>
    ),
  },
  {
    id: "rubber-stamp",
    name: "Rubber Stamp",
    category: "Touch",
    accent: "#c2261f",
    blurb: "Pick up a wooden rubber stamp, drag it over the page and let go: it thumps down and lifts away leaving a wet, patchy, slightly rotated imprint that dries darker. Each stamp uses ink; press the pad to re-ink.",
    props: ["label","color","onStamp","stamps","width","height"],
    render: () => (
      <View style={{ flex: 1, backgroundColor: "#09090b", alignItems: "center", justifyContent: "center" }}>
        <RubberStamp label="APPROVED" />
      </View>
    ),
  },
  {
    id: "scratch-off",
    name: "Scratch Off",
    category: "Cards",
    accent: "#cbd5e1",
    blurb: "A glittering silver foil card: scratch it with a coin cursor, foil flakes jump off and fall, and past about 55% the rest sweeps away to reveal the prize.",
    props: ["children","width","height","onReveal","brushSize","threshold"],
    render: () => (
      <View style={{ flex: 1, backgroundColor: "#09090b", alignItems: "center", justifyContent: "center" }}>
        <ScratchOff width={280} height={170} />
      </View>
    ),
  },
  {
    id: "wax-seal",
    name: "Wax Seal",
    category: "Cards",
    accent: "#b3202a",
    blurb: "Hold to melt sealing wax onto an envelope: a glowing stick drips into a gooey puddle. Release to stamp a raised, embossed seal with a ridged rim and wax squeezed out at the edge. Tap or drag across it to crack it open: the halves fall away and the flap lifts.",
    props: ["color","label","onSealed","onOpen","autoReset","size","style"],
    render: () => (
      <View style={{ flex: 1, backgroundColor: "#09090b", alignItems: "center", justifyContent: "center" }}>
        <WaxSeal label="RW" />
      </View>
    ),
  },
  {
    id: "condensation-window",
    name: "Condensation Window",
    category: "Cards",
    accent: "#7dd3fc",
    blurb: "A fogged glass pane over a rainy city. Wipe it clear with a finger; droplets bead, swell and run down leaving trails, fresh drips gather at your strokes, and the fog slowly creeps back.",
    props: ["children","fogColor","regrow","droplets","width","height"],
    render: () => (
      <Stage><CondensationWindow /></Stage>
    ),
  },
  {
    id: "domino-chain",
    name: "Domino Chain",
    category: "Loaders",
    accent: "#f97316",
    blurb: "A stepper made of real dominoes. Advance a step and the chain topples about its bottom edges with clicks and sparks, pips lighting up; go back and they stand up one by one, rocking as they land.",
    props: ["steps","step","onStepChange","labels","color","size"],
    render: () => (
      <Stage><DominoChain /></Stage>
    ),
  },
  {
    id: "match-strike",
    name: "Match Strike",
    category: "Touch",
    accent: "#f97316",
    blurb: "Drag a matchstick across the rough striker: a fast, long stroke flares and lights it, a weak one only throws sparks. The flame flickers with smoke and embers while the stick chars, shortens and curls, then burns out and a fresh match comes up.",
    props: ["onIgnite","onBurnOut","burnSeconds","autoReset","children","size"],
    render: () => (
      <Stage><MatchStrike /></Stage>
    ),
  },
  {
    id: "newtons-cradle",
    name: "Newton's Cradle",
    category: "Loaders",
    accent: "#94a3b8",
    blurb: "Chrome steel balls in a brushed-metal frame with real momentum-transfer collisions. Drag an end ball away and let go, or leave it alone: it restarts itself, so it works as a loader.",
    props: ["count","size","color","active","autoplay"],
    render: () => (
      <Stage><NewtonsCradle /></Stage>
    ),
  },
  {
    id: "polaroid-develop",
    name: "Polaroid Develop",
    category: "Media",
    accent: "#e8b04a",
    blurb: "Tap the instant camera: flash, a whirring motor, and a Polaroid slides out milky and green-white, then slowly develops to full colour. Pull it out, flick it away, shake or double-tap to develop faster.",
    props: ["caption","children","source","developSeconds","onDeveloped","size"],
    render: () => (
      <Stage><PolaroidDevelop /></Stage>
    ),
  },
  {
    id: "test-tube-rack",
    name: "Test Tube Rack",
    category: "Loaders",
    accent: "#34d399",
    blurb: "A wooden rack of glass test tubes for multi-step progress. Liquid rises tube by tube, bubbles drift up, and the surface levels and sloshes as you tilt the phone or drag sideways. Full tubes glow and light their label.",
    props: ["progress","colors","tubes","tilt","labels","woodColor","size"],
    render: () => (
      <Stage><TestTubeRack /></Stage>
    ),
  },
  {
    id: "thermometer-fill",
    name: "Thermometer Fill",
    category: "Loaders",
    accent: "#ef4444",
    blurb: "A glass thermometer as a progress meter: the red column rises with a springy meniscus and a small overshoot, the bulb glows hotter, heat shimmer drifts off the top, and the glass frosts over at the cold end. Drag to set it.",
    props: ["value","color","onChange","interactive","size"],
    render: () => (
      <Stage><ThermometerFill /></Stage>
    ),
  },
  {
    id: "venetian-blinds",
    name: "Venetian Blinds",
    category: "Cards",
    accent: "#f59e0b",
    blurb: "Horizontal slats tilt in pseudo-3D to reveal the view behind: lit when flat, dark when edge-on, each lagging the one above with a little swing on release. Drag to pull the cord; light streaks through the gaps.",
    props: ["open","children","slats","color","width","height","demo"],
    render: () => (
      <Stage><VenetianBlinds /></Stage>
    ),
  },
  {
    id: "paper-shredder",
    name: "Paper Shredder",
    category: "Touch",
    accent: "#ef4444",
    blurb: "Drag or tap a card into the slot: the cutter rollers turn and it drops out below in curling strips. A fresh card slides into place afterwards.",
    props: ["onShredded","onFeed","title","cardColor","accentColor","bodyColor","feedDuration","haptics","style"],
    render: () => (
      <Stage><PaperShredder /></Stage>
    ),
  },
  {
    id: "pin-keypad",
    name: "PIN Keypad",
    category: "Buttons",
    accent: "#d4a23c",
    blurb: "Keys sink as you press them and the dots fill. The right code springs the padlock open; a wrong one shakes it.",
    props: ["code","onUnlock","onFail","relockDelay","lockColor","keyColor","labelColor","plateColor","successColor","errorColor","haptics","style"],
    render: () => (
      <Stage><PinKeypad /></Stage>
    ),
  },
  {
    id: "envelope-open",
    name: "Envelope Open",
    category: "Cards",
    accent: "#d9b98c",
    blurb: "A sealed paper envelope: tap it and the flap lifts in perspective while the letter slides out. Tap again to put it away.",
    props: ["children","title","message","open","defaultOpen","onOpen","onClose","width","color","liningColor","letterColor","sealColor","haptics","style"],
    render: () => (
      <Stage><EnvelopeOpen /></Stage>
    ),
  },
  {
    id: "punch-card",
    name: "Punch Card",
    category: "Cards",
    accent: "#d9480f",
    blurb: "A paper loyalty card: each tap drives a steel punch through the next slot and the chad drops away. A full card throws confetti and gets a reward stamp.",
    props: ["slots","punched","defaultPunched","onPunch","onComplete","onReset","title","subtitle","reward","width","color","inkColor","accentColor","haptics","style"],
    render: () => (
      <Stage><PunchCard /></Stage>
    ),
  },
  {
    id: "piggy-bank",
    name: "Piggy Bank",
    category: "Touch",
    accent: "#f472b6",
    blurb: "A glass piggy bank: tap to flip a coin into the slot and watch it land on the pile inside. The pig wobbles and the running total climbs toward your goal.",
    props: ["onDeposit","coinValue","goal","currency","color","coinColor","haptics","style"],
    render: () => (
      <Stage><PiggyBank /></Stage>
    ),
  },
  {
    id: "tear-off-calendar",
    name: "Tear-off Calendar",
    category: "Cards",
    accent: "#d9382f",
    blurb: "A day-a-page desk pad. Drag the top page down to rip it off along the perforation; it flutters away and reveals the next date.",
    props: ["startDate","onTear","width","color","paperColor","inkColor","threshold","haptics","style"],
    render: () => (
      <Stage><TearOffCalendar /></Stage>
    ),
  },
  {
    id: "measuring-tape",
    name: "Measuring Tape",
    category: "Touch",
    accent: "#f2b308",
    blurb: "Drag the hook to pull the tape out of its case and set a value, ticking past each step. Press the button on the case and it snaps back with a clack.",
    props: ["min","max","step","unit","value","defaultValue","onChange","color","tapeColor","accentColor","haptics","style"],
    render: () => (
      <Stage><MeasuringTape /></Stage>
    ),
  },
  {
    id: "radio-tuner",
    name: "Radio Tuner",
    category: "Buttons",
    accent: "#ffcf7a",
    blurb: "Turn the knurled knob and a red needle slides along a lit station scale, then pulls into the nearest station. The dial lamp brightens as you come on frequency.",
    props: ["stations","value","defaultValue","onChange","color","glowColor","needleColor","haptics","style"],
    render: () => (
      <Stage><RadioTuner /></Stage>
    ),
  },
  {
    id: "balance-scale",
    name: "Balance Scale",
    category: "Touch",
    accent: "#c99a45",
    blurb: "A brass two-pan balance. Drag weights onto either pan and the beam tips with a slow damped swing while the pans hang level.",
    props: ["onChange","brassColor","woodColor","balancedColor","haptics","style"],
    render: () => (
      <Stage><BalanceScale /></Stage>
    ),
  },
  {
    id: "ticket-dispenser",
    name: "Ticket Dispenser",
    category: "Touch",
    accent: "#d3222a",
    blurb: "A red take-a-number dispenser. Pull the paper tab until it tears off with your number and the next one peeks out.",
    props: ["start","onTake","color","paperColor","inkColor","haptics","style"],
    render: () => (
      <Stage><TicketDispenser /></Stage>
    ),
  },
];

const styles = StyleSheet.create({
  holoBody: { flex: 1, padding: 22, justifyContent: "space-between" },
  holoBrand: { color: "#fafafa", fontSize: 20, fontWeight: "800", letterSpacing: 4 },
  holoNumber: { color: "rgba(250,250,250,0.9)", fontSize: 17, letterSpacing: 2, fontVariant: ["tabular-nums"] },
  holoName: { color: "rgba(250,250,250,0.55)", fontSize: 12, letterSpacing: 1.6, textTransform: "uppercase", marginTop: 6 },
  rippleLight: { borderRadius: 999, backgroundColor: "#fafafa", alignSelf: "stretch" },
  rippleDark: { borderRadius: 999, backgroundColor: "#18181b", alignSelf: "stretch", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.22)" },
  rippleInner: { paddingVertical: 20, alignItems: "center" },
  rippleDarkText: { color: "#fafafa", fontSize: 17, fontWeight: "700" },
  flipFace: { flex: 1, borderRadius: 24, padding: 24, justifyContent: "flex-end", gap: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.14)" },
  flipEyebrow: { color: colors.faint, fontSize: 12, letterSpacing: 1.4, textTransform: "uppercase" },
  flipTitle: { color: colors.text, fontSize: 30, fontWeight: "800", letterSpacing: -0.8 },
  flipSub: { color: colors.muted, fontSize: 15 },
  bigButton: { paddingHorizontal: 34, paddingVertical: 20, borderRadius: 999, backgroundColor: "#fafafa" },
  bigButtonText: { color: "#09090b", fontSize: 17, fontWeight: "700" },
  skelCard: {
    alignSelf: "stretch",
    gap: 18,
    padding: 18,
    borderRadius: 22,
    backgroundColor: "#10101a",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.1)",
  },
  skelRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  skelImage: { height: 150, borderRadius: 18 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: "#1f2a24", alignItems: "center", justifyContent: "center" },
  label: { color: colors.faint, fontSize: 13, letterSpacing: 0.3 },
  stat: { color: colors.text, fontSize: 48, fontWeight: "800", letterSpacing: -1 },
  statRow: { gap: 2 },
  statLabel: { color: colors.muted, fontSize: 14 },
  pill: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.22)",
  },
  pillText: { color: colors.text, fontWeight: "600" },
  chip: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.16)",
  },
  chipText: { color: colors.text, fontSize: 16, fontWeight: "600" },
  cardTitle: { color: colors.text, fontSize: 22, fontWeight: "700", letterSpacing: -0.4 },
  cardSub: { color: colors.muted, fontSize: 15, lineHeight: 21, marginTop: 4 },
  cardKicker: { color: "#a78bfa", fontSize: 12, fontWeight: "700", letterSpacing: 1.6 },
  primaryBtn: { alignSelf: "flex-start", paddingHorizontal: 18, paddingVertical: 11, borderRadius: 999, backgroundColor: "white" },
  primaryBtnText: { color: "#0a0a12", fontWeight: "700" },
  deckCard: { flex: 1, borderRadius: 30, borderWidth: 1.5, padding: 28, justifyContent: "flex-end", gap: 6 },
  deckBadge: { width: 44, height: 44, borderRadius: 14, marginBottom: "auto" },
  deckTitle: { color: "white", fontSize: 38, fontWeight: "800", letterSpacing: -1 },
  deckSub: { color: "rgba(255,255,255,0.75)", fontSize: 16 },
});
