import { memo, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Circle, Group, Paint, useClock } from "@shopify/react-native-skia";
import { useDerivedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { useDragScrub } from "./use-drag-scrub";

/**
 * OrbsBackground — big soft gradient blobs that drift and overlap slowly.
 *
 * A heavy blur over a full-size canvas is the expensive part, so the scene is
 * drawn small (`quality`) and scaled up. Blurred blobs look identical, and it
 * costs a fraction of the GPU time.
 *
 * Drag up or down and the blobs flow with your finger, then coast back to idle.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 * Also copy: use-drag-scrub.ts
 */

export type OrbsBackgroundProps = {
  /** One color per orb (hex). */
  colors?: string[];
  /** Blur radius in px (at full size). */
  blur?: number;
  speed?: number;
  /** Orb radius as a fraction of the shorter side. */
  size?: number;
  /** Render scale, 0.2–1. Lower is cheaper; 0.4 looks the same. */
  quality?: number;
  /** Let dragging scrub the motion. */
  interactive?: boolean;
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
  scrub: SharedValue<number>;
};

const Orb = memo(function Orb({ index, color, w, h, r, speed, clock, scrub }: OrbProps) {
  // Each orb gets its own phase and slightly different frequencies.
  const phase = index * 2.399963; // golden angle keeps orbs spread out
  const fx = 0.11 + (index % 3) * 0.045;
  const fy = 0.09 + ((index + 1) % 3) * 0.05;

  const cx = useDerivedValue(() => {
    const t = (clock.value / 1000) * speed + scrub.value * 0.006;
    return w * (0.5 + 0.38 * Math.sin(t * fx + phase));
  });
  const cy = useDerivedValue(() => {
    const t = (clock.value / 1000) * speed + scrub.value * 0.006;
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
  quality = 0.4,
  interactive = true,
  background = "#05050d",
  style,
  children,
}: OrbsBackgroundProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const clock = useClock();
  const drag = useDragScrub({ axis: "y", enabled: interactive });
  const q = Math.min(Math.max(quality, 0.2), 1);
  const cw = box.w * q;
  const ch = box.h * q;
  const r = Math.min(cw, ch) * size;

  return (
    <View
      style={[styles.root, { backgroundColor: background }, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      {...drag.handlers}
    >
      {box.w > 0 ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: cw,
            height: ch,
            transform: [
              { translateX: (box.w - cw) / 2 },
              { translateY: (box.h - ch) / 2 },
              { scale: 1 / q },
            ],
          }}
        >
        <Canvas style={{ width: cw, height: ch }}>
          <Group
            layer={
              <Paint>
                <Blur blur={blur * q} />
              </Paint>
            }
          >
            {colors.map((c, i) => (
              <Orb
                key={i}
                index={i}
                color={c}
                w={cw}
                h={ch}
                r={r}
                speed={speed}
                clock={clock}
                scrub={drag.offset}
              />
            ))}
          </Group>
        </Canvas>
        </View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, overflow: "hidden" } });
