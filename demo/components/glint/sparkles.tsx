import { memo, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Group, Path, Skia, useClock } from "@shopify/react-native-skia";
import { useDerivedValue, type SharedValue } from "react-native-reanimated";

/**
 * Sparkles — little four-point stars twinkle in and out around whatever you
 * wrap. Each one has its own rhythm; all are drawn in one Skia canvas.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const STAR = Skia.Path.MakeFromSVGString(
  "M0 -1 Q 0.1 -0.1 1 0 Q 0.1 0.1 0 1 Q -0.1 0.1 -1 0 Q -0.1 -0.1 0 -1 Z",
)!;

export type SparklesProps = {
  children?: ReactNode;
  count?: number;
  color?: string;
  /** Largest star radius in px. */
  size?: number;
  /** How far the sparkles may drift outside the children, in px. */
  bleed?: number;
  /** Twinkle speed multiplier. */
  speed?: number;
  style?: StyleProp<ViewStyle>;
};

type Spec = { fx: number; fy: number; period: number; offset: number; scale: number };

function seeded(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

type StarProps = { spec: Spec; w: number; h: number; size: number; speed: number; color: string; clock: SharedValue<number> };

const Star = memo(function Star({ spec, w, h, size, speed, color, clock }: StarProps) {
  const x = spec.fx * w;
  const y = spec.fy * h;
  const tf = useDerivedValue(() => {
    const p = (((clock.value / 1000) * speed) / spec.period + spec.offset) % 1;
    const o = Math.sin(p * Math.PI);
    return [{ translateX: x }, { translateY: y }, { rotate: p * Math.PI * 0.5 }, { scale: o * o * size * spec.scale }];
  });
  return (
    <Group transform={tf}>
      <Path path={STAR} color={color} />
    </Group>
  );
});

export function Sparkles({ children, count = 14, color = "#f4f4f5", size = 9, bleed = 18, speed = 1, style }: SparklesProps) {
  const clock = useClock();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const specs = useMemo<Spec[]>(
    () =>
      Array.from({ length: count }, (_, i) => ({
        fx: seeded(i + 1),
        fy: seeded(i + 101),
        period: 1.6 + seeded(i + 201) * 2.2,
        offset: seeded(i + 301),
        scale: 0.45 + seeded(i + 401) * 0.55,
      })),
    [count],
  );

  const w = box.w + bleed * 2;
  const h = box.h + bleed * 2;

  return (
    <View style={style} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {children}
      {box.w > 0 ? (
        <Canvas
          pointerEvents="none"
          style={{ position: "absolute", left: -bleed, top: -bleed, width: w, height: h }}
        >
          {specs.map((s, i) => (
            <Star key={i} spec={s} w={w} h={h} size={size} speed={speed} color={color} clock={clock} />
          ))}
        </Canvas>
      ) : null}
    </View>
  );
}
