import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";

/**
 * MorphTabBar — a bottom tab bar where the active bubble stretches like goo
 * toward the tapped tab (leading edge first), then squashes into place and
 * settles without wobble.
 *
 * Dependencies: react-native-reanimated
 */

export type MorphTab = {
  key: string;
  label: string;
  /** A string (emoji / glyph) or any element. */
  icon: ReactNode;
};

export type MorphTabBarProps = {
  tabs?: readonly MorphTab[];
  value?: string;
  defaultValue?: string;
  onChange?: (key: string) => void;
  colors?: { background?: string; bubble?: string; icon?: string; activeIcon?: string };
  height?: number;
  style?: StyleProp<ViewStyle>;
};

const DEFAULT_TABS: MorphTab[] = [
  { key: "home", label: "Home", icon: "⌂" },
  { key: "search", label: "Search", icon: "⌕" },
  { key: "saved", label: "Saved", icon: "♡" },
  { key: "me", label: "Me", icon: "☺" },
];

const PAD = 6;
const LEAD = { stiffness: 420, damping: 32, mass: 0.8, overshootClamping: true };
const TRAIL = { stiffness: 160, damping: 26, mass: 0.9, overshootClamping: true };

type ItemProps = {
  tab: MorphTab;
  index: number;
  slotW: number;
  l: SharedValue<number>;
  r: SharedValue<number>;
  from: string;
  to: string;
  onPress: () => void;
};

function Item({ tab, index, slotW, l, r, from, to, onPress }: ItemProps) {
  const near = (center: number) => {
    "worklet";
    return Math.min(Math.max(1 - Math.abs(center - (PAD + index * slotW + slotW / 2)) / Math.max(slotW, 1), 0), 1);
  };
  const color = useAnimatedStyle(() => ({
    color: interpolateColor(near((l.value + r.value) / 2), [0, 1], [from, to]),
  }));
  const lift = useAnimatedStyle(() => ({
    transform: [{ translateY: -3 * near((l.value + r.value) / 2) }],
  }));
  return (
    <Pressable style={styles.item} onPress={onPress}>
      <Animated.View style={[styles.itemInner, lift]}>
        {typeof tab.icon === "string" ? (
          <Animated.Text style={[styles.icon, color]}>{tab.icon}</Animated.Text>
        ) : (
          tab.icon
        )}
        <Animated.Text style={[styles.label, color]} numberOfLines={1}>
          {tab.label}
        </Animated.Text>
      </Animated.View>
    </Pressable>
  );
}

export function MorphTabBar({
  tabs = DEFAULT_TABS,
  value,
  defaultValue,
  onChange,
  colors,
  height = 68,
  style,
}: MorphTabBarProps) {
  const [inner, setInner] = useState(defaultValue ?? tabs[0]?.key ?? "");
  const current = value ?? inner;
  const idx = Math.max(tabs.findIndex((t) => t.key === current), 0);
  const [w, setW] = useState(0);
  const slotW = tabs.length > 0 ? (w - PAD * 2) / tabs.length : 0;
  const bubbleW = Math.min(Math.max(slotW - 10, 0), 72);

  const l = useSharedValue(0);
  const r = useSharedValue(0);
  const ready = useRef(false);

  useEffect(() => {
    if (slotW <= 0) return;
    const center = PAD + idx * slotW + slotW / 2;
    const tl = center - bubbleW / 2;
    const tr = center + bubbleW / 2;
    if (!ready.current) {
      ready.current = true;
      l.value = tl;
      r.value = tr;
      return;
    }
    const right = tr > r.value;
    l.value = withSpring(tl, right ? TRAIL : LEAD);
    r.value = withSpring(tr, right ? LEAD : TRAIL);
  }, [idx, slotW, bubbleW, l, r]);

  const bubble = useAnimatedStyle(() => {
    const stretch = Math.min(Math.max(r.value - l.value - bubbleW, 0) / Math.max(slotW, 1), 1);
    return {
      left: l.value,
      width: Math.max(r.value - l.value, 0),
      transform: [{ scaleY: 1 - stretch * 0.22 }],
    };
  });

  const pick = (key: string) => {
    if (value === undefined) setInner(key);
    if (key !== current) onChange?.(key);
  };

  const c = {
    background: colors?.background ?? "#18181b",
    bubble: colors?.bubble ?? "#a78bfa",
    icon: colors?.icon ?? "#a1a1aa",
    activeIcon: colors?.activeIcon ?? "#09090b",
  };

  return (
    <View
      style={[styles.bar, { height, backgroundColor: c.background, borderRadius: height / 2 }, style]}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.bubble,
          { top: 7, bottom: 7, borderRadius: (height - 14) / 2, backgroundColor: c.bubble },
          bubble,
        ]}
      />
      <View style={[StyleSheet.absoluteFill, styles.row]}>
        {tabs.map((t, i) => (
          <Item
            key={t.key}
            tab={t}
            index={i}
            slotW={slotW}
            l={l}
            r={r}
            from={c.icon}
            to={c.activeIcon}
            onPress={() => pick(t.key)}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { minWidth: 240, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.16)" },
  bubble: { position: "absolute" },
  row: { flexDirection: "row", paddingHorizontal: PAD },
  item: { flex: 1, alignItems: "center", justifyContent: "center" },
  itemInner: { alignItems: "center", justifyContent: "center", gap: 1 },
  icon: { fontSize: 22, lineHeight: 26 },
  label: { fontSize: 10, fontWeight: "600" },
});
