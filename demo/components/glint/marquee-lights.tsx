import { memo, useMemo, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import {
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Points,
  RoundedRect,
  vec,
} from "@shopify/react-native-skia";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { useDragScrub } from "./use-drag-scrub";

/**
 * MarqueeLights — a theatre marquee. The scrolling content sits in a dark sign
 * box with chrome trim, and a ring of warm bulbs chases around the frame (three
 * on, three off, with the odd bulb stuttering). Hold it: the content stops, the
 * chase freezes and every bulb pulses and flickers together. Let go and the
 * lights run again. Drag sideways to scroll the content yourself.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 * Also copy: use-drag-scrub.ts
 */

export type MarqueeLightsProps = {
  children: React.ReactNode;
  /** Idle scroll speed of the content in px per second. */
  speed?: number;
  /** Space between repeats, in px. */
  gap?: number;
  reverse?: boolean;
  /** Let a sideways drag scroll it. */
  interactive?: boolean;
  /** Hold still to pause (when `interactive` is off, any touch pauses). */
  pauseOnTouch?: boolean;
  /** Bulb colour. */
  bulbColor?: string;
  /** Bulbs chased per second. */
  chaseSpeed?: number;
  style?: StyleProp<ViewStyle>;
};

const GROUPS = 6; // bulbs are split into 6 interleaved groups; the chase lights 3 in a row
const RING = 15; // bulb ring inset from the outer edge
const PAD = 34; // content window inset
const BULB_R = 4.6;
const SOCKET = "#2b2014";

function level(g: number, phase: number) {
  "worklet";
  let d = (g - phase) % GROUPS;
  if (d < 0) d += GROUPS;
  let c = Math.abs(d - 1.5);
  c = Math.min(c, GROUPS - c);
  return Math.max(0.07, Math.min(1, (1.9 - c) * 2));
}

function brightness(g: number, phase: number, hold: number, clock: number) {
  "worklet";
  const chase = level(g, phase);
  if (hold < 0.01) return chase;
  const pulse = 0.5 + 0.5 * Math.sin(clock * 8);
  const noise = 0.5 + 0.5 * Math.sin(clock * 41 + g * 2.3) * Math.sin(clock * 17 + g);
  const held = 0.2 + 0.8 * (0.6 * pulse + 0.4 * noise);
  return chase * (1 - hold) + held * hold;
}

const BulbGroup = memo(function BulbGroup({
  g,
  points,
  phase,
  hold,
  clock,
  color,
}: {
  g: number;
  points: { x: number; y: number }[];
  phase: SharedValue<number>;
  hold: SharedValue<number>;
  clock: SharedValue<number>;
  color: string;
}) {
  const b = useDerivedValue(() => brightness(g, phase.value, hold.value, clock.value));
  const halo = useDerivedValue(() => b.value * 0.16);
  const mid = useDerivedValue(() => b.value * 0.34);
  return (
    <>
      <Points points={points} mode="points" style="stroke" strokeCap="round" strokeWidth={BULB_R * 8} color={color} opacity={halo} />
      <Points points={points} mode="points" style="stroke" strokeCap="round" strokeWidth={BULB_R * 4.2} color={color} opacity={mid} />
      <Points points={points} mode="points" style="stroke" strokeCap="round" strokeWidth={BULB_R * 2} color={color} opacity={b} />
      <Points points={points} mode="points" style="stroke" strokeCap="round" strokeWidth={BULB_R * 0.95} color="#fff6d6" opacity={b} />
    </>
  );
});

export function MarqueeLights({
  children,
  speed = 50,
  gap = 32,
  reverse = false,
  interactive = true,
  pauseOnTouch = true,
  bulbColor = "#ffb23e",
  chaseSpeed = 7,
  style,
}: MarqueeLightsProps) {
  const [box, setBox] = useState({ w: 0 });
  const [content, setContent] = useState({ w: 0, h: 0 });
  const auto = useSharedValue(0);
  const run = useSharedValue(1);
  const phase = useSharedValue(0);
  const hold = useSharedValue(0);
  const clock = useSharedValue(0);
  const nextFlick = useSharedValue(1);
  const flickAmt = useSharedValue(0);
  const flickIdx = useSharedValue(0);
  const drag = useDragScrub({ axis: "x", enabled: interactive });
  const period = content.w + gap;

  const W = box.w;
  const innerW = Math.max(0, W - PAD * 2);
  const winH = content.h || 0;
  const H = winH + PAD * 2;

  const { groups, all } = useMemo(() => {
    const pts: { x: number; y: number }[] = [];
    if (W > 0 && winH > 0) {
      const L = RING;
      const R = W - RING;
      const T = RING;
      const B = H - RING;
      const nx0 = Math.max(4, Math.round((R - L) / 26));
      const ny0 = Math.max(2, Math.round((B - T) / 26));
      let nx = nx0;
      while ((nx + ny0) % 3 !== 0) nx++;
      const ny = ny0;
      for (let i = 0; i < nx; i++) pts.push({ x: L + (i * (R - L)) / nx, y: T });
      for (let i = 0; i < ny; i++) pts.push({ x: R, y: T + (i * (B - T)) / ny });
      for (let i = 0; i < nx; i++) pts.push({ x: R - (i * (R - L)) / nx, y: B });
      for (let i = 0; i < ny; i++) pts.push({ x: L, y: B - (i * (B - T)) / ny });
    }
    const gs: { x: number; y: number }[][] = Array.from({ length: GROUPS }, () => []);
    pts.forEach((p, i) => gs[i % GROUPS].push(vec(p.x, p.y)));
    return { groups: gs, all: pts.map((p) => vec(p.x, p.y)) };
  }, [W, H, winH]);
  const count = all.length;

  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    clock.value += dt;
    const held = drag.touching.value ? 1 : 0;
    hold.value += (held - hold.value) * (1 - Math.exp(-dt * 10));
    phase.value += (reverse ? -1 : 1) * chaseSpeed * (1 - hold.value) * dt;
    // An odd bulb stutters now and then (a lot more while held).
    flickAmt.value = Math.max(0, flickAmt.value - dt * 3.2);
    if (clock.value > nextFlick.value && count > 0) {
      flickIdx.value = Math.floor(Math.random() * count);
      flickAmt.value = 1;
      nextFlick.value = clock.value + (hold.value > 0.5 ? 0.12 : 0.9 + Math.random() * 1.8);
    }
    if (period <= gap) return;
    const dir = reverse ? -1 : 1;
    const paused = pauseOnTouch && drag.touching.value ? 0 : 1;
    run.value += (paused - run.value) * (1 - Math.exp(-dt * 6));
    auto.value += dir * speed * run.value * dt;
  });

  const track = useAnimatedStyle(() => {
    const total = auto.value - drag.offset.value;
    const wrapped = period > 0 ? (((total % period) + period) % period) : 0;
    return { transform: [{ translateX: -wrapped }] };
  });

  const fx = useDerivedValue(() => (count > 0 ? all[Math.min(count - 1, flickIdx.value)].x : -50));
  const fy = useDerivedValue(() => (count > 0 ? all[Math.min(count - 1, flickIdx.value)].y : -50));
  const fo = useDerivedValue(() => {
    const t = flickAmt.value;
    return t > 0.05 ? Math.min(1, t * 1.6) * (Math.sin(clock.value * 90) > -0.3 ? 0.95 : 0.35) : 0;
  });
  const wash = useDerivedValue(() => 0.1 + hold.value * 0.14 * (0.5 + 0.5 * Math.sin(clock.value * 8)));

  const copies = period > gap && innerW > 0 ? Math.ceil(innerW / period) + 2 : 1;
  const canvasStyle = StyleSheet.flatten([StyleSheet.absoluteFill]);
  const ready = W > 0 && winH > 0;

  return (
    <View
      style={[{ height: H }, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width })}
      onTouchStart={(e) => {
        drag.handlers.onTouchStart?.(e);
        if (!interactive && pauseOnTouch) drag.touching.value = 1;
      }}
      onTouchMove={drag.handlers.onTouchMove}
      onTouchEnd={() => {
        drag.handlers.onTouchEnd?.();
        if (!interactive) drag.touching.value = 0;
      }}
      onTouchCancel={() => {
        drag.handlers.onTouchCancel?.();
        if (!interactive) drag.touching.value = 0;
      }}
    >
      {/* sign box, trim, bulbs */}
      {ready ? (
        <Canvas pointerEvents="none" style={canvasStyle}>
          <RoundedRect x={0} y={4} width={W} height={H - 2} r={16} color="rgba(0,0,0,0.35)" />
          <RoundedRect x={0} y={0} width={W} height={H - 2} r={16}>
            <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={["#f1f4f7", "#8b949e", "#dde2e7", "#5b636c"]} positions={[0, 0.35, 0.6, 1]} />
          </RoundedRect>
          <RoundedRect x={5} y={5} width={W - 10} height={H - 12} r={12}>
            <LinearGradient start={vec(0, 5)} end={vec(0, H)} colors={["#1d150d", "#0e0905"]} />
          </RoundedRect>
          <RoundedRect x={5.5} y={5.5} width={W - 11} height={H - 13} r={11.5} style="stroke" strokeWidth={1} color="rgba(255,190,100,0.12)" />
          {/* content window */}
          <RoundedRect x={PAD - 3} y={PAD - 3} width={W - PAD * 2 + 6} height={winH + 6} r={6} color="#050302" />
          <RoundedRect x={PAD - 3} y={PAD - 3} width={W - PAD * 2 + 6} height={winH + 6} r={6} style="stroke" strokeWidth={1.5} color="#3a2f24" />
          <RoundedRect x={PAD} y={PAD} width={W - PAD * 2} height={winH} r={3}>
            <LinearGradient start={vec(0, PAD)} end={vec(0, PAD + winH)} colors={["#1a130d", "#0b0806", "#17100a"]} />
          </RoundedRect>
          <RoundedRect x={PAD - 6} y={PAD - 6} width={W - PAD * 2 + 12} height={winH + 12} r={8} style="stroke" strokeWidth={5} color={bulbColor} opacity={wash} />
          {/* bulb sockets */}
          <Points points={all} mode="points" style="stroke" strokeCap="round" strokeWidth={BULB_R * 2.6} color="#6a6256" />
          <Points points={all} mode="points" style="stroke" strokeCap="round" strokeWidth={BULB_R * 2.1} color="#1b140c" />
          <Points points={all} mode="points" style="stroke" strokeCap="round" strokeWidth={BULB_R * 1.9} color="#3f2e17" />
          {groups.map((pts, g) => (
            <BulbGroup key={g} g={g} points={pts} phase={phase} hold={hold} clock={clock} color={bulbColor} />
          ))}
          <Circle cx={fx} cy={fy} r={BULB_R * 1.15} color={SOCKET} opacity={fo} />
        </Canvas>
      ) : null}

      {/* scrolling content */}
      <View
        style={{ position: "absolute", left: PAD, right: PAD, top: PAD, height: winH || undefined, overflow: "hidden" }}
      >
        <Animated.View style={[{ position: "absolute", left: 0, top: 0, flexDirection: "row" }, track]}>
          {Array.from({ length: copies }, (_, i) => (
            <View
              key={i}
              style={{ marginRight: gap, flexDirection: "row", alignItems: "center" }}
              onLayout={
                i === 0
                  ? (e) => setContent({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
                  : undefined
              }
            >
              {children}
            </View>
          ))}
        </Animated.View>
      </View>

      {/* glass: edge shading and a reflection over the window */}
      {ready ? (
        <Canvas pointerEvents="none" style={canvasStyle}>
          <Group>
            <RoundedRect x={PAD} y={PAD} width={26} height={winH} r={3}>
              <LinearGradient start={vec(PAD, 0)} end={vec(PAD + 26, 0)} colors={["rgba(8,5,3,0.95)", "rgba(8,5,3,0)"]} />
            </RoundedRect>
            <RoundedRect x={W - PAD - 26} y={PAD} width={26} height={winH} r={3}>
              <LinearGradient start={vec(W - PAD, 0)} end={vec(W - PAD - 26, 0)} colors={["rgba(8,5,3,0.95)", "rgba(8,5,3,0)"]} />
            </RoundedRect>
            <RoundedRect x={PAD} y={PAD} width={W - PAD * 2} height={winH * 0.45} r={3}>
              <LinearGradient start={vec(0, PAD)} end={vec(0, PAD + winH * 0.45)} colors={["rgba(255,255,255,0.09)", "rgba(255,255,255,0)"]} />
            </RoundedRect>
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}
