import { memo, useEffect, useRef, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Group, Points, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

/**
 * ConfettiBurst — fire it by increasing `trigger`. Pieces shoot up, tumble and
 * fall under gravity, then fade. Physics runs on the UI thread and all pieces
 * of one color are drawn in a single call, so hundreds stay smooth.
 *
 * Fills its parent and ignores touches; place it above your content.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type ConfettiBurstProps = {
  /** Increase this number to fire a burst. */
  trigger: number;
  count?: number;
  colors?: string[];
  /** Where the burst starts, as fractions of the width/height. */
  origin?: { x: number; y: number };
  /** Cone of the burst in degrees, centered upward. 360 = all directions. */
  spread?: number;
  /** Launch speed range in px/s. */
  power?: [number, number];
  gravity?: number;
  /** Piece size in px. */
  size?: number;
  /** Total life in seconds. */
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

type Piece = { x: number; y: number; vx: number; vy: number; c: number };

const Bits = memo(function Bits({
  k,
  pieces,
  color,
  size,
}: {
  k: number;
  pieces: SharedValue<Piece[]>;
  color: string;
  size: number;
}) {
  const pts = useDerivedValue(() => pieces.value.filter((p) => p.c === k).map((p) => vec(p.x, p.y)));
  return <Points points={pts} mode="points" style="stroke" strokeCap="square" strokeWidth={size} color={color} />;
});

export function ConfettiBurst({
  trigger,
  count = 100,
  colors = ["#ffffff", "#a1a1aa", "#fbbf24", "#60a5fa", "#f472b6"],
  origin = { x: 0.5, y: 0.6 },
  spread = 80,
  power = [380, 900],
  gravity = 1100,
  size = 8,
  duration = 3,
  style,
}: ConfettiBurstProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const pieces = useSharedValue<Piece[]>([]);
  const age = useSharedValue(999);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false; // don't fire on mount
      return;
    }
    if (box.w === 0) return;
    const half = (spread * Math.PI) / 360;
    pieces.value = Array.from({ length: count }, () => {
      const a = spread >= 360 ? Math.random() * Math.PI * 2 : -Math.PI / 2 + (Math.random() * 2 - 1) * half;
      const v = power[0] + Math.random() * (power[1] - power[0]);
      return {
        x: box.w * origin.x,
        y: box.h * origin.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        c: Math.floor(Math.random() * colors.length),
      };
    });
    age.value = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger]);

  useFrameCallback((info) => {
    if (age.value >= duration) return;
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    age.value += dt;
    const drag = Math.exp(-dt * 1.1);
    const prev = pieces.value;
    const next = new Array<Piece>(prev.length);
    for (let i = 0; i < prev.length; i++) {
      const p = prev[i];
      const vx = p.vx * drag;
      const vy = p.vy * drag + gravity * dt;
      next[i] = { x: p.x + vx * dt, y: p.y + vy * dt, vx, vy, c: p.c };
    }
    pieces.value = next;
  });

  const fade = useDerivedValue(() => Math.max(0, Math.min(1, (duration - age.value) / 0.8)));

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {box.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Group opacity={fade}>
            {colors.map((c, k) => (
              <Bits key={k} k={k} pieces={pieces} color={c} size={size} />
            ))}
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}
