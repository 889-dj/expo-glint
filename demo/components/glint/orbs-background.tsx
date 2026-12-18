import { memo, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Circle, Group, Paint, useClock } from "@shopify/react-native-skia";
import { useDerivedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

/**
 * OrbsBackground — big soft gradient blobs that drift and overlap slowly.
 * Cheap: a handful of circles under one blur layer.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type OrbsBackgroundProps = {
  /** One color per orb (hex). */
  colors?: string[];
  /** Blur radius in px. */
  blur?: number;
  speed?: number;
  /** Orb radius as a fraction of the shorter side. */
  size?: number;
  background?: string;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

type OrbProps = {
  index: number;
  color: string;
  w: number;
  h: number;
  r: number;
  speed: number;
  clock: SharedValue<number>;
};

const Orb = memo(function Orb({ index, color, w, h, r, speed, clock }: OrbProps) {
  // Each orb gets its own phase and slightly different frequencies.
  const phase = index * 2.399963; // golden angle keeps orbs spread out
  const fx = 0.11 + (index % 3) * 0.045;
  const fy = 0.09 + ((index + 1) % 3) * 0.05;

  const cx = useDerivedValue(() => {
    const t = (clock.value / 1000) * speed;
    return w * (0.5 + 0.38 * Math.sin(t * fx + phase));
  });
  const cy = useDerivedValue(() => {
    const t = (clock.value / 1000) * speed;
    return h * (0.5 + 0.38 * Math.cos(t * fy + phase * 1.3));
  });
  const rr = useDerivedValue(() => {
    const t = (clock.value / 1000) * speed;
    return r * (1 + 0.12 * Math.sin(t * 0.3 + phase));
  });

  return <Circle cx={cx} cy={cy} r={rr} color={color} opacity={0.85} />;
});

export function OrbsBackground({
  colors = ["#6366f1", "#ec4899", "#22d3ee", "#a855f7"],
  blur = 70,
  speed = 1,
  size = 0.3,
  background = "#05050d",
  style,
  children,
}: OrbsBackgroundProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const clock = useClock();
  const r = Math.min(box.w, box.h) * size;

  return (
    <View
      style={[styles.root, { backgroundColor: background }, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {box.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Group
            layer={
              <Paint>
                <Blur blur={blur} />
              </Paint>
            }
          >
            {colors.map((c, i) => (
              <Orb key={i} index={i} color={c} w={box.w} h={box.h} r={r} speed={speed} clock={clock} />
            ))}
          </Group>
        </Canvas>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, overflow: "hidden" } });
