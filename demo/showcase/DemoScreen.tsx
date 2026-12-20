import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, FadeInDown, FadeOut, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Demo } from "./demos";
import { alpha, categories, colors } from "./theme";

/** Demos the browser build can't run (see docs). They show a note instead of crashing. */
export const NATIVE_ONLY = ["flow-gallery", "gradient-text", "shiny-text", "chromatic-image", "pixel-transition", "liquid-glass", "glass-reveal", "camera-island", "crumple-delete", "ink-reveal"];

export function NativeOnlyNote() {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, backgroundColor: colors.bg }}>
      <Text style={{ color: colors.text, fontSize: 20, fontWeight: "700", marginBottom: 8 }}>Native only</Text>
      <Text style={{ color: colors.muted, fontSize: 15, textAlign: "center", lineHeight: 22 }}>
        This one needs Skia features the browser build doesn't have. Run the demo app on iOS or Android to see it.
      </Text>
    </View>
  );
}

export function DemoScreen({ demo, onBack }: { demo: Demo; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const [info, setInfo] = useState(true);
  const cat = categories[demo.category];

  return (
    <Animated.View style={styles.root} entering={FadeIn.duration(220)} exiting={FadeOut.duration(160)}>
      {Platform.OS === "web" && NATIVE_ONLY.includes(demo.id) ? <NativeOnlyNote /> : demo.render()}

      {/* Top bar */}
      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <Pressable onPress={onBack} style={styles.round} hitSlop={8}>
          <Text style={styles.roundText}>‹</Text>
        </Pressable>
        <View style={styles.titlePill} pointerEvents="none">
          <View style={[styles.dot, { backgroundColor: cat.color }]} />
          <Text style={styles.titleText}>{demo.name}</Text>
        </View>
        <Pressable onPress={() => setInfo((v) => !v)} style={[styles.round, info && styles.roundOn]} hitSlop={8}>
          <Text style={styles.roundText}>{info ? "✕" : "ⓘ"}</Text>
        </Pressable>
      </View>

      {/* Info card */}
      {info ? (
        <Animated.View
          entering={FadeInDown.duration(260)}
          exiting={FadeOutDown.duration(160)}
          style={[styles.info, { marginBottom: insets.bottom + 14 }]}
        >
          <Text style={styles.blurb}>{demo.blurb}</Text>

          <View style={styles.command}>
            <Text style={styles.prompt}>$</Text>
            <Text style={styles.commandText} numberOfLines={1}>
              npx expo-glint add {demo.id}
            </Text>
          </View>

          <View style={styles.props}>
            {demo.props.map((p) => (
              <View key={p} style={[styles.prop, { borderColor: alpha(cat.color, 0.45), backgroundColor: alpha(cat.color, 0.12) }]}>
                <Text style={[styles.propText, { color: colors.text }]}>{p}</Text>
              </View>
            ))}
          </View>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: colors.bg },
  top: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(12,12,20,0.6)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.2)",
  },
  roundOn: { backgroundColor: "rgba(255,255,255,0.18)" },
  roundText: { color: colors.text, fontSize: 20, fontWeight: "600", marginTop: -1 },
  titlePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(12,12,20,0.6)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.2)",
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  titleText: { color: colors.text, fontWeight: "700", fontSize: 15 },
  info: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 0,
    padding: 18,
    gap: 14,
    borderRadius: 26,
    backgroundColor: "rgba(12,12,20,0.82)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.16)",
  },
  blurb: { color: colors.text, fontSize: 15, lineHeight: 22 },
  command: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  prompt: { color: "#34d399", fontWeight: "700" },
  commandText: { color: colors.text, fontSize: 13, fontFamily: "Menlo", flexShrink: 1 },
  props: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  prop: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth },
  propText: { fontSize: 12.5, fontWeight: "600" },
});
