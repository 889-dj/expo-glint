import { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, { FadeInDown, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { Canvas, Fill, RadialGradient, vec } from "@shopify/react-native-skia";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GradientText } from "../components/glint/gradient-text";
import { DEMOS, type Demo } from "./demos";
import { alpha, categories, CATEGORY_LIST, colors, type Category } from "./theme";
import { Backdrop } from "./ui";

const GAP = 12;
const PAD = 18;
const CARD_H = 168;

function DemoCard({ demo, width, index, onPress }: { demo: Demo; width: number; index: number; onPress: () => void }) {
  const press = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));
  const cat = categories[demo.category];

  return (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 10) * 30).duration(380)} style={{ width }}>
      <Pressable
        onPress={onPress}
        onPressIn={() => (press.value = withTiming(0.98, { duration: 100 }))}
        onPressOut={() => (press.value = withTiming(1, { duration: 160 }))}
      >
        <Animated.View style={[styles.card, { width, height: CARD_H }, style]}>
          {/* Browsers allow only ~16 WebGL contexts, and every card would be one, so skip the glow on web. */}
          {Platform.OS === "web" ? null : (
            <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
              <Fill>
                <RadialGradient c={vec(0, 0)} r={width * 1.05} colors={[alpha("#ffffff", 0.07), alpha("#ffffff", 0)]} />
              </Fill>
            </Canvas>
          )}
          <View style={styles.cardTop}>
            <View style={[styles.dot, { backgroundColor: cat.color }]} />
            <Text style={styles.cardCat}>{demo.category}</Text>
          </View>
          <View>
            <Text style={styles.cardName} numberOfLines={1}>
              {demo.name}
            </Text>
            <Text style={styles.cardBlurb} numberOfLines={3}>
              {demo.blurb}
            </Text>
          </View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

export function Home({ onOpen }: { onOpen: (id: string) => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [filter, setFilter] = useState<Category | "All">("All");
  const cardW = (width - PAD * 2 - GAP) / 2;

  const list = useMemo(() => DEMOS.filter((d) => filter === "All" || d.category === filter), [filter]);

  return (
    <View style={styles.root}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 20, paddingBottom: insets.bottom + 40, paddingHorizontal: PAD }}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View entering={FadeInDown.duration(420)}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{DEMOS.length} components · Skia + Reanimated</Text>
          </View>
          {Platform.OS === "web" ? (
            // GradientText draws with a system font, which Skia can't reach in a browser.
            <Text style={{ marginTop: 14, marginLeft: -2, color: "#fafafa", fontSize: 52, fontWeight: "800", letterSpacing: -1.5 }}>
              expo-glint
            </Text>
          ) : (
            <GradientText
              text="expo-glint"
              fontSize={52}
              colors={["#ffffff", "#a1a1aa", "#ffffff"]}
              duration={9000}
              style={{ marginTop: 14, marginLeft: -2 }}
            />
          )}
          <Text style={styles.sub}>
            Animated, copy-paste components for Expo and React Native. Shaders, springs and gestures — all on the UI thread.
          </Text>
          <View style={styles.command}>
            <Text style={styles.prompt}>$</Text>
            <Text style={styles.commandText}>npx expo-glint add aurora-background</Text>
          </View>
        </Animated.View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.filters}
          contentContainerStyle={{ gap: 8, paddingHorizontal: PAD }}
        >
          {(["All", ...CATEGORY_LIST] as const).map((c) => {
            const on = c === filter;
            return (
              <Pressable
                key={c}
                onPress={() => setFilter(c)}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{c}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.grid}>
          {list.map((d, i) => (
            <DemoCard key={d.id} demo={d} width={cardW} index={i} onPress={() => onOpen(d.id)} />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
  badgeText: { color: colors.muted, fontSize: 12, fontWeight: "600", letterSpacing: 0.4 },
  sub: { color: colors.muted, fontSize: 16, lineHeight: 23, marginTop: 6, maxWidth: 420 },
  command: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    alignSelf: "flex-start",
    marginTop: 18,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: "rgba(0,0,0,0.45)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  prompt: { color: "#34d399", fontSize: 14, fontWeight: "700" },
  commandText: { color: colors.text, fontSize: 13, fontFamily: "Menlo" },
  filters: { marginTop: 26, marginBottom: 18, marginHorizontal: -PAD, flexGrow: 0 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: "rgba(255,255,255,0.04)",
  },
  chipOn: { backgroundColor: "white", borderColor: "white" },
  chipText: { color: colors.muted, fontWeight: "600", fontSize: 14 },
  chipTextOn: { color: "#0a0a12" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  card: {
    borderRadius: 22,
    padding: 16,
    justifyContent: "space-between",
    overflow: "hidden",
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  cardCat: { color: colors.muted, fontSize: 11, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase" },
  cardName: { color: colors.text, fontSize: 18, fontWeight: "700", letterSpacing: -0.3 },
  cardBlurb: { color: colors.faint, fontSize: 12.5, lineHeight: 17, marginTop: 4 },
});
