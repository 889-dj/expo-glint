import { useRef, useState } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  BackdropBlur,
  Blur,
  Canvas,
  Circle,
  Fill,
  Group,
  LinearGradient,
  RoundedRect,
  rect,
  rrect,
  vec,
} from "@shopify/react-native-skia";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withDecay,
  withSpring,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

/**
 * FrostedCard — a pane of frosted glass you can drag around. Whatever sits
 * behind it is blurred and tinted, and a bright specular edge catches the light.
 * Cheaper than LiquidGlass: one backdrop blur, no shaders, runs on web too.
 *
 * The blur only sees what is drawn in the same Skia canvas, so the card owns
 * its backdrop. A colourful drifting one is built in; pass `backdrop` (Skia
 * elements) to draw your own.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type FrostedCardProps = {
  /** Content shown on the card (regular React Native views). */
  children?: React.ReactNode;
  /** Blur radius of the backdrop, in px. */
  blur?: number;
  /** Colour laid over the blurred backdrop. Use a translucent colour. */
  tint?: string;
  /** Corner radius, in px. */
  radius?: number;
  width?: number;
  height?: number;
  /** Custom Skia elements drawn behind the card (replaces the built-in colourful backdrop). */
  backdrop?: React.ReactNode;
  /** Let go with speed and the card glides on. */
  glide?: boolean;
  style?: StyleProp<ViewStyle>;
};

const BLOBS = [
  { c: "#ff4d6d", x: 0.22, y: 0.25, r: 0.22, sx: 0.5, sy: 0.4, p: 0 },
  { c: "#ffb703", x: 0.78, y: 0.2, r: 0.17, sx: 0.35, sy: 0.55, p: 1.7 },
  { c: "#3a86ff", x: 0.5, y: 0.55, r: 0.26, sx: 0.3, sy: 0.35, p: 3.1 },
  { c: "#06d6a0", x: 0.2, y: 0.82, r: 0.2, sx: 0.45, sy: 0.3, p: 4.4 },
  { c: "#c77dff", x: 0.82, y: 0.78, r: 0.2, sx: 0.4, sy: 0.5, p: 5.5 },
];

function Blob({ b, w, h, t }: { b: (typeof BLOBS)[number]; w: number; h: number; t: SharedValue<number> }) {
  const cx = useDerivedValue(() => w * (b.x + 0.07 * Math.sin(t.value * b.sx + b.p)));
  const cy = useDerivedValue(() => h * (b.y + 0.06 * Math.cos(t.value * b.sy + b.p)));
  return <Circle cx={cx} cy={cy} r={Math.min(w, h) * b.r} color={b.c} />;
}

function DefaultBackdrop({ w, h, t }: { w: number; h: number; t: SharedValue<number> }) {
  const bars = Array.from({ length: 9 }, (_, i) => i);
  return (
    <>
      <Fill>
        <LinearGradient start={vec(0, 0)} end={vec(w, h)} colors={["#1b1b3a", "#0f2a3f"]} />
      </Fill>
      {BLOBS.map((b) => (
        <Blob key={b.c} b={b} w={w} h={h} t={t} />
      ))}
      {/* Crisp little shapes so the blur is easy to see */}
      {bars.map((i) => (
        <RoundedRect key={i} x={w * 0.08} y={h * (0.08 + i * 0.1)} width={w * (0.25 + ((i * 37) % 50) / 100)} height={6} r={3} color="rgba(255,255,255,0.75)" />
      ))}
    </>
  );
}

export function FrostedCard({
  children,
  blur = 18,
  tint = "rgba(255,255,255,0.14)",
  radius = 28,
  width = 240,
  height = 300,
  backdrop,
  glide = true,
  style,
}: FrostedCardProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const lift = useSharedValue(0);
  const t = useSharedValue(0);
  const grab = useRef({ dx: 0, dy: 0, lx: 0, ly: 0, lt: 0, vx: 0, vy: 0 });

  useFrameCallback((info) => {
    t.value = info.timeSinceFirstFrame / 1000;
  });

  const onLayout = (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (box.w === 0) {
      x.value = (w - width) / 2;
      y.value = (h - height) / 2;
    }
    setBox({ w, h });
  };

  const maxX = Math.max(box.w - width, 0);
  const maxY = Math.max(box.h - height, 0);

  const down = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    x.value = x.value; // cancel any glide
    y.value = y.value;
    grab.current = { dx: pageX - x.value, dy: pageY - y.value, lx: pageX, ly: pageY, lt: Date.now(), vx: 0, vy: 0 };
    lift.value = withSpring(1, { damping: 18, stiffness: 220 });
  };
  const move = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    const g = grab.current;
    const now = Date.now();
    const dt = Math.max(now - g.lt, 1) / 1000;
    // Smoothed finger velocity in px/s, used to glide on release.
    g.vx = g.vx * 0.6 + ((pageX - g.lx) / dt) * 0.4;
    g.vy = g.vy * 0.6 + ((pageY - g.ly) / dt) * 0.4;
    g.lx = pageX;
    g.ly = pageY;
    g.lt = now;
    x.value = Math.min(Math.max(pageX - g.dx, 0), maxX);
    y.value = Math.min(Math.max(pageY - g.dy, 0), maxY);
  };
  const up = () => {
    lift.value = withSpring(0, { damping: 20, stiffness: 180 });
    const g = grab.current;
    const stale = Date.now() - g.lt > 90;
    if (glide && !stale) {
      const cap = (v: number) => Math.max(Math.min(v, 2600), -2600);
      x.value = withDecay({ velocity: cap(g.vx), deceleration: 0.996, clamp: [0, maxX] });
      y.value = withDecay({ velocity: cap(g.vy), deceleration: 0.996, clamp: [0, maxY] });
    }
  };

  const clip = rrect(rect(0, 0, width, height), radius, radius);
  const groupTransform = useDerivedValue(() => [
    { translateX: x.value + width / 2 },
    { translateY: y.value + height / 2 },
    { scale: 1 + 0.03 * lift.value },
    { translateX: -width / 2 },
    { translateY: -height / 2 },
  ]);
  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: 1 + 0.03 * lift.value }],
  }));

  return (
    <View style={[styles.root, style]} onLayout={onLayout}>
      {box.w > 0 ? (
        <>
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            {backdrop ?? <DefaultBackdrop w={box.w} h={box.h} t={t} />}
            <Group transform={groupTransform}>
              {/* Soft shadow, only outside the card */}
              <Group clip={clip} invertClip>
                <RoundedRect x={0} y={14} width={width} height={height} r={radius} color="rgba(0,0,0,0.35)">
                  <Blur blur={18} />
                </RoundedRect>
              </Group>
              <BackdropBlur blur={blur} clip={clip}>
                <Fill color={tint} />
                <Fill>
                  <LinearGradient start={vec(0, 0)} end={vec(0, height)} colors={["rgba(255,255,255,0.12)", "rgba(255,255,255,0)"]} />
                </Fill>
              </BackdropBlur>
              {/* Specular edge: bright top-left, faint bottom-right */}
              <RoundedRect x={0.75} y={0.75} width={width - 1.5} height={height - 1.5} r={radius - 0.75} style="stroke" strokeWidth={1.5}>
                <LinearGradient
                  start={vec(0, 0)}
                  end={vec(width, height)}
                  colors={["rgba(255,255,255,0.95)", "rgba(255,255,255,0.08)", "rgba(255,255,255,0.08)", "rgba(255,255,255,0.45)"]}
                  positions={[0, 0.35, 0.65, 1]}
                />
              </RoundedRect>
            </Group>
          </Canvas>
          <Animated.View
            style={[styles.card, { width, height }, cardStyle]}
            onTouchStart={down}
            onTouchMove={move}
            onTouchEnd={up}
            onTouchCancel={up}
          >
            {children}
          </Animated.View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden", backgroundColor: "#0f172a" },
  card: { position: "absolute", left: 0, top: 0, padding: 20, justifyContent: "center" },
});
