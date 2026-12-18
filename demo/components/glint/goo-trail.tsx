import { memo, useState } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  Blur,
  Canvas,
  Circle,
  ColorMatrix,
  Group,
  Paint,
} from "@shopify/react-native-skia";
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

/**
 * GooTrail — a gooey blob follows your finger and stretches behind it like
 * liquid. A chain of circles eased toward each other, blurred and thresholded
 * (the classic "metaball" trick) on the GPU.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type GooTrailProps = {
  children?: React.ReactNode;
  color?: string;
  /** Number of circles in the chain. */
  count?: number;
  /** Radius of the head circle, in px. */
  size?: number;
  /** 0–1: how quickly the trail catches up (higher = tighter). */
  tightness?: number;
  style?: StyleProp<ViewStyle>;
};

// Blur the circles, then snap the alpha channel: soft edges fuse into liquid.
const GOO = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 18, -7];

type DotProps = {
  index: number;
  count: number;
  size: number;
  color: string;
  pos: SharedValue<{ x: number; y: number }[]>;
  grow: SharedValue<number>;
};

const Dot = memo(function Dot({ index, count, size, color, pos, grow }: DotProps) {
  const cx = useDerivedValue(() => pos.value[index].x);
  const cy = useDerivedValue(() => pos.value[index].y);
  const r = useDerivedValue(() => size * (1 - (index / count) * 0.65) * grow.value);
  return <Circle cx={cx} cy={cy} r={r} color={color} />;
});

export function GooTrail({
  children,
  color = "#8b5cf6",
  count = 14,
  size = 22,
  tightness = 0.5,
  style,
}: GooTrailProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const target = useSharedValue({ x: -200, y: -200 });
  const grow = useSharedValue(0);
  const pos = useSharedValue(Array.from({ length: count }, () => ({ x: -200, y: -200 })));

  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    const head = 1 - Math.exp(-dt * 30);
    const tail = 1 - Math.exp(-dt * (10 + tightness * 24));
    const prev = pos.value;
    const next = new Array(prev.length);
    for (let i = 0; i < prev.length; i++) {
      const goal = i === 0 ? target.value : next[i - 1];
      const k = i === 0 ? head : tail;
      next[i] = {
        x: prev[i].x + (goal.x - prev[i].x) * k,
        y: prev[i].y + (goal.y - prev[i].y) * k,
      };
    }
    pos.value = next;
  });

  const down = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    target.value = { x, y };
    // Spawn the whole chain at the finger so it doesn't fly in from nowhere.
    pos.value = pos.value.map(() => ({ x, y }));
    grow.value = withTiming(1, { duration: 200 });
  };
  const move = (e: GestureResponderEvent) => {
    target.value = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
  };
  const up = () => {
    grow.value = withTiming(0, { duration: 450 });
  };

  return (
    <View
      style={[styles.root, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onTouchStart={down}
      onTouchMove={move}
      onTouchEnd={up}
      onTouchCancel={up}
    >
      {children}
      {box.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Group
            layer={
              <Paint>
                <Blur blur={Math.max(size * 0.55, 6)} />
                <ColorMatrix matrix={GOO} />
              </Paint>
            }
          >
            {Array.from({ length: count }, (_, i) => (
              <Dot key={i} index={i} count={count} size={size} color={color} pos={pos} grow={grow} />
            ))}
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, overflow: "hidden" } });
