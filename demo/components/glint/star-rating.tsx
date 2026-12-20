import { memo, useCallback, type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Group, Path, Skia } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * StarRating — tap a star and it pops and bursts into sparks. Drag across the
 * row and the stars fill continuously under your finger, then settle on a whole
 * star (or a half with `allowHalf`) when you let go.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type StarRatingProps = {
  /** Controlled rating, 0 to `count`. */
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  count?: number;
  /** Star size in px. */
  size?: number;
  color?: string;
  emptyColor?: string;
  allowHalf?: boolean;
  /** Space between stars in px. */
  gap?: number;
  readOnly?: boolean;
  style?: StyleProp<ViewStyle>;
};

const SPARKS = 9;
const STAR_RATIO = 0.951; // half the width of a 5-point star, per unit of radius

type Wave = { key: number; from: number; to: number; seed: number };

type CellProps = {
  index: number;
  shown: SharedValue<number>;
  size: number;
  color: string;
  emptyColor: string;
  wave: Wave;
};

const Cell = memo(function Cell({ index, shown, size, color, emptyColor, wave }: CellProps) {
  const m = size * 0.8; // room around the star for the sparks
  const canvas = size + m * 2;
  const c = canvas / 2;
  const R = size / 2 - size * 0.06;
  const stroke = size * 0.12;

  const star = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? R : R * 0.48;
      if (i === 0) b.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
      else b.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
    }
    b.close();
    return b.detach();
  }, [R, c]);

  const burst = useSharedValue(1); // 1 = finished, nothing drawn
  const pop = useSharedValue(1);
  const seed = useSharedValue(0);

  useEffect(() => {
    if (wave.key === 0 || index < wave.from || index > wave.to) return;
    const delay = (index - wave.from) * 45;
    pop.value = withDelay(
      delay,
      withSequence(withTiming(1.28, { duration: 110, easing: Easing.out(Easing.quad) }), withSpring(1, { damping: 11, stiffness: 260 })),
    );
    if (index === wave.to) {
      seed.value = wave.seed;
      burst.value = 0;
      burst.value = withDelay(delay, withTiming(1, { duration: 650, easing: Easing.out(Easing.cubic) }));
    }
  }, [wave, index, burst, pop, seed]);

  const clip = useDerivedValue(() => {
    const f = Math.min(Math.max(shown.value - index, 0), 1);
    const left = c - R * STAR_RATIO - stroke / 2;
    const ext = R * STAR_RATIO * 2 + stroke;
    return Skia.XYWHRect(0, 0, f >= 0.999 ? canvas : left + ext * f, canvas);
  }, [index, c, R, stroke, canvas]);

  const sparks = useDerivedValue(() => {
    const t = burst.value;
    const e = 1 - (1 - t) * (1 - t) * (1 - t);
    const b = Skia.PathBuilder.Make();
    if (t >= 1) return b.detach();
    for (let k = 0; k < SPARKS; k++) {
      const ang = seed.value + (k * Math.PI * 2) / SPARKS;
      const inner = k % 2 === 1;
      const d = R * (inner ? 0.9 + 1.0 * e : 1.0 + 1.6 * e);
      const rad = size * (inner ? 0.045 : 0.065) * (1 - t);
      b.addCircle(c + Math.cos(ang) * d, c + Math.sin(ang) * d, rad);
    }
    return b.detach();
  }, [R, c, size]);
  const sparkOpacity = useDerivedValue(() => 1 - burst.value * burst.value);

  const scale = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));

  return (
    <Animated.View style={[{ width: size, height: size }, scale]} pointerEvents="none">
      <Canvas style={{ position: "absolute", left: -m, top: -m, width: canvas, height: canvas }} pointerEvents="none">
        <Path path={star} color={emptyColor} />
        <Path path={star} color={emptyColor} style="stroke" strokeWidth={stroke} strokeJoin="round" />
        <Group clip={clip}>
          <Path path={star} color={color} />
          <Path path={star} color={color} style="stroke" strokeWidth={stroke} strokeJoin="round" />
        </Group>
        <Path path={sparks} color={color} opacity={sparkOpacity} />
      </Canvas>
    </Animated.View>
  );
});

export function StarRating({
  value,
  defaultValue = 0,
  onChange,
  count = 5,
  size = 38,
  color = "#fbbf24",
  emptyColor = "#3f3f46",
  allowHalf = false,
  gap = 8,
  readOnly = false,
  style,
}: StarRatingProps) {
  const [inner, setInner] = useState(defaultValue);
  const rating = Math.min(Math.max(value ?? inner, 0), count);
  const shown = useSharedValue(rating);
  const dragging = useRef(false);
  const left = useRef(0);
  const raw = useRef(0);
  const lastX = useRef(0);
  const rowRef = useRef<ComponentRef<typeof View>>(null);
  const ratingRef = useRef(rating);
  ratingRef.current = rating;
  const [wave, setWave] = useState<Wave>({ key: 0, from: 0, to: -1, seed: 0 });

  useEffect(() => {
    if (dragging.current) return;
    shown.value = withTiming(rating, { duration: 180, easing: Easing.out(Easing.cubic) });
  }, [rating, shown]);

  const cell = size + gap;
  const rawFrom = useCallback(
    (pageX: number) => {
      const x = pageX - left.current;
      if (x <= 0) return 0;
      const i = Math.floor(x / cell);
      const off = x - i * cell;
      return Math.min(Math.max(i + Math.min(off / size, 1), 0), count);
    },
    [cell, size, count],
  );

  const quantize = useCallback(
    (r: number) => {
      if (r <= 0) return 0;
      const q = allowHalf ? Math.ceil(r * 2 - 1e-6) / 2 : Math.ceil(r - 1e-6);
      return Math.min(q, count);
    },
    [allowHalf, count],
  );

  const commit = useCallback(
    (q: number) => {
      const prev = ratingRef.current;
      if (value === undefined) setInner(q);
      if (q !== prev) onChange?.(q);
      shown.value = withTiming(q, { duration: 160, easing: Easing.out(Easing.cubic) });
      if (q > 0) {
        const to = Math.ceil(q) - 1;
        const from = q > prev ? Math.min(Math.ceil(prev), to) : to;
        setWave((w) => ({ key: w.key + 1, from, to, seed: Math.random() * Math.PI * 2 }));
      }
    },
    [value, onChange, shown],
  );

  const onStart = (e: GestureResponderEvent) => {
    if (readOnly) return;
    dragging.current = true;
    const px = e.nativeEvent.pageX;
    lastX.current = px;
    raw.current = rawFrom(px);
    shown.value = raw.current;
    // Re-measure the row's window position; refine the first sample once known.
    rowRef.current?.measureInWindow((x) => {
      left.current = x;
      if (dragging.current) {
        raw.current = rawFrom(lastX.current);
        shown.value = raw.current;
      }
    });
  };
  const onMove = (e: GestureResponderEvent) => {
    if (!dragging.current) return;
    lastX.current = e.nativeEvent.pageX;
    raw.current = rawFrom(lastX.current);
    shown.value = raw.current;
  };
  const onEnd = () => {
    if (!dragging.current) return;
    dragging.current = false;
    commit(quantize(raw.current));
  };
  const onCancel = () => {
    dragging.current = false;
    shown.value = withTiming(ratingRef.current, { duration: 160 });
  };

  const step = allowHalf ? 0.5 : 1;
  return (
    <View
      ref={rowRef}
      style={[styles.row, { gap }, style]}
      onLayout={() => rowRef.current?.measureInWindow((x) => (left.current = x))}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onCancel}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Rating"
      accessibilityValue={{ min: 0, max: count, now: rating }}
      accessibilityActions={readOnly ? [] : [{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "increment") commit(Math.min(rating + step, count));
        else if (e.nativeEvent.actionName === "decrement") commit(Math.max(rating - step, 0));
      }}
    >
      {Array.from({ length: count }, (_, i) => (
        <Cell key={i} index={i} shown={shown} size={size} color={color} emptyColor={emptyColor} wave={wave} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 6 },
});
