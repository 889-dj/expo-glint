import { useState } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, Circle, Group, Path, RadialGradient, Skia, vec } from "@shopify/react-native-skia";
import Animated, { useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

/**
 * WaterDrops — rain on a window. Droplets sit on the glass, then start to slide,
 * merge with any drop they meet and leave a trail of tiny beads. Each drop is a
 * little lens: it shows an upside-down, magnified copy of the content behind it.
 * Tap the glass to add a drop.
 *
 * The refraction is faked (no shaders): `children` is rendered once as the
 * background and once more inside each drop, so it also works on web. Keep
 * `children` static, and keep `maxDrops` modest since each slot is another copy.
 * Touches go to the glass, not to `children`.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type WaterDropsProps = {
  /** The scene seen through the glass. Rendered `maxDrops + 1` times. */
  children?: React.ReactNode;
  /** Most drops on the glass at once (each is one extra copy of children). */
  maxDrops?: number;
  /** How strongly drops magnify what is behind them. */
  magnify?: number;
  /** Flip the picture inside each drop, like real water. */
  invert?: boolean;
  /** Radius of the biggest drops, in px. */
  maxRadius?: number;
  /** New drops per second falling by themselves. 0 = tap only. */
  rain?: number;
  /** Drops on the glass at the start. */
  initial?: number;
  /** Colour of trails and highlights. */
  tint?: string;
  style?: StyleProp<ViewStyle>;
};

type Drop = {
  on: boolean;
  x: number;
  y: number;
  r: number;
  vy: number;
  /** seconds until it next starts sliding */
  wait: number;
  /** seconds left in the current slide */
  run: number;
  push: number;
  drift: number;
  trail: number;
};
type Bead = { x: number; y: number; r: number };

const MAX_BEADS = 260;
const BASE_R = 30; // slot is drawn at this radius, then scaled

const blank = (): Drop => ({ on: false, x: 0, y: 0, r: 0, vy: 0, wait: 0, run: 0, push: 0, drift: 0, trail: 0 });

function spawn(d: Drop, x: number, y: number, r: number) {
  "worklet";
  d.on = true;
  d.x = x;
  d.y = y;
  d.r = r;
  d.vy = 0;
  d.wait = 0.3 + Math.random() * 2.2;
  d.run = 0;
  d.push = 0;
  d.drift = 0;
  d.trail = 0;
}

type SlotProps = {
  index: number;
  drops: SharedValue<Drop[]>;
  children?: React.ReactNode;
  w: number;
  h: number;
  k: number;
};

function Slot({ index, drops, children, w, h, k }: SlotProps) {
  const slot = useAnimatedStyle(() => {
    const d = drops.value[index];
    if (!d || !d.on) return { opacity: 0, transform: [{ translateX: -999 }, { translateY: -999 }] };
    const s = d.r / BASE_R;
    const stretch = 1 + Math.min(Math.abs(d.vy) / 900, 0.12);
    return {
      opacity: 1,
      transform: [{ translateX: d.x - BASE_R }, { translateY: d.y - BASE_R }, { scaleX: s / Math.sqrt(stretch) }, { scaleY: s * stretch }],
    };
  });
  const inner = useAnimatedStyle(() => {
    const d = drops.value[index];
    if (!d || !d.on) return { transform: [{ scale: 1 }] };
    // Counter the slot scale so the zoom is `k` in screen terms.
    const kk = k / (d.r / BASE_R);
    const cx = w / 2;
    const cy = h / 2;
    return {
      transform: [
        { translateX: BASE_R - cx - kk * (d.x - cx) },
        { translateY: BASE_R - cy - kk * (d.y - cy) },
        { scale: kk },
      ],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.slot, slot]}>
      <Animated.View style={[{ width: w, height: h }, inner]}>{children}</Animated.View>
    </Animated.View>
  );
}

function DropShine({ index, drops, tint }: { index: number; drops: SharedValue<Drop[]>; tint: string }) {
  const transform = useDerivedValue(() => {
    const d = drops.value[index];
    if (!d || !d.on) return [{ translateX: -999 }, { translateY: -999 }, { scale: 0 }];
    return [{ translateX: d.x }, { translateY: d.y }, { scale: d.r / BASE_R }];
  });
  const R = BASE_R;
  return (
    <Group transform={transform}>
      {/* shading: clear in the middle, darker at the lower rim */}
      <Circle cx={0} cy={0} r={R}>
        <RadialGradient c={vec(-R * 0.1, -R * 0.15)} r={R * 1.1} colors={["rgba(255,255,255,0)", "rgba(255,255,255,0)", "rgba(0,0,0,0.35)"]} positions={[0, 0.62, 1]} />
      </Circle>
      <Circle cx={0} cy={0} r={R - 0.6} style="stroke" strokeWidth={1.4} color="rgba(255,255,255,0.35)" />
      {/* light caught at the bottom (refracted) */}
      <Circle cx={R * 0.12} cy={R * 0.55} r={R * 0.38}>
        <RadialGradient c={vec(R * 0.12, R * 0.55)} r={R * 0.38} colors={[tint, "rgba(255,255,255,0)"]} />
      </Circle>
      {/* specular dot */}
      <Circle cx={-R * 0.38} cy={-R * 0.42} r={R * 0.2}>
        <RadialGradient c={vec(-R * 0.38, -R * 0.42)} r={R * 0.2} colors={["rgba(255,255,255,0.95)", "rgba(255,255,255,0)"]} />
      </Circle>
    </Group>
  );
}

export function WaterDrops({
  children,
  maxDrops = 8,
  magnify = 1.7,
  invert = true,
  maxRadius = 26,
  rain = 0.35,
  initial = 5,
  tint = "rgba(255,255,255,0.55)",
  style,
}: WaterDropsProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const drops = useSharedValue<Drop[]>(Array.from({ length: maxDrops }, blank));
  const beads = useSharedValue<Bead[]>([]);
  const size = useSharedValue({ w: 0, h: 0 });
  const rainClock = useSharedValue(0);
  const k = invert ? -magnify : magnify;

  useFrameCallback((info) => {
    const { w, h } = size.value;
    if (w === 0) return;
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    const list = drops.value.slice();
    let bs = beads.value;
    let beadsChanged = false;
    const addBead = (x: number, y: number, r: number) => {
      if (!beadsChanged) {
        bs = bs.slice();
        beadsChanged = true;
      }
      bs.push({ x, y, r });
      if (bs.length > MAX_BEADS) bs.shift();
    };

    if (rain > 0) {
      rainClock.value += dt * rain;
      if (rainClock.value >= 1) {
        rainClock.value -= 1;
        const free = list.findIndex((d) => !d.on);
        if (free >= 0) {
          const d = { ...list[free] };
          spawn(d, 12 + Math.random() * (w - 24), 12 + Math.random() * h * 0.6, 6 + Math.random() * maxRadius * 0.5);
          list[free] = d;
        }
      }
    }

    for (let i = 0; i < list.length; i++) {
      if (!list[i].on) continue;
      const d = { ...list[i] };
      list[i] = d;
      // Sliding: heavier drops go faster. Smaller ones get a stop-start crawl.
      if (d.run > 0) {
        d.run -= dt;
        const g = 160 + d.r * 22;
        d.vy += (g * (d.r / maxRadius) + d.push) * dt;
        d.vy *= 1 - Math.min(dt * 2.4, 0.9);
        d.drift += (Math.random() - 0.5) * 60 * dt;
        d.drift *= 1 - Math.min(dt * 3, 0.9);
        d.x += d.drift * dt;
        d.y += d.vy * dt;
        // Leave beads behind, shrinking the drop a touch.
        d.trail += Math.abs(d.vy) * dt;
        if (d.trail > 5) {
          d.trail = 0;
          addBead(d.x + (Math.random() - 0.5) * 1.2, d.y - d.r * 0.85, Math.max(d.r * 0.11, 0.9));
          d.r = Math.max(d.r - 0.012 * d.r, 5);
        }
        if (d.run <= 0) {
          d.wait = 0.4 + Math.random() * 2.6;
        }
      } else {
        d.vy *= 1 - Math.min(dt * 8, 1);
        d.wait -= dt;
        if (d.wait <= 0) {
          d.run = 0.5 + Math.random() * 1.6;
          d.push = 40 + Math.random() * 160;
          d.vy = 20;
        }
      }
      if (d.y - d.r > h + 4 || d.x < -d.r - 4 || d.x > w + d.r + 4) d.on = false;
    }

    // Merge drops that touch: the bigger one swallows the smaller one.
    for (let i = 0; i < list.length; i++) {
      if (!list[i].on) continue;
      for (let j = i + 1; j < list.length; j++) {
        if (!list[i].on || !list[j].on) continue;
        const a = list[i];
        const b = list[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.72) {
          const big = a.r >= b.r ? a : b;
          const small = big === a ? b : a;
          const m = { ...big };
          const area = big.r * big.r + small.r * small.r;
          m.x = (big.x * big.r * big.r + small.x * small.r * small.r) / area;
          m.y = (big.y * big.r * big.r + small.y * small.r * small.r) / area;
          m.r = Math.min(Math.sqrt(area), maxRadius * 1.15);
          m.vy = Math.max(big.vy, small.vy) + 40;
          m.run = Math.max(big.run, 0.9);
          m.push = Math.max(big.push, 120);
          list[big === a ? i : j] = m;
          list[big === a ? j : i] = { ...small, on: false };
        }
      }
    }

    drops.value = list;
    if (beadsChanged) beads.value = bs;
  });

  const trailPath = useDerivedValue(() => {
    const p = Skia.PathBuilder.Make();
    const bs = beads.value;
    for (let i = 0; i < bs.length; i++) p.addCircle(bs[i].x, bs[i].y, bs[i].r);
    return p.build();
  });

  const onLayout = (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (size.value.w === 0) {
      const list = drops.value.slice();
      for (let i = 0; i < Math.min(initial, list.length); i++) {
        const d = blank();
        spawn(d, 20 + Math.random() * (w - 40), 20 + Math.random() * h * 0.7, 8 + Math.random() * (maxRadius - 8));
        list[i] = d;
      }
      drops.value = list;
    }
    size.value = { w, h };
    setBox({ w, h });
  };

  const tap = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    const list = drops.value.slice();
    let idx = list.findIndex((d) => !d.on);
    if (idx < 0) {
      // Glass is full: replace the smallest drop.
      idx = 0;
      for (let i = 1; i < list.length; i++) if (list[i].r < list[idx].r) idx = i;
    }
    const d = blank();
    spawn(d, x, y, maxRadius * (0.6 + Math.random() * 0.4));
    d.wait = 0.5;
    list[idx] = d;
    drops.value = list;
  };

  const slots = Array.from({ length: maxDrops }, (_, i) => i);

  return (
    <View style={[styles.root, style]} onLayout={onLayout} onTouchStart={tap}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {children}
      </View>
      {box.w > 0 ? (
        <>
          {slots.map((i) => (
            <Slot key={i} index={i} drops={drops} w={box.w} h={box.h} k={k}>
              {children}
            </Slot>
          ))}
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <Path path={trailPath} color="rgba(255,255,255,0.12)" />
            <Path path={trailPath} style="stroke" strokeWidth={0.8} color="rgba(255,255,255,0.25)" />
            {slots.map((i) => (
              <DropShine key={i} index={i} drops={drops} tint={tint} />
            ))}
          </Canvas>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  slot: {
    position: "absolute",
    left: 0,
    top: 0,
    width: BASE_R * 2,
    height: BASE_R * 2,
    borderRadius: BASE_R,
    overflow: "hidden",
  },
});
