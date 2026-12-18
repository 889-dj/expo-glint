import { memo, useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, Line, vec } from "@shopify/react-native-skia";
import {
  Easing,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

/**
 * ClickSpark — wrap anything; every tap sends a little burst of sparks out
 * from the touch point. Children and their own touches work as normal.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type ClickSparkProps = {
  children?: React.ReactNode;
  color?: string;
  /** Number of sparks per tap. */
  count?: number;
  /** Spark length in px. */
  size?: number;
  /** How far the sparks travel, in px. */
  radius?: number;
  strokeWidth?: number;
  /** Burst duration in ms. */
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

type Burst = { id: number; x: number; y: number };

type SparkProps = {
  angle: number;
  x: number;
  y: number;
  radius: number;
  size: number;
  color: string;
  strokeWidth: number;
  progress: SharedValue<number>;
};

const Spark = memo(function Spark({ angle, x, y, radius, size, color, strokeWidth, progress }: SparkProps) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);

  const p1 = useDerivedValue(() => {
    const inner = radius * progress.value;
    return vec(x + dx * inner, y + dy * inner);
  });
  const p2 = useDerivedValue(() => {
    const inner = radius * progress.value;
    const len = size * (1 - progress.value);
    return vec(x + dx * (inner + len), y + dy * (inner + len));
  });
  const opacity = useDerivedValue(() => 1 - progress.value * progress.value);

  return <Line p1={p1} p2={p2} color={color} strokeWidth={strokeWidth} strokeCap="round" opacity={opacity} />;
});

type BurstViewProps = Omit<SparkProps, "angle" | "progress"> & {
  count: number;
  duration: number;
  onDone: () => void;
};

const BurstView = memo(function BurstView({ count, duration, onDone, ...rest }: BurstViewProps) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(1, { duration, easing: Easing.out(Easing.cubic) });
    const t = setTimeout(onDone, duration + 50);
    return () => clearTimeout(t);
  }, [duration, onDone, progress]);

  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Spark key={i} angle={(i / count) * Math.PI * 2} progress={progress} {...rest} />
      ))}
    </>
  );
});

export function ClickSpark({
  children,
  color = "#fbbf24",
  count = 8,
  size = 14,
  radius = 34,
  strokeWidth = 2.5,
  duration = 480,
  style,
}: ClickSparkProps) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const nextId = useRef(0);
  const [size2, setSize2] = useState({ w: 0, h: 0 });

  const remove = useCallback((id: number) => setBursts((b) => b.filter((x) => x.id !== id)), []);

  const onTouchStart = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    ref.current?.measureInWindow((wx, wy) => {
      const id = nextId.current++;
      setBursts((b) => [...b.slice(-5), { id, x: pageX - wx, y: pageY - wy }]);
    });
  };

  return (
    <View
      ref={ref}
      collapsable={false}
      style={[{ flex: 1 }, style]}
      onLayout={(e) => setSize2({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onTouchStart={onTouchStart}
    >
      {children}
      {size2.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          {bursts.map((b) => (
            <BurstView
              key={b.id}
              x={b.x}
              y={b.y}
              count={count}
              radius={radius}
              size={size}
              color={color}
              strokeWidth={strokeWidth}
              duration={duration}
              onDone={() => remove(b.id)}
            />
          ))}
        </Canvas>
      ) : null}
    </View>
  );
}
