import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";

/**
 * SquishySegment — a segmented control whose thumb stretches toward the next
 * segment (leading edge first, trailing edge catching up) then squashes back
 * into place. Springs are clamped, so it settles with no wobble.
 *
 * Dependencies: react-native-reanimated
 */

export type SquishyOption = string | { value: string; label: string };

export type SquishySegmentProps = {
  options?: readonly SquishyOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  colors?: { track?: string; thumb?: string; text?: string; activeText?: string };
  /** Fixed width in px. Omit to fill the parent. */
  width?: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
};

const PAD = 4;
const LEAD = { stiffness: 460, damping: 34, mass: 0.8, overshootClamping: true };
const TRAIL = { stiffness: 190, damping: 28, mass: 0.9, overshootClamping: true };
const DEFAULT_OPTIONS = ["Day", "Week", "Month", "Year"];

const norm = (o: SquishyOption) => (typeof o === "string" ? { value: o, label: o } : o);

type LabelProps = {
  label: string;
  index: number;
  segW: number;
  l: SharedValue<number>;
  r: SharedValue<number>;
  from: string;
  to: string;
  onPress: () => void;
};

function Segment({ label, index, segW, l, r, from, to, onPress }: LabelProps) {
  const style = useAnimatedStyle(() => {
    const center = (l.value + r.value) / 2;
    const near = Math.min(Math.max(1 - Math.abs(center - (PAD + index * segW + segW / 2)) / Math.max(segW, 1), 0), 1);
    return { color: interpolateColor(near, [0, 1], [from, to]) };
  });
  return (
    <Pressable style={styles.seg} onPress={onPress}>
      <Animated.Text style={[styles.label, style]} numberOfLines={1}>
        {label}
      </Animated.Text>
    </Pressable>
  );
}

export function SquishySegment({
  options = DEFAULT_OPTIONS,
  value,
  defaultValue,
  onChange,
  colors,
  width,
  height = 44,
  style,
}: SquishySegmentProps) {
  const opts = options.map(norm);
  const [inner, setInner] = useState(defaultValue ?? opts[0]?.value ?? "");
  const current = value ?? inner;
  const idx = Math.max(opts.findIndex((o) => o.value === current), 0);
  const [w, setW] = useState(width ?? 0);
  const segW = opts.length > 0 ? (w - PAD * 2) / opts.length : 0;

  const l = useSharedValue(0);
  const r = useSharedValue(0);
  const ready = useRef(false);

  useEffect(() => {
    if (segW <= 0) return;
    const tl = PAD + idx * segW;
    const tr = tl + segW;
    if (!ready.current) {
      ready.current = true;
      l.value = tl;
      r.value = tr;
      return;
    }
    const right = tr > r.value;
    l.value = withSpring(tl, right ? TRAIL : LEAD);
    r.value = withSpring(tr, right ? LEAD : TRAIL);
  }, [idx, segW, l, r]);

  const thumb = useAnimatedStyle(() => {
    const extra = Math.max(r.value - l.value - segW, 0);
    const squash = Math.min(extra / Math.max(segW, 1), 1);
    return {
      left: l.value,
      width: Math.max(r.value - l.value, 0),
      transform: [{ scaleY: 1 - squash * 0.16 }, { scaleX: 1 }],
    };
  });

  const pick = (v: string) => {
    if (value === undefined) setInner(v);
    if (v !== current) onChange?.(v);
  };

  const c = {
    track: colors?.track ?? "#18181b",
    thumb: colors?.thumb ?? "#fafafa",
    text: colors?.text ?? "#a1a1aa",
    activeText: colors?.activeText ?? "#09090b",
  };

  return (
    <View
      style={[styles.track, { height, backgroundColor: c.track }, width != null ? { width } : null, style]}
      onLayout={(e) => width == null && setW(e.nativeEvent.layout.width)}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.thumb, { top: PAD, bottom: PAD, borderRadius: (height - PAD * 2) / 2, backgroundColor: c.thumb }, thumb]}
      />
      <View style={[StyleSheet.absoluteFill, styles.row]}>
        {opts.map((o, i) => (
          <Segment
            key={o.value}
            label={o.label}
            index={i}
            segW={segW}
            l={l}
            r={r}
            from={c.text}
            to={c.activeText}
            onPress={() => pick(o.value)}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { minWidth: 200, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.18)" },
  thumb: { position: "absolute" },
  row: { flexDirection: "row", paddingHorizontal: PAD },
  seg: { flex: 1, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 14, fontWeight: "600" },
});
