import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import {
  Blur,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Oval,
  Path,
  Skia,
  vec,
} from "@shopify/react-native-skia";

/**
 * MorphTabBar — a liquid-notch bottom navigation bar. The bar is one Skia path
 * silhouette with a perfectly circular notch that hugs an accent bubble, which
 * floats in it and carries the active icon. Tap a tab and the bubble hops along
 * an arc, the notch trails behind it joined by a gooey droplet bridge, then
 * settles with clamped springs (no wobble). Or grab the bubble and slide it
 * along the bar: the notch stays locked around it, and on release it snaps to
 * the nearest tab (a quick flick carries it further).
 *
 * Icons: pass a built-in icon name ("home" | "search" | "heart" | "user" |
 * "bell" | "chat" | "plus") for a crisp drawn vector icon. Any other string is
 * rendered as a text glyph, and any element is rendered as-is.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type MorphTabIconName = "home" | "search" | "heart" | "user" | "bell" | "chat" | "plus";

export type MorphTab = {
  key: string;
  label: string;
  /** A built-in icon name, a text glyph, or any element. */
  icon: ReactNode | MorphTabIconName;
};

export type MorphTabBarProps = {
  tabs?: readonly MorphTab[];
  value?: string;
  defaultValue?: string;
  onChange?: (key: string) => void;
  colors?: { background?: string; bubble?: string; icon?: string; activeIcon?: string };
  /** Height of the bar itself (the bubble floats above it). */
  height?: number;
  style?: StyleProp<ViewStyle>;
};

const DEFAULT_TABS: MorphTab[] = [
  { key: "home", label: "Home", icon: "home" },
  { key: "search", label: "Search", icon: "search" },
  { key: "saved", label: "Saved", icon: "heart" },
  { key: "me", label: "Profile", icon: "user" },
];

// Icons drawn on a 24x24 grid, stroked.
const ICON_PATHS: Record<MorphTabIconName, string> = {
  home: "M3 11 L12 3.5 L21 11 M5.5 9.5 V20 H10 V14 H14 V20 H18.5 V9.5",
  search: "M17.5 11 A6.5 6.5 0 1 1 4.5 11 A6.5 6.5 0 1 1 17.5 11 Z M16 16 L21 21",
  heart:
    "M12 20 C5 14.5 3 11.5 3 8.5 A4.5 4.5 0 0 1 12 6.5 A4.5 4.5 0 0 1 21 8.5 C21 11.5 19 14.5 12 20 Z",
  user: "M16 8 A4 4 0 1 1 8 8 A4 4 0 1 1 16 8 Z M4.5 21 C4.5 16.5 8 14.5 12 14.5 C16 14.5 19.5 16.5 19.5 21",
  bell: "M6 17 V11 A6 6 0 0 1 18 11 V17 L19.5 18.5 H4.5 Z M10 21.5 H14",
  chat: "M4 5 H20 V16 H11 L6 20 V16 H4 Z",
  plus: "M12 5 V19 M5 12 H19",
};

const isIconName = (v: unknown): v is MorphTabIconName =>
  typeof v === "string" && v in ICON_PATHS;

const OVER = 40; // room above the bar for the floating bubble
const PAD_X = 20; // also the bar corner radius
const BUBBLE = 46;
const ICON = 22;
const GAP = 7; // ring of bar-free space around the bubble
const NOTCH_R = BUBBLE / 2 + GAP; // the circular notch
const FILLET = 7; // soft shoulders where the bar meets the notch
const ICON_Y = 25; // icon centre, below the bar top
const BUBBLE_Y = -3; // bubble centre, below the bar top (so it overlaps the edge)

// The notch trails the bubble a little, which opens the gooey bridge.
const TRAIL = { stiffness: 150, damping: 26, mass: 0.9, overshootClamping: true };
const BUBBLE_SPRING = { stiffness: 340, damping: 30, mass: 0.8, overshootClamping: true };
const POP = { stiffness: 380, damping: 28, mass: 0.7, overshootClamping: true };

/* ---------------------------------------------------------------- icons -- */

type NavIconProps = {
  name: MorphTabIconName;
  index: number;
  cx: number;
  top: number;
  slotW: number;
  bx: SharedValue<number>;
  by: SharedValue<number>;
  pop: SharedValue<number>;
  pressIdx: SharedValue<number>;
  pressK: SharedValue<number>;
  idleColor: string;
  activeColor: string;
};

function NavIcon({
  name, index, cx, top, slotW, bx, by, pop, pressIdx, pressK, idleColor, activeColor,
}: NavIconProps) {
  const path = useMemo(() => Skia.Path.MakeFromSVGString(ICON_PATHS[name])!, [name]);
  const k = ICON / 24;

  const near = useDerivedValue(() =>
    Math.min(Math.max(1 - Math.abs(bx.value - cx) / (slotW * 0.5), 0), 1),
  );
  const idleOpacity = useDerivedValue(() => 1 - near.value);
  const idleT = useDerivedValue(() => {
    const press = pressIdx.value === index ? pressK.value : 0;
    const s = k * (1 - 0.14 * press);
    return [{ translateX: cx }, { translateY: top + ICON_Y }, { scale: s }, { translateX: -12 }, { translateY: -12 }];
  });
  const activeT = useDerivedValue(() => {
    const press = pressIdx.value === index ? pressK.value : 0;
    const s = k * pop.value * (1 - 0.1 * press);
    return [{ translateX: bx.value }, { translateY: by.value }, { scale: s }, { translateX: -12 }, { translateY: -12 }];
  });

  return (
    <>
      <Group opacity={idleOpacity} transform={idleT}>
        <Path path={path} style="stroke" strokeWidth={2} strokeCap="round" strokeJoin="round" color={idleColor} />
      </Group>
      <Group opacity={near} transform={activeT}>
        <Path path={path} style="stroke" strokeWidth={2.2} strokeCap="round" strokeJoin="round" color={activeColor} />
      </Group>
    </>
  );
}

/* ----------------------------------------------------------------- slot -- */

type SlotProps = {
  tab: MorphTab;
  index: number;
  cx: number;
  slotW: number;
  bx: SharedValue<number>;
  pressIdx: SharedValue<number>;
  pressK: SharedValue<number>;
  idleColor: string;
  activeColor: string;
  onPress: () => void;
};

function Slot({ tab, index, cx, slotW, bx, pressIdx, pressK, idleColor, activeColor, onPress }: SlotProps) {
  const near = useDerivedValue(() =>
    Math.min(Math.max(1 - Math.abs(bx.value - cx) / (slotW * 0.5), 0), 1),
  );
  const label = useAnimatedStyle(() => ({
    color: interpolateColor(near.value, [0, 1], [idleColor, activeColor]),
    transform: [{ scale: 1 - 0.1 * (pressIdx.value === index ? pressK.value : 0) }],
  }));
  const custom = useAnimatedStyle(() => ({
    opacity: 1 - near.value,
    transform: [{ scale: 1 - 0.14 * (pressIdx.value === index ? pressK.value : 0) }],
  }));
  const drawn = isIconName(tab.icon);

  return (
    <Pressable
      style={styles.slot}
      onPress={onPress}
      onPressIn={() => {
        pressIdx.value = index;
        pressK.value = withTiming(1, { duration: 80 });
      }}
      onPressOut={() => {
        pressK.value = withTiming(0, { duration: 160 });
      }}
    >
      <View style={styles.iconBox}>
        {drawn ? null : (
          <Animated.View style={custom}>
            {typeof tab.icon === "string" ? (
              <Animated.Text style={[styles.glyph, { color: idleColor }]}>{tab.icon}</Animated.Text>
            ) : (
              (tab.icon as ReactNode)
            )}
          </Animated.View>
        )}
      </View>
      <Animated.Text style={[styles.label, label]} numberOfLines={1}>
        {tab.label}
      </Animated.Text>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ bar -- */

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
  const n = Math.max(tabs.length, 1);
  const slotW = (w - PAD_X * 2) / n;
  const T = OVER; // bar top inside the canvas
  const H = height;

  const nx = useSharedValue(0); // notch centre
  const bx = useSharedValue(0); // bubble centre
  const lift = useSharedValue(0); // 1 while the bubble is held
  const pop = useSharedValue(1);
  const pressIdx = useSharedValue(-1);
  const pressK = useSharedValue(0);
  const breathe = useSharedValue(0);
  const ready = useRef(false);
  const lastIdx = useRef(idx);
  const dragging = useRef(false);
  const suppress = useRef(false); // a drag must not also count as a tap
  const drag = useRef({ active: false, moved: false, sx: 0, sbx: 0, lx: 0, lt: 0, vx: 0 });

  useEffect(() => {
    breathe.value = withRepeat(withTiming(1, { duration: 1900 }), -1, true);
  }, [breathe]);

  useEffect(() => {
    if (slotW <= 0) return;
    const c = PAD_X + idx * slotW + slotW / 2;
    if (!ready.current) {
      ready.current = true;
      nx.value = c;
      bx.value = c;
      return;
    }
    if (dragging.current) return;
    bx.value = withSpring(c, BUBBLE_SPRING);
    nx.value = withSpring(c, TRAIL);
    if (lastIdx.current !== idx) {
      pop.value = 0.72;
      pop.value = withDelay(110, withSpring(1, POP));
    }
    lastIdx.current = idx;
  }, [idx, slotW, nx, bx, pop]);

  // 0 at rest, ~1 mid-flight.
  const stretch = useDerivedValue(() =>
    Math.min((Math.abs(bx.value - nx.value) / Math.max(slotW, 1)) * 1.2, 1),
  );
  const by = useDerivedValue(() => T + BUBBLE_Y - 11 * stretch.value - 5 * lift.value);

  const barPath = useDerivedValue(() => {
    const rad = PAD_X;
    const cx = nx.value;
    const cy = T + BUBBLE_Y;
    const dy = T - cy; // the circle's centre sits a hair above the bar's top edge
    const hw = Math.sqrt(Math.max(NOTCH_R * NOTCH_R - dy * dy, 1));
    const f = Math.min(FILLET, Math.max(cx - hw - rad, 0), Math.max(w - rad - (cx + hw), 0));
    const a0 = Math.atan2(dy, -hw) - f / NOTCH_R; // left shoulder, a little way down the circle
    const a1 = Math.atan2(dy, hw) + f / NOTCH_R; // right shoulder
    const k = 0.5523 * rad;
    const b = Skia.PathBuilder.Make();
    b.moveTo(rad, T);
    b.lineTo(cx - hw - f, T);
    b.quadTo(cx - hw, T, cx + NOTCH_R * Math.cos(a0), cy + NOTCH_R * Math.sin(a0));
    const steps = 40;
    for (let i = 1; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps; // sweeps through the bottom of the circle
      b.lineTo(cx + NOTCH_R * Math.cos(a), cy + NOTCH_R * Math.sin(a));
    }
    b.quadTo(cx + hw, T, cx + hw + f, T);
    b.lineTo(w - rad, T);
    b.cubicTo(w - rad + k, T, w, T + rad - k, w, T + rad);
    b.lineTo(w, T + H - rad);
    b.cubicTo(w, T + H - rad + k, w - rad + k, T + H, w - rad, T + H);
    b.lineTo(rad, T + H);
    b.cubicTo(rad - k, T + H, 0, T + H - rad + k, 0, T + H - rad);
    b.lineTo(0, T + rad);
    b.cubicTo(0, T + rad - k, rad - k, T, rad, T);
    b.close();
    return b.build();
  });

  // Gooey neck between the (leading) bubble and the (lagging) notch.
  const sep = useDerivedValue(() => bx.value - nx.value);
  const neck = useDerivedValue(() => {
    const nxv = nx.value;
    const ny = T + BUBBLE_Y;
    const dx = nxv - bx.value;
    const dy = ny - by.value;
    const len = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
    const px = -dy / len;
    const py = dx / len;
    const wb = 5 + 6 * stretch.value; // wide at the bubble...
    const wd = 1.5 + 2 * stretch.value; // ...thin at the droplet
    const b = Skia.PathBuilder.Make();
    b.moveTo(bx.value + px * wb, by.value + py * wb);
    b.lineTo(nxv + px * wd, ny + py * wd);
    b.lineTo(nxv - px * wd, ny - py * wd);
    b.lineTo(bx.value - px * wb, by.value - py * wb);
    b.close();
    return b.build();
  });
  const neckOpacity = useDerivedValue(() => Math.min(Math.abs(sep.value) / 8, 1));
  const dropR = useDerivedValue(() => 2.5 + 3.5 * stretch.value);

  const glowOpacity = useDerivedValue(() => 0.3 + 0.22 * breathe.value);
  const glowR = useDerivedValue(() => BUBBLE / 2 + 3 + 2 * breathe.value);
  const bubbleT = useDerivedValue(() => [
    { translateX: bx.value },
    { translateY: by.value },
    { scaleX: (1 + 0.07 * stretch.value) * (1 + 0.06 * lift.value) },
    { scaleY: (1 - 0.05 * stretch.value) * (1 + 0.06 * lift.value) },
    { translateX: -bx.value },
    { translateY: -by.value },
  ]);
  const bubbleGradStart = useDerivedValue(() => vec(bx.value, by.value - BUBBLE / 2));
  const bubbleGradEnd = useDerivedValue(() => vec(bx.value, by.value + BUBBLE / 2));
  const glossRect = useDerivedValue(() => ({
    x: bx.value - 12,
    y: by.value - BUBBLE / 2 + 4,
    width: 24,
    height: 12,
  }));

  const pick = (key: string) => {
    if (value === undefined) setInner(key);
    if (key !== current) onChange?.(key);
  };

  const first = PAD_X + slotW / 2;
  const last = PAD_X + (n - 1) * slotW + slotW / 2;

  const onTouchStart = (e: GestureResponderEvent) => {
    const d = drag.current;
    d.active = true;
    d.moved = false;
    suppress.current = false;
    d.sx = e.nativeEvent.pageX;
    d.lx = d.sx;
    d.lt = Date.now();
    d.vx = 0;
    d.sbx = bx.value;
  };
  const onTouchMove = (e: GestureResponderEvent) => {
    const d = drag.current;
    if (!d.active || slotW <= 0) return;
    const x = e.nativeEvent.pageX;
    if (!d.moved) {
      if (Math.abs(x - d.sx) < 8) return;
      d.moved = true;
      dragging.current = true;
      suppress.current = true;
      lift.value = withTiming(1, { duration: 120 });
    }
    const now = Date.now();
    d.vx = (x - d.lx) / Math.max(1, now - d.lt);
    d.lx = x;
    d.lt = now;
    const v = Math.min(Math.max(d.sbx + (x - d.sx), first), last);
    bx.value = v; // the notch stays locked around the bubble while it is held
    nx.value = v;
  };
  const onTouchEnd = () => {
    const d = drag.current;
    if (!d.active) return;
    d.active = false;
    if (!d.moved || slotW <= 0) return;
    dragging.current = false;
    lift.value = withTiming(0, { duration: 200 });
    const proj = Math.min(Math.max(bx.value + d.vx * 140, first), last);
    const i = Math.min(Math.max(Math.round((proj - first) / slotW), 0), n - 1);
    const target = first + i * slotW;
    bx.value = withSpring(target, BUBBLE_SPRING);
    nx.value = withSpring(target, TRAIL);
    const key = tabs[i]?.key;
    if (key !== undefined) {
      if (i !== lastIdx.current) {
        pop.value = 0.72;
        pop.value = withDelay(110, withSpring(1, POP));
        lastIdx.current = i;
      }
      pick(key);
    }
  };

  const c = {
    background: colors?.background ?? "#17171d",
    bubble: colors?.bubble ?? "#a78bfa",
    icon: colors?.icon ?? "#8d8d99",
    activeIcon: colors?.activeIcon ?? "#ffffff",
  };

  const barGradEnd = useMemo(() => vec(0, T + H), [T, H]);
  const barGradStart = useMemo(() => vec(0, T), [T]);

  return (
    <View
      style={StyleSheet.flatten([styles.root, { height: H + OVER }, style])}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
    >
      {w > 0 && slotW > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path path={barPath}>
            <LinearGradient start={barGradStart} end={barGradEnd} colors={[lighten(c.background), c.background]} />
          </Path>
          <Path path={barPath} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.1)" />

          {/* bridge + droplet */}
          <Group opacity={neckOpacity}>
            <Path path={neck} color={c.bubble} />
            <Circle cx={nx} cy={T + BUBBLE_Y} r={dropR} color={c.bubble} />
          </Group>

          {/* bubble */}
          <Group transform={bubbleT}>
            <Circle cx={bx} cy={by} r={glowR} color={c.bubble} opacity={glowOpacity}>
              <Blur blur={9} />
            </Circle>
            <Circle cx={bx} cy={by} r={BUBBLE / 2} color={c.bubble}>
              <LinearGradient start={bubbleGradStart} end={bubbleGradEnd} colors={[lighten(c.bubble, 0.28), c.bubble]} />
            </Circle>
            <Oval rect={glossRect} color="rgba(255,255,255,0.3)">
              <Blur blur={2.5} />
            </Oval>
          </Group>

          {tabs.map((t, i) =>
            isIconName(t.icon) ? (
              <NavIcon
                key={t.key}
                name={t.icon}
                index={i}
                cx={PAD_X + i * slotW + slotW / 2}
                top={T}
                slotW={slotW}
                bx={bx}
                by={by}
                pop={pop}
                pressIdx={pressIdx}
                pressK={pressK}
                idleColor={c.icon}
                activeColor={c.activeIcon}
              />
            ) : null,
          )}
        </Canvas>
      ) : null}

      {/* non-drawn icons riding in the bubble */}
      {w > 0 && slotW > 0
        ? tabs.map((t, i) =>
            isIconName(t.icon) ? null : (
              <BubbleCustom key={t.key} cx={PAD_X + i * slotW + slotW / 2} slotW={slotW} bx={bx} by={by} pop={pop} color={c.activeIcon}>
                {t.icon}
              </BubbleCustom>
            ),
          )
        : null}

      <View style={[styles.row, { top: OVER, height: H }]}>
        {tabs.map((t, i) => (
          <Slot
            key={t.key}
            tab={t}
            index={i}
            cx={PAD_X + i * slotW + slotW / 2}
            slotW={slotW}
            bx={bx}
            pressIdx={pressIdx}
            pressK={pressK}
            idleColor={c.icon}
            activeColor={c.activeIcon}
            onPress={() => {
              if (!suppress.current) pick(t.key);
            }}
          />
        ))}
      </View>
    </View>
  );
}

function BubbleCustom({
  cx, slotW, bx, by, pop, color, children,
}: {
  cx: number;
  slotW: number;
  bx: SharedValue<number>;
  by: SharedValue<number>;
  pop: SharedValue<number>;
  color: string;
  children: ReactNode;
}) {
  const st = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(1 - Math.abs(bx.value - cx) / (slotW * 0.5), 0), 1),
    left: bx.value - BUBBLE / 2,
    top: by.value - BUBBLE / 2,
    transform: [{ scale: pop.value }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[styles.bubbleCustom, st]}>
      {typeof children === "string" ? (
        <Animated.Text style={[styles.glyph, { color }]}>{children}</Animated.Text>
      ) : (
        children
      )}
    </Animated.View>
  );
}

/** Mix a #rrggbb colour toward white (falls back to the input otherwise). */
function lighten(hex: string, amount = 0.06): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.round(v + (255 - v) * amount);
  const rr = ch((n >> 16) & 255);
  const gg = ch((n >> 8) & 255);
  const bb = ch(n & 255);
  return `rgb(${rr},${gg},${bb})`;
}

const styles = StyleSheet.create({
  root: { minWidth: 300 },
  row: { position: "absolute", left: PAD_X, right: PAD_X, flexDirection: "row" },
  slot: { flex: 1, alignItems: "center", justifyContent: "center", gap: 5 },
  iconBox: { width: ICON + 4, height: ICON, alignItems: "center", justifyContent: "center" },
  glyph: { fontSize: 20, lineHeight: 24 },
  label: { fontSize: 10, lineHeight: 12, fontWeight: "600", letterSpacing: 0.2 },
  bubbleCustom: {
    position: "absolute",
    width: BUBBLE,
    height: BUBBLE,
    alignItems: "center",
    justifyContent: "center",
  },
});
