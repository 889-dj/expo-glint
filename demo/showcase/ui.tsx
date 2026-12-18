import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Canvas, Fill, RadialGradient, vec } from "@shopify/react-native-skia";
import { colors } from "./theme";

/** Static soft glows behind a stage. Drawn once, so it costs nothing per frame. */
export function Backdrop({ a = "#3f3f5a", b = "#27324a" }: { a?: string; b?: string }) {
  const [s, setS] = useState({ w: 0, h: 0 });
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={(e) => setS({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {s.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Fill color={colors.bg} />
          <Fill opacity={0.32}>
            <RadialGradient c={vec(s.w * 0.15, s.h * 0.1)} r={s.w * 1.1} colors={[a, "transparent"]} />
          </Fill>
          <Fill opacity={0.2}>
            <RadialGradient c={vec(s.w * 0.95, s.h * 0.85)} r={s.w * 1.0} colors={[b, "transparent"]} />
          </Fill>
        </Canvas>
      ) : null}
    </View>
  );
}

/** Full-screen stage with a soft backdrop and centered content. */
export function Stage({
  children,
  caption,
  a,
  b,
}: {
  children: React.ReactNode;
  caption?: string;
  a?: string;
  b?: string;
}) {
  return (
    <View style={styles.stage}>
      <Backdrop a={a} b={b} />
      <View style={styles.stageInner}>{children}</View>
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
    </View>
  );
}

/** Landing-page style headline placed over a background. Ignores touches. */
export function Hero({
  eyebrow,
  title,
  sub,
  buttons = true,
}: {
  eyebrow: string;
  title: string;
  sub: string;
  buttons?: boolean;
}) {
  return (
    <View style={styles.hero} pointerEvents="none">
      <View style={styles.eyebrow}>
        <View style={styles.eyebrowDot} />
        <Text style={styles.eyebrowText}>{eyebrow}</Text>
      </View>
      <Text style={styles.heroTitle}>{title}</Text>
      <Text style={styles.heroSub}>{sub}</Text>
      {buttons ? (
        <View style={styles.heroButtons}>
          <View style={styles.primary}>
            <Text style={styles.primaryText}>Get started</Text>
          </View>
          <View style={styles.ghost}>
            <Text style={styles.ghostText}>Learn more</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: colors.bg },
  stageInner: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, paddingBottom: 190, gap: 24 },
  caption: { position: "absolute", top: 0, left: 0, right: 0 },
  hero: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", paddingHorizontal: 28, paddingBottom: 190, gap: 14 },
  eyebrow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.09)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
  eyebrowDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#e4e4e7" },
  eyebrowText: { color: colors.text, fontSize: 12, fontWeight: "600", letterSpacing: 1.2, textTransform: "uppercase" },
  heroTitle: { color: colors.text, fontSize: 44, lineHeight: 48, fontWeight: "800", letterSpacing: -1.2, textAlign: "center" },
  heroSub: { color: colors.muted, fontSize: 16, lineHeight: 23, textAlign: "center", maxWidth: 320 },
  heroButtons: { flexDirection: "row", gap: 10, marginTop: 8 },
  primary: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 999, backgroundColor: "white" },
  primaryText: { color: "#0a0a12", fontWeight: "700", fontSize: 15 },
  ghost: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.25)",
  },
  ghostText: { color: colors.text, fontWeight: "600", fontSize: 15 },
});
