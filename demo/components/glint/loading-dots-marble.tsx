import { useEffect, useMemo } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, Oval, Path, RadialGradient, Skia, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";

/**
 * LoadingDotsMarble — glossy glass marbles rolling back and forth along a
 * shallow curved glass groove. They roll under simple gravity along the arc,
 * click into each other (1D collisions that lose a little energy) and a gentle
 * driver keeps the run going so it never settles. Each marble has a colour
 * swirl inside that turns as it rolls.
 *
 * If expo-sensors is installed, tilting the phone tips the groove: gravity
 * leans toward the low side. (Loaded lazily in a try/catch; does nothing on
 * web or simulators.)
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated, expo-sensors (optional, guarded)
 */

export type LoadingDotsMarbleProps = {
  count?: number;
  /** Marble diameter in px. */
  size?: number;
  /** Colours, cycled over the marbles. */
  colors?: string[];
  /** Length of the groove in px. Defaults to about nine marble widths. */
  length?: number;
  /** Let the phone's tilt bias gravity. */
  tilt?: boolean;
  style?: StyleProp<ViewStyle>;
};

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return `rgb(${Math.round(x[0] + (y[0] - x[0]) * t)},${Math.round(x[1] + (y[1] - x[1]) * t)},${Math.round(x[2] + (y[2] - x[2]) * t)})`;
}
function rgba(hex: string, a: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

const PALETTE = ["#4f9bff", "#ff6b8b", "#ffd45e", "#5ee0b0", "#b887ff", "#ff9d4f"];

type MarbleProps = {
  i: number;
  xs: SharedValue<number[]>;
  rolled: SharedValue<number[]>;
  r: number;
  color: string;
  W: number;
  yE: number;
  sag: number;
};

function Marble({ i, xs, rolled, r, color, W, yE, sag }: MarbleProps) {
  const pos = useDerivedValue(() => {
    const x = xs.value[i] ?? W / 2;
    const u = x / W;
    const y = yE + sag * (1 - (2 * u - 1) * (2 * u - 1));
    const slope = (-4 * sag * (x - W / 2)) / (W * W);
    const k = 1 / Math.sqrt(1 + slope * slope);
    return [{ translateX: x + slope * k * r * 0.1 }, { translateY: y - k * r * 0.1 }];
  });
  const spin = useDerivedValue(() => [{ rotate: rolled.value[i] ?? 0 }]);
  const shadow = useDerivedValue(() => [{ translateX: r * 0.15 }, { translateY: r * 0.85 }]);

  const light = mix(color, "#ffffff", 0.6);
  const deep = mix(color, "#000000", 0.5);
  return (
    <Group transform={pos}>
      {/* soft contact shadow on the groove floor */}
      <Group transform={shadow}>
        <Oval x={-r * 0.85} y={-r * 0.2} width={r * 1.7} height={r * 0.4} color="rgba(0,0,0,0.35)" />
      </Group>
      {/* glass body */}
      <Circle r={r} cx={0} cy={0}>
        <RadialGradient c={vec(-r * 0.25, -r * 0.3)} r={r * 1.35} colors={[rgba(color, 0.55), rgba(color, 0.9), deep]} positions={[0, 0.55, 1]} />
      </Circle>
      {/* colour swirl inside, turning with the roll */}
      <Group transform={spin}>
        <Circle cx={r * 0.38} cy={-r * 0.12} r={r * 0.34}>
          <RadialGradient c={vec(r * 0.38, -r * 0.12)} r={r * 0.34} colors={[light, rgba(color, 0)]} />
        </Circle>
        <Circle cx={-r * 0.3} cy={r * 0.3} r={r * 0.26}>
          <RadialGradient c={vec(-r * 0.3, r * 0.3)} r={r * 0.26} colors={[rgba("#ffffff", 0.6), rgba(color, 0)]} />
        </Circle>
        <Oval x={-r * 0.2} y={-r * 0.55} width={r * 0.5} height={r * 0.16} color={rgba(light, 0.45)} />
      </Group>
      {/* light refracted through the bottom, rim and highlight */}
      <Oval x={-r * 0.55} y={r * 0.55} width={r * 1.1} height={r * 0.3} color={rgba("#ffffff", 0.18)} />
      <Circle r={r - 0.5} cx={0} cy={0} style="stroke" strokeWidth={1} color={rgba("#ffffff", 0.28)} />
      <Oval x={-r * 0.62} y={-r * 0.7} width={r * 0.62} height={r * 0.36} color={rgba("#ffffff", 0.85)} />
      <Circle cx={r * 0.42} cy={-r * 0.46} r={Math.max(0.6, r * 0.08)} color={rgba("#ffffff", 0.7)} />
    </Group>
  );
}

export function LoadingDotsMarble({ count = 4, size = 22, colors = PALETTE, length, tilt = true, style }: LoadingDotsMarbleProps) {
  const r = size / 2;
  const W = Math.max(length ?? size * 9, count * size * 1.4 + size * 2);
  const sag = size * 0.9;
  const yE = r * 1.2;
  const H = yE + sag + r * 1.9;

  const xs = useSharedValue<number[]>(
    Array.from({ length: count }, (_, i) => size * 1.2 + i * size * 1.05),
  );
  const vs = useSharedValue<number[]>(Array.from({ length: count }, () => 0));
  const rolled = useSharedValue<number[]>(Array.from({ length: count }, () => 0));
  const tiltX = useSharedValue(0);
  const clock = useSharedValue(0);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.03);
    if (dt <= 0) return;
    clock.value += dt;
    const t = clock.value;
    const g = size * 180;
    const n = count;
    const x = xs.value.slice();
    const v = vs.value.slice();
    const rot = rolled.value.slice();
    const sub = 3;
    const h = dt / sub;
    const gx = g * Math.max(-0.7, Math.min(0.7, tiltX.value));
    for (let s = 0; s < sub; s++) {
      let ke = 0;
      for (let i = 0; i < n; i++) {
        const slope = (-4 * sag * (x[i] - W / 2)) / (W * W);
        let a = (gx + g * slope) / (1 + slope * slope);
        // gentle driver near the groove's own swing so it never dies out
        a += g * 0.1 * Math.sin(t * 2.3 + i * 0.25);
        v[i] += a * h;
        v[i] *= 1 - 0.18 * h;
        x[i] += v[i] * h;
        ke += v[i] * v[i];
      }
      if (ke / n < size * size * 4) {
        // a little nudge if everything has settled
        for (let i = 0; i < n; i++) v[i] += (i % 2 === 0 ? 1 : -1) * size * 9 * h * Math.sin(t * 1.3);
      }
      // walls
      const lo = r + 1;
      const hi = W - r - 1;
      for (let i = 0; i < n; i++) {
        if (x[i] < lo) {
          x[i] = lo;
          if (v[i] < 0) v[i] = -v[i] * 0.55;
        } else if (x[i] > hi) {
          x[i] = hi;
          if (v[i] > 0) v[i] = -v[i] * 0.55;
        }
      }
      // marble to marble: equal masses, a little energy lost on each click
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const lft = x[i] <= x[j] ? i : j;
            const rgt = lft === i ? j : i;
            const gap = x[rgt] - x[lft] - size;
            if (gap < 0) {
              const push = -gap / 2;
              x[lft] -= push;
              x[rgt] += push;
              const rel = v[lft] - v[rgt];
              if (rel > 0) {
                const e = 0.93;
                const m = (v[lft] + v[rgt]) / 2;
                const d = (rel * e) / 2;
                v[lft] = m - d;
                v[rgt] = m + d;
              }
            }
          }
        }
      }
    }
    for (let i = 0; i < n; i++) {
      const slope = (-4 * sag * (x[i] - W / 2)) / (W * W);
      rot[i] += (v[i] * dt * Math.sqrt(1 + slope * slope)) / r;
    }
    xs.value = x;
    vs.value = v;
    rolled.value = rot;
  });

  // Tilt (optional).
  useEffect(() => {
    if (!tilt) return;
    let live = true;
    let sub: { remove: () => void } | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Acc = require("expo-sensors")?.Accelerometer;
      if (Acc) {
        Promise.resolve(Acc.isAvailableAsync())
          .then((ok: boolean) => {
            if (!live || !ok) return;
            Acc.setUpdateInterval(40);
            sub = Acc.addListener(({ x }: { x: number }) => {
              tiltX.value += (x - tiltX.value) * 0.25;
            });
          })
          .catch(() => {});
      }
    } catch {
      // no motion sensor here: the groove stays level
    }
    return () => {
      live = false;
      try {
        sub?.remove();
      } catch {
        // ignore
      }
    };
  }, [tilt, tiltX]);

  const track = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    b.moveTo(0, yE);
    b.quadTo(W / 2, yE + 2 * sag, W, yE);
    return b.build();
  }, [W, yE, sag]);

  const pal = colors.length > 0 ? colors : PALETTE;

  return (
    <View style={[{ width: W, height: H }, style]} accessibilityRole="progressbar">
      <Canvas style={StyleSheet.flatten([StyleSheet.absoluteFill])} pointerEvents="none">
        {/* the glass groove: slab, inner shadow, floor and rim light */}
        <Group transform={[{ translateY: r * 0.9 }]}>
          <Path path={track} style="stroke" strokeWidth={size * 0.9} strokeCap="round" color="rgba(190,220,255,0.10)" />
          <Path path={track} style="stroke" strokeWidth={size * 0.92} strokeCap="round" color="rgba(190,220,255,0.14)" />
        </Group>
        <Group transform={[{ translateY: r * 0.9 }]}>
          <Path path={track} style="stroke" strokeWidth={size * 0.62} strokeCap="round" color="rgba(5,10,25,0.5)" />
        </Group>
        <Group transform={[{ translateY: r * 0.9 - 1.5 }]}>
          <Path path={track} style="stroke" strokeWidth={size * 0.5} strokeCap="round" color="rgba(5,10,25,0.35)" />
        </Group>
        <Group transform={[{ translateY: r * 0.9 + size * 0.45 }]}>
          <Path path={track} style="stroke" strokeWidth={1.2} strokeCap="round" color="rgba(255,255,255,0.45)" />
        </Group>
        <Group transform={[{ translateY: r * 0.9 - size * 0.45 }]}>
          <Path path={track} style="stroke" strokeWidth={1} strokeCap="round" color="rgba(255,255,255,0.3)" />
        </Group>
        {Array.from({ length: count }, (_, i) => (
          <Marble key={i} i={i} xs={xs} rolled={rolled} r={r} color={pal[i % pal.length]} W={W} yE={yE} sag={sag} />
        ))}
      </Canvas>
    </View>
  );
}
