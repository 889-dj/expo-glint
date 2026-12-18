import { memo, useMemo, useState, type ReactNode } from "react";
import { Dimensions, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Points, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue, type SharedValue } from "react-native-reanimated";

/**
 * Meteors — thin streaks fall across the surface at an angle, each with a
 * fading tail. Tails are drawn in a few batched calls, so it stays cheap.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const TAIL = 6;

export type MeteorsProps = {
  count?: number;
  color?: string;
  /** Angle from vertical in degrees; positive falls toward the left. */
  angle?: number;
  /** Tail length in px. */
  length?: number;
  /** Speed multiplier. */
  speed?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

function seeded(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

type Spec = { fx: number; period: number; offset: number };

type SegProps = {
  k: number;
  specs: Spec[];
  clock: SharedValue<number>;
  w: number;
  h: number;
  angle: number;
  length: number;
  speed: number;
  color: string;
};

const Segments = memo(function Segments({ k, specs, clock, w, h, angle, length, speed, color }: SegProps) {
  const dx = -Math.sin(angle);
  const dy = Math.cos(angle);
  const travel = h + length * 2;
  // Horizontal range so that every streak crosses the visible area.
  const span = w + h * Math.tan(Math.abs(angle));
  const x0 = angle >= 0 ? 0 : -h * Math.tan(Math.abs(angle));

  const pts = useDerivedValue(() => {
    const t = clock.value / 1000;
    const out = [];
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      const p = ((t * speed) / s.period + s.offset) % 1;
      const hx = x0 + s.fx * span - dx * length + dx * p * travel;
      const hy = -length + dy * p * travel;
      // Tail segment k runs from (k) to (k+1) steps behind the head.
      const a = k / TAIL;
      const b = (k + 1) / TAIL;
      out.push(vec(hx - dx * length * a, hy - dy * length * a));
      out.push(vec(hx - dx * length * b, hy - dy * length * b));
    }
    return out;
  });

  const alpha = Math.pow(1 - k / TAIL, 1.6);
  return (
    <Points
      points={pts}
      mode="lines"
      style="stroke"
      strokeWidth={1.4}
      strokeCap="round"
      color={color}
      opacity={alpha}
    />
  );
});

export function Meteors({ count = 12, color = "#e4e4e7", angle = 30, length = 90, speed = 1, style, children }: MeteorsProps) {
  const clock = useClock();
  const [box, setBox] = useState(() => {
    // Start from the window size so it draws on the first frame, then correct on layout.
    const win = Dimensions.get("window");
    return { w: win.width, h: win.height };
  });
  const specs = useMemo<Spec[]>(
    () =>
      Array.from({ length: count }, (_, i) => ({
        fx: seeded(i + 1),
        period: 1.8 + seeded(i + 51) * 2.4,
        offset: seeded(i + 91),
      })),
    [count],
  );
  const rad = (angle * Math.PI) / 180;

  return (
    <View
      style={[styles.root, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {box.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          {Array.from({ length: TAIL }, (_, k) => (
            <Segments
              key={k}
              k={k}
              specs={specs}
              clock={clock}
              w={box.w}
              h={box.h}
              angle={rad}
              length={length}
              speed={speed}
              color={color}
            />
          ))}
        </Canvas>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ root: { overflow: "hidden" } });
