import { useEffect, useRef, type ReactNode } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";

/**
 * AccordionFoldCard — a card folded like a paper concertina. Drag sideways (or
 * tap) and it unfolds in 3D: every panel hinges on alternating edges with real
 * perspective, panels alternate light and dark as they angle toward and away
 * from the light, each fold casts a soft shadow onto its neighbour, and the
 * content runs unbroken across the panels (each panel shows its own slice of
 * the same content). Let go and it snaps open or shut with a springy settle,
 * overshooting a little and folding back like paper.
 *
 * Dependencies: react-native-reanimated
 */

export type AccordionFoldCardProps = {
  /** Content spread across the unfolded card. Defaults to a small illustration. */
  children?: ReactNode;
  /** Number of panels (3 to 8). */
  panels?: number;
  /** Open width in px. */
  width?: number;
  height?: number;
  /** Paper colour (also used for the default illustration accent mix). */
  color?: string;
  defaultOpen?: boolean;
  /** Called when the card settles open (true) or closed (false). */
  onToggle?: (open: boolean) => void;
  style?: StyleProp<ViewStyle>;
};

const MAX_FOLD = 72; // degrees at fully closed
const PERSPECTIVE = 900;
const STRIPS = 9;

type TouchBits = { pageX?: number; clientX?: number; touches?: TouchBits[]; changedTouches?: TouchBits[] };
function px(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits;
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0;
}

function DefaultArt({ w, h }: { w: number; h: number }) {
  const sun = h * 0.52;
  const m1 = h * 0.5;
  return (
    <View style={{ width: w, height: h, backgroundColor: "#f6efe2", overflow: "hidden" }}>
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: h * 0.4, backgroundColor: "#e9dcc3" }} />
      <View
        style={{
          position: "absolute",
          left: w * 0.5 - sun / 2,
          top: h * 0.12,
          width: sun,
          height: sun,
          borderRadius: sun / 2,
          backgroundColor: "#ee6a3c",
        }}
      />
      <View
        style={{
          position: "absolute",
          left: w * 0.08,
          bottom: h * 0.25,
          borderLeftWidth: m1 * 0.9,
          borderRightWidth: m1 * 0.9,
          borderBottomWidth: m1,
          borderLeftColor: "transparent",
          borderRightColor: "transparent",
          borderBottomColor: "#2c3e50",
        }}
      />
      <View
        style={{
          position: "absolute",
          left: w * 0.42,
          bottom: h * 0.25,
          borderLeftWidth: m1 * 1.3,
          borderRightWidth: m1 * 1.3,
          borderBottomWidth: m1 * 1.25,
          borderLeftColor: "transparent",
          borderRightColor: "transparent",
          borderBottomColor: "#1f2d3a",
        }}
      />
      <View
        style={{
          position: "absolute",
          left: w * 0.68,
          bottom: h * 0.25,
          borderLeftWidth: m1 * 0.8,
          borderRightWidth: m1 * 0.8,
          borderBottomWidth: m1 * 0.75,
          borderLeftColor: "transparent",
          borderRightColor: "transparent",
          borderBottomColor: "#3b5266",
        }}
      />
      <Text
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: h * 0.06,
          textAlign: "center",
          color: "#2a2118",
          fontSize: h * 0.13,
          fontWeight: "800",
          letterSpacing: 2,
        }}
      >
        UNFOLD ME
      </Text>
    </View>
  );
}

function Panel({
  i,
  n,
  pw,
  w,
  h,
  p,
  color,
  children,
}: {
  i: number;
  n: number;
  pw: number;
  w: number;
  h: number;
  p: SharedValue<number>;
  color: string;
  children: ReactNode;
}) {
  const dir = i % 2 === 0 ? 1 : -1;
  const dark = i % 2 === 1;

  const wrap = useAnimatedStyle(() => {
    const th = (1 - p.value) * MAX_FOLD;
    const rad = (th * Math.PI) / 180;
    const off = (i + 0.5 - n / 2) * pw * Math.cos(rad);
    return {
      transform: [{ perspective: PERSPECTIVE }, { translateX: off }, { rotateY: `${dir * th}deg` }],
    };
  });
  const tone = useAnimatedStyle(() => {
    const s = Math.abs(Math.sin(((1 - p.value) * MAX_FOLD * Math.PI) / 180));
    return { opacity: dark ? Math.min(0.6, s * 0.7) : Math.min(0.3, s * 0.3) };
  });
  const cast = useAnimatedStyle(() => {
    const s = Math.abs(Math.sin(((1 - p.value) * MAX_FOLD * Math.PI) / 180));
    return { opacity: Math.min(1, s * (dark ? 1.1 : 0.55)) };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: (w - pw) / 2, top: 0, width: pw, height: h, backfaceVisibility: "hidden" }, wrap]}
    >
      <View style={{ width: pw, height: h, overflow: "hidden", backgroundColor: color }}>
        <View style={{ width: w, height: h, transform: [{ translateX: -i * pw }] }}>{children}</View>
        {/* light/dark tint as the panel turns toward or away from the light */}
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: dark ? "#150e04" : "#ffffff" }, tone]}
        />
        {/* soft shadow cast by the neighbouring fold */}
        <Animated.View
          style={[{ position: "absolute", left: 0, top: 0, bottom: 0, width: pw * 0.55, flexDirection: "row" }, cast]}
        >
          {Array.from({ length: STRIPS }, (_, k) => (
            <View
              key={k}
              style={{
                flex: 1,
                backgroundColor: "#000",
                opacity: 0.38 * Math.pow(1 - k / STRIPS, 2),
              }}
            />
          ))}
        </Animated.View>
        {/* paper edge */}
        <View style={[StyleSheet.absoluteFill, { borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(0,0,0,0.18)" }]} />
      </View>
    </Animated.View>
  );
}

export function AccordionFoldCard({
  children,
  panels = 5,
  width = 320,
  height = 200,
  color = "#f6efe2",
  defaultOpen = false,
  onToggle,
  style,
}: AccordionFoldCardProps) {
  const n = Math.max(3, Math.min(8, Math.round(panels)));
  const pw = width / n;
  const p = useSharedValue(defaultOpen ? 1 : 0);
  const onToggleRef = useRef(onToggle);
  useEffect(() => {
    onToggleRef.current = onToggle;
  }, [onToggle]);

  const g = useRef({ x: 0, sx: 0, start: 0, t: 0, v: 0, moved: 0, open: defaultOpen });

  const settle = (open: boolean, v: number) => {
    const d = g.current;
    p.value = withSpring(open ? 1 : 0, { damping: 7, stiffness: 120, mass: 0.9, velocity: v });
    if (open !== d.open) {
      d.open = open;
      onToggleRef.current?.(open);
    }
  };

  const onStart = (e: GestureResponderEvent) => {
    const d = g.current;
    d.x = d.sx = px(e);
    d.start = p.value;
    d.t = Date.now();
    d.v = 0;
    d.moved = 0;
    cancelAnimation(p);
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    const x = px(e);
    const now = Date.now();
    const dtm = Math.max(1, now - d.t);
    const dp = (x - d.x) / (width * 0.85);
    d.v = d.v * 0.6 + ((dp * 1000) / dtm) * 0.4;
    d.x = x;
    d.t = now;
    d.moved = Math.max(d.moved, Math.abs(x - d.sx));
    p.value = Math.max(-0.08, Math.min(1.08, d.start + (x - d.sx) / (width * 0.85)));
  };
  const onEnd = () => {
    const d = g.current;
    if (d.moved < 6) {
      settle(!d.open, 0);
      return;
    }
    const cur = p.value;
    const open = cur + d.v * 0.18 > 0.5;
    settle(open, d.v);
  };

  const content = children ?? <DefaultArt w={width} h={height} />;
  const flat = StyleSheet.flatten([{ width, height }, style]) as ViewStyle;

  return (
    <View style={flat} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      {Array.from({ length: n }, (_, i) => (
        <Panel key={i} i={i} n={n} pw={pw} w={width} h={height} p={p} color={color}>
          {content}
        </Panel>
      ))}
    </View>
  );
}
