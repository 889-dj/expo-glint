import { memo, useMemo, useState, type ReactNode } from "react";
import { Dimensions, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Group, Points, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue, type SharedValue } from "react-native-reanimated";

/**
 * Fireflies — soft glowing dots drift and twinkle in the dark. Three twinkle
 * groups, each drawn as a halo plus a core, so the whole swarm is six draw
 * calls however many fireflies there are.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const GROUPS = 3;

export type FirefliesProps = {
  count?: number;
  color?: string;
  /** Core dot size in px. */
  size?: number;
  /** Drift and twinkle speed multiplier. */
  speed?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

type Spec = { fx: number; fy: number; ax: number; ay: number; sx: number; sy: number; ph: number };

function seeded(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

type LayerProps = {
  g: number;
  specs: Spec[];
  clock: SharedValue<number>;
  w: number;
  h: number;
  size: number;
  speed: number;
  color: string;
};

const Layer = memo(function Layer({ g, specs, clock, w, h, size, speed, color }: LayerProps) {
  const mine = useMemo(() => specs.filter((_, i) => i % GROUPS === g), [specs, g]);

  const pts = useDerivedValue(() => {
    const t = (clock.value / 1000) * speed;
    const out = [];
    for (let i = 0; i < mine.length; i++) {
      const s = mine[i];
      out.push(vec(s.fx * w + Math.sin(t * s.sx + s.ph) * s.ax, s.fy * h + Math.cos(t * s.sy + s.ph * 1.7) * s.ay));
    }
    return out;
  });
  const glow = useDerivedValue(() => 0.2 + 0.8 * (0.5 + 0.5 * Math.sin((clock.value / 1000) * speed * 1.3 + g * 2.1)));

  return (
    <Group opacity={glow}>
      <Points points={pts} mode="points" style="stroke" strokeCap="round" strokeWidth={size * 4.5} color={color} opacity={0.14} />
      <Points points={pts} mode="points" style="stroke" strokeCap="round" strokeWidth={size} color={color} />
    </Group>
  );
});

export function Fireflies({ count = 26, color = "#fde68a", size = 3.5, speed = 1, style, children }: FirefliesProps) {
  const clock = useClock();
  const [box, setBox] = useState(() => {
    const win = Dimensions.get("window");
    return { w: win.width, h: win.height };
  });
  const specs = useMemo<Spec[]>(
    () =>
      Array.from({ length: count }, (_, i) => ({
        fx: seeded(i + 1),
        fy: seeded(i + 61),
        ax: 14 + seeded(i + 121) * 34,
        ay: 14 + seeded(i + 181) * 34,
        sx: 0.25 + seeded(i + 241) * 0.5,
        sy: 0.2 + seeded(i + 301) * 0.5,
        ph: seeded(i + 361) * Math.PI * 2,
      })),
    [count],
  );

  return (
    <View
      style={[styles.root, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {Array.from({ length: GROUPS }, (_, g) => (
          <Layer key={g} g={g} specs={specs} clock={clock} w={box.w} h={box.h} size={size} speed={speed} color={color} />
        ))}
      </Canvas>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ root: { overflow: "hidden" } });
