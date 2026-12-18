import { useEffect, useState } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, Points, vec } from "@shopify/react-native-skia";
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

/**
 * ParticlesBackground — drifting particles that wrap around the screen and
 * get pushed away by your finger. Motion runs on the UI thread, and all
 * particles are drawn in three batched calls (not one node per particle), so
 * hundreds stay smooth.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type ParticlesBackgroundProps = {
  count?: number;
  color?: string;
  /** Smallest and largest particle diameter in px. */
  minSize?: number;
  maxSize?: number;
  /** Drift speed multiplier. */
  speed?: number;
  /** Radius (px) of the finger's push. 0 disables it. */
  repel?: number;
  background?: string;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

type P = { x: number; y: number; vx: number; vy: number; bx: number; by: number; c: number };

const CLASSES = 3;
const OPACITY = [0.45, 0.7, 1];

export function ParticlesBackground({
  count = 90,
  color = "#ffffff",
  minSize = 2,
  maxSize = 6,
  speed = 1,
  repel = 110,
  background = "#05050d",
  style,
  children,
}: ParticlesBackgroundProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const particles = useSharedValue<P[]>([]);
  const size = useSharedValue({ w: 1, h: 1 });
  const touch = useSharedValue({ x: -1000, y: -1000 });
  const strength = useSharedValue(0);

  useEffect(() => {
    if (box.w === 0) return;
    size.value = { w: box.w, h: box.h };
    particles.value = Array.from({ length: count }, () => {
      const ang = Math.random() * Math.PI * 2;
      const v = 8 + Math.random() * 18;
      const bx = Math.cos(ang) * v;
      const by = Math.sin(ang) * v;
      return {
        x: Math.random() * box.w,
        y: Math.random() * box.h,
        vx: bx,
        vy: by,
        bx,
        by,
        c: Math.floor(Math.random() * CLASSES),
      };
    });
  }, [box, count, particles, size]);

  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    const { w, h } = size.value;
    const t = touch.value;
    const s = strength.value;
    const relax = 1 - Math.exp(-dt * 2.5);
    const prev = particles.value;
    const next = new Array<P>(prev.length);
    for (let i = 0; i < prev.length; i++) {
      const p = prev[i];
      let vx = p.vx + (p.bx - p.vx) * relax;
      let vy = p.vy + (p.by - p.vy) * relax;
      if (repel > 0 && s > 0.01) {
        const dx = p.x - t.x;
        const dy = p.y - t.y;
        const d = Math.hypot(dx, dy);
        if (d < repel && d > 0.001) {
          const f = (1 - d / repel) * 520 * s * dt;
          vx += (dx / d) * f;
          vy += (dy / d) * f;
        }
      }
      let x = p.x + vx * speed * dt;
      let y = p.y + vy * speed * dt;
      if (x < -10) x = w + 10;
      else if (x > w + 10) x = -10;
      if (y < -10) y = h + 10;
      else if (y > h + 10) y = -10;
      next[i] = { x, y, vx, vy, bx: p.bx, by: p.by, c: p.c };
    }
    particles.value = next;
  });

  const pts0 = useDerivedValue(() => particles.value.filter((p) => p.c === 0).map((p) => vec(p.x, p.y)));
  const pts1 = useDerivedValue(() => particles.value.filter((p) => p.c === 1).map((p) => vec(p.x, p.y)));
  const pts2 = useDerivedValue(() => particles.value.filter((p) => p.c === 2).map((p) => vec(p.x, p.y)));
  const sizes = [
    minSize,
    (minSize + maxSize) / 2,
    maxSize,
  ];

  const down = (e: GestureResponderEvent) => {
    touch.value = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
    strength.value = withTiming(1, { duration: 150 });
  };
  const move = (e: GestureResponderEvent) => {
    touch.value = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
  };
  const up = () => {
    strength.value = withTiming(0, { duration: 300 });
  };

  return (
    <View
      style={[styles.root, { backgroundColor: background }, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onTouchStart={repel > 0 ? down : undefined}
      onTouchMove={repel > 0 ? move : undefined}
      onTouchEnd={repel > 0 ? up : undefined}
      onTouchCancel={repel > 0 ? up : undefined}
    >
      {box.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          {[pts0, pts1, pts2].map((pts, i) => (
            <Points
              key={i}
              points={pts}
              mode="points"
              style="stroke"
              strokeCap="round"
              strokeWidth={sizes[i]}
              color={color}
              opacity={OPACITY[i]}
            />
          ))}
        </Canvas>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, overflow: "hidden" } });
