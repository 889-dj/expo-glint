import { useState } from "react";
import { StatusBar } from "expo-status-bar";
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from "react-native";
import { AuroraBackground } from "./components/glint/aurora-background";
import { PlasmaBackground } from "./components/glint/plasma-background";
import { StarfieldBackground } from "./components/glint/starfield-background";
import { FlowGallery, type FlowGalleryItem } from "./components/glint/flow-gallery";
import { ShuffleText } from "./components/glint/shuffle-text";
import { ShinyText } from "./components/glint/shiny-text";
import { GradientText } from "./components/glint/gradient-text";
import { SplitText } from "./components/glint/split-text";
import { CountUp } from "./components/glint/count-up";
import { Marquee } from "./components/glint/marquee";
import { SpotlightCard } from "./components/glint/spotlight-card";
import { TiltCard } from "./components/glint/tilt-card";
import { OrbsBackground } from "./components/glint/orbs-background";
import { GooTrail } from "./components/glint/goo-trail";
import { BorderBeam } from "./components/glint/border-beam";
import { GlitchText } from "./components/glint/glitch-text";
import { ClickSpark } from "./components/glint/click-spark";
import { Dock, DockEmoji } from "./components/glint/dock";

const ITEMS: FlowGalleryItem[] = Array.from({ length: 12 }, (_, i) => ({
  source: `https://picsum.photos/seed/glint${i}/640/400`,
  title: `Frame ${i + 1}`,
}));

const SCREENS = ["Flow Gallery", "Aurora", "Plasma", "Orbs", "Stars", "Goo", "Text", "Motion", "Cards", "Extras"] as const;
type Screen = (typeof SCREENS)[number];

function Hero({ title, sub }: { title: string; sub: string }) {
  return (
    <View style={styles.center} pointerEvents="none">
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.sub}>{sub}</Text>
    </View>
  );
}

function Body({ screen }: { screen: Screen }) {
  switch (screen) {
    case "Aurora":
      return (
        <AuroraBackground>
          <Hero title="Aurora" sub="Skia shader background" />
        </AuroraBackground>
      );
    case "Plasma":
      return (
        <PlasmaBackground>
          <Hero title="Plasma" sub="Touch to bend it" />
        </PlasmaBackground>
      );
    case "Orbs":
      return (
        <OrbsBackground>
          <Hero title="Orbs" sub="Soft drifting gradient blobs" />
        </OrbsBackground>
      );
    case "Goo":
      return (
        <GooTrail>
          <View style={[styles.root, styles.center]} pointerEvents="none">
            <Text style={styles.title}>Goo trail</Text>
            <Text style={styles.sub}>Drag a finger anywhere</Text>
          </View>
        </GooTrail>
      );
    case "Extras":
      return (
        <ClickSpark>
          <View style={[styles.root, styles.center, { padding: 24, gap: 28 }]}>
            <GlitchText text="GLITCH" style={styles.glitch} />
            <BorderBeam style={{ width: "100%", padding: 28 }}>
              <Text style={styles.title2}>Border beam</Text>
              <Text style={styles.sub}>Tap anywhere for sparks.</Text>
            </BorderBeam>
            <Dock
              items={[
                { key: "a", icon: <DockEmoji emoji="🚀" color="#312e81" /> },
                { key: "b", icon: <DockEmoji emoji="🎨" color="#831843" /> },
                { key: "c", icon: <DockEmoji emoji="⚡️" color="#713f12" /> },
                { key: "d", icon: <DockEmoji emoji="🔥" color="#7f1d1d" /> },
                { key: "e", icon: <DockEmoji emoji="🌊" color="#164e63" /> },
              ]}
            />
          </View>
        </ClickSpark>
      );
    case "Stars":
      return (
        <StarfieldBackground>
          <Hero title="Starfield" sub="Parallax twinkling stars" />
        </StarfieldBackground>
      );
    case "Text":
      return (
        <View style={[styles.root, styles.center, { gap: 28 }]}>
          <ShuffleText text="Shuffle text — tap me" style={styles.shuffle} />
          <ShinyText text="Shiny text" fontSize={44} />
          <GradientText text="Gradient text" fontSize={44} />
        </View>
      );
    case "Motion":
      return (
        <View style={[styles.root, { justifyContent: "center", padding: 24, gap: 36 }]}>
          <SplitText text="Words and letters rise into place, one after another." style={styles.split} />
          <View style={{ gap: 4 }}>
            <CountUp to={1284930} suffix="+" style={styles.count} />
            <Text style={styles.sub}>components copied</Text>
          </View>
          <Marquee speed={60}>
            {["Skia", "Reanimated", "Expo", "Shaders", "Springs"].map((t) => (
              <View key={t} style={styles.chip}>
                <Text style={styles.chipText}>{t}</Text>
              </View>
            ))}
          </Marquee>
        </View>
      );
    case "Cards":
      return (
        <View style={[styles.root, styles.center, { padding: 24, gap: 20 }]}>
          <SpotlightCard style={{ width: "100%", padding: 28 }}>
            <Text style={styles.title2}>Spotlight card</Text>
            <Text style={styles.sub}>Drag a finger across the card.</Text>
          </SpotlightCard>
          <TiltCard style={{ width: "100%", padding: 28 }}>
            <Text style={styles.title2}>Tilt card</Text>
            <Text style={styles.sub}>Press and move to tilt it in 3D.</Text>
          </TiltCard>
        </View>
      );
    default:
      return (
        <FlowGallery items={ITEMS} dark>
          <Hero title="Flow Gallery" sub="Drag to smudge · hold a card to lift" />
        </FlowGallery>
      );
  }
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("Flow Gallery");
  return (
    <View style={styles.root}>
      <Body screen={screen} />
      <SafeAreaView style={styles.tabs} pointerEvents="box-none">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
          {SCREENS.map((s) => (
            <Pressable key={s} onPress={() => setScreen(s)} style={[styles.tab, s === screen && styles.tabOn]}>
              <Text style={styles.tabText}>{s}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </SafeAreaView>
      <StatusBar style="light" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#050510" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  title: { color: "white", fontSize: 40, fontWeight: "700" },
  title2: { color: "white", fontSize: 24, fontWeight: "700", marginBottom: 6 },
  sub: { color: "rgba(255,255,255,0.75)", fontSize: 16 },
  glitch: { color: "white", fontSize: 56, fontWeight: "900", letterSpacing: 4 },
  shuffle: { color: "white", fontSize: 24, fontWeight: "700" },
  split: { color: "white", fontSize: 30, fontWeight: "700" },
  count: { color: "white", fontSize: 48, fontWeight: "800" },
  chip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.12)" },
  chipText: { color: "white", fontSize: 16, fontWeight: "600" },
  tabs: { position: "absolute", bottom: 0, left: 0, right: 0 },
  tabRow: { paddingHorizontal: 12, paddingBottom: 12, gap: 8 },
  tab: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.55)" },
  tabOn: { backgroundColor: "rgba(255,255,255,0.22)" },
  tabText: { color: "white", fontWeight: "600" },
});
