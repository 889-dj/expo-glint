import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AuroraBackground } from "../components/glint/aurora-background";
import { PlasmaBackground } from "../components/glint/plasma-background";
import { OrbsBackground } from "../components/glint/orbs-background";
import { StarfieldBackground } from "../components/glint/starfield-background";
import { ParticlesBackground } from "../components/glint/particles-background";
import { DotGrid } from "../components/glint/dot-grid";
import { GrainOverlay } from "../components/glint/grain-overlay";
import { FlowGallery, type FlowGalleryItem } from "../components/glint/flow-gallery";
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
import { Backdrop, Hero, Stage } from "./ui";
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

const big = { color: colors.text, fontWeight: "800" as const, letterSpacing: -1 };

function Label({ children }: { children: string }) {
  return <Text style={styles.label}>{children}</Text>;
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
    id: "goo-trail",
    name: "Goo Trail",
    category: "Touch",
    accent: "#a78bfa",
    blurb: "A gooey blob follows your finger and stretches like liquid.",
    props: ["color", "count", "size", "tightness"],
    render: () => (
      <View style={{ flex: 1 }}>
        <Backdrop a="#4c1d95" b="#0e7490" />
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
      <Stage a="#9d174d" b="#4338ca">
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
    blurb: "Calm for a few seconds, then it splits into red and cyan ghosts and snaps back.",
    props: ["text", "intensity", "interval", "colorA", "colorB"],
    render: () => (
      <Stage a="#7f1d1d" b="#0e7490">
        <GlitchText text="SIGNAL LOST" style={{ ...big, fontSize: 50, fontWeight: "900", letterSpacing: 2 }} />
        <Label>Wait for it…</Label>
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
];

const styles = StyleSheet.create({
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
