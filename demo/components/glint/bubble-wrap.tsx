import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Path,
  RadialGradient,
  RoundedRect,
  Skia,
  vec,
  type Transforms3d,
} from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * BubbleWrap — a sheet of glossy plastic bubble wrap. Press a bubble and it
 * squashes under your finger, then pops with a quick deflate, a tiny shockwave
 * ring and a faint burst. Popped bubbles stay flat and crinkled. Drag a finger
 * across the sheet to pop them continuously, like running a thumb over it.
 * Tap "New sheet" (or change `resetKey`) to puff up a fresh sheet.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type BubbleWrapProps = {
  rows?: number;
  cols?: number;
  /** Bubble diameter in px. */
  size?: number;
  /** Tint of the plastic. */
  color?: string;
  /** Flat film between bubbles, in px. */
  gap?: number;
  /** Called after every pop with the total number popped on this sheet. */
  onPop?: (count: number) => void;
  /** Change this to swap in a fresh sheet. */
  resetKey?: string | number;
  /** Haptic feedback on every pop. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

type RGB = [number, number, number];

function parse(hex: string): RGB {
  const h = hex.replace("#", "");
  const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const n = parseInt(f, 16);
  if (Number.isNaN(n)) return [143, 211, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** rgba string, optionally mixed toward white (w>0) or black (w<0). */
function rgba(c: RGB, a: number, w = 0): string {
  const t = w >= 0 ? 255 : 0;
  const k = Math.abs(w);
  const r = Math.round(c[0] + (t - c[0]) * k);
  const g = Math.round(c[1] + (t - c[1]) * k);
  const b = Math.round(c[2] + (t - c[2]) * k);
  return `rgba(${r},${g},${b},${a})`;
}

function rng(seed: number) {
  let s = (seed * 9301 + 49297) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

// Crinkles on a popped bubble: a few jagged creases fanning out from the middle.
function wrinklePath(r: number, seed: number) {
  const rnd = rng(seed + 11);
  const b = Skia.PathBuilder.Make();
  const n = 6 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2;
    const r0 = r * (0.05 + rnd() * 0.18);
    const r1 = r * (0.5 + rnd() * 0.42);
    const steps = 3;
    b.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      const rr = r0 + (r1 - r0) * f;
      const aj = a + (rnd() - 0.5) * 0.5;
      b.lineTo(Math.cos(aj) * rr, Math.sin(aj) * rr);
    }
  }
  // a little crumpled ring where the dome collapsed
  b.addCircle(r * 0.05, r * 0.03, r * 0.42);
  return b.build();
}

const clamp01 = (v: number) => {
  "worklet";
  return v < 0 ? 0 : v > 1 ? 1 : v;
};

type PointerLike = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };

function pagePoint(e: GestureResponderEvent) {
  const ne = e.nativeEvent as unknown as PointerLike & { touches?: PointerLike[]; changedTouches?: PointerLike[] };
  const t: PointerLike = Number.isFinite(ne.pageX) ? ne : (ne.touches?.[0] ?? ne.changedTouches?.[0] ?? ne);
  return { x: t.pageX ?? t.clientX ?? 0, y: t.pageY ?? t.clientY ?? 0 };
}

function localPoint(e: GestureResponderEvent, page: { x: number; y: number }) {
  const ne = e.nativeEvent as unknown as { locationX?: number; locationY?: number; touches?: PointerLike[] };
  if (Number.isFinite(ne.locationX) && Number.isFinite(ne.locationY)) return { x: ne.locationX as number, y: ne.locationY as number };
  const el = e.currentTarget as unknown as { getBoundingClientRect?: () => { left: number; top: number } };
  if (el && typeof el.getBoundingClientRect === "function") {
    const r = el.getBoundingClientRect();
    const t = ne.touches?.[0] as PointerLike | undefined;
    return { x: (t?.clientX ?? page.x) - r.left, y: (t?.clientY ?? page.y) - r.top };
  }
  return page;
}

type BubbleProps = {
  i: number;
  cx: number;
  cy: number;
  r: number;
  stagger: number;
  color: string;
  t: SharedValue<number>;
  pops: SharedValue<number[]>;
  pressIdx: SharedValue<number>;
  pressT: SharedValue<number>;
  resetT: SharedValue<number>;
};

const Bubble = memo(function Bubble({ i, cx, cy, r, stagger, color, t, pops, pressIdx, pressT, resetT }: BubbleProps) {
  const c = useMemo(() => parse(color), [color]);
  const wrinkle = useMemo(() => wrinklePath(r, i), [r, i]);
  const empty = useMemo(() => Skia.PathBuilder.Make().build(), []);
  const hash = useMemo(() => {
    const rnd = rng(i * 7 + 3);
    return Array.from({ length: 8 }, () => rnd());
  }, [i]);

  // One derived state per bubble: squash, how far the pop has gone, appear scale.
  const st = useDerivedValue(() => {
    const now = t.value;
    const pt = pops.value[i];
    let ap = clamp01((now - resetT.value - stagger) / 380);
    const q = ap - 1;
    const appear = ap >= 1 ? 1 : 1 + 2.4 * q * q * q + 1.4 * q * q;
    ap = appear;
    let sx = 1;
    let sy = 1;
    let dome = 1;
    let flat = 0;
    let age = -1;
    if (pt === undefined || pt < 0) {
      if (pressIdx.value === i) {
        let p = clamp01((now - pressT.value) / 150);
        p = 1 - (1 - p) * (1 - p);
        sx = 1 + 0.1 * p;
        sy = 1 - 0.3 * p;
      }
    } else {
      age = Math.max(0, now - pt);
      const k = clamp01(age / 130);
      const k2 = 1 - (1 - k) * (1 - k);
      sx = 1.1 * (1 - k2) + 1.16 * k2;
      sy = 0.7 * (1 - k2) + 0.05 * k2;
      dome = 1 - k * k;
      flat = clamp01((age - 50) / 170);
    }
    return { sx, sy, dome, flat, age, appear: ap };
  });

  const by = cy + r * 0.55;
  const domeT = useDerivedValue<Transforms3d>(() => {
    const s = st.value;
    return [
      { translateX: cx },
      { translateY: by },
      { scaleX: s.sx * s.appear },
      { scaleY: s.sy * s.appear },
      { translateX: -cx },
      { translateY: -by },
    ];
  });
  const domeOp = useDerivedValue(() => Math.min(1, st.value.appear * 1.4) * st.value.dome);
  const flatOp = useDerivedValue(() => (st.value.appear > 0.2 ? st.value.flat : 0));

  const ringR = useDerivedValue(() => {
    const a = st.value.age;
    const e = 1 - Math.pow(1 - clamp01(a / 320), 2);
    return r * (0.85 + 1.15 * e);
  });
  const ringW = useDerivedValue(() => {
    const e = clamp01(st.value.age / 320);
    return 2.2 * (1 - e) + 0.2;
  });
  const ringOp = useDerivedValue(() => {
    const a = st.value.age;
    return a < 0 || a > 320 ? 0 : 0.6 * (1 - a / 320);
  });
  const burst = useDerivedValue(() => {
    const a = st.value.age;
    if (a < 0 || a > 420) return empty;
    const e = 1 - Math.pow(1 - clamp01(a / 420), 2);
    const b = Skia.PathBuilder.Make();
    for (let k = 0; k < 7; k++) {
      const ang = (k / 7) * Math.PI * 2 + hash[k] * 0.8;
      const dist = r * (0.55 + (0.7 + hash[(k + 3) % 8] * 0.6) * e);
      b.addCircle(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, Math.max(0.1, r * 0.085 * (1 - e)));
    }
    return b.build();
  });
  const burstOp = useDerivedValue(() => {
    const a = st.value.age;
    return a < 0 || a > 420 ? 0 : 0.55 * (1 - a / 420);
  });

  const lightC = rgba(c, 0.6, 0.85);
  const dark = rgba(c, 0.42, -0.55);

  return (
    <Group>
      {/* the flat seal where the dome meets the film */}
      <Circle cx={cx} cy={cy} r={r * 1.06} color={rgba(c, 0.1, 0.2)} />
      <Circle cx={cx} cy={cy} r={r * 1.06} style="stroke" strokeWidth={0.8} color="rgba(255,255,255,0.14)" />

      {/* soft contact shadow, under the dome only */}
      <Group opacity={domeOp}>
        <Circle cx={cx + r * 0.14} cy={cy + r * 0.3} r={r * 1.08}>
          <RadialGradient
            c={vec(cx + r * 0.14, cy + r * 0.3)}
            r={r * 1.1}
            colors={["rgba(0,10,30,0.4)", "rgba(0,10,30,0.2)", "rgba(0,10,30,0)"]}
            positions={[0, 0.72, 1]}
          />
        </Circle>
      </Group>

      {/* popped: dull, flat, crinkled */}
      <Group opacity={flatOp}>
        <Circle cx={cx} cy={cy} r={r * 0.98}>
          <RadialGradient
            c={vec(cx - r * 0.1, cy - r * 0.15)}
            r={r * 1.1}
            colors={[rgba(c, 0.1, 0.6), rgba(c, 0.07, 0.1), rgba(c, 0.18, -0.35)]}
            positions={[0, 0.6, 1]}
          />
        </Circle>
        <Circle cx={cx} cy={cy} r={r * 0.97} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.22)" />
        <Group transform={[{ translateX: cx + 0.9 }, { translateY: cy + 0.9 }]}>
          <Path path={wrinkle} style="stroke" strokeWidth={1} color="rgba(0,10,30,0.34)" />
        </Group>
        <Group transform={[{ translateX: cx }, { translateY: cy }]}>
          <Path path={wrinkle} style="stroke" strokeWidth={0.9} color="rgba(255,255,255,0.32)" />
        </Group>
      </Group>

      {/* the dome */}
      <Group transform={domeT} opacity={domeOp}>
        <Circle cx={cx} cy={cy} r={r}>
          <RadialGradient
            c={vec(cx - r * 0.28, cy - r * 0.34)}
            r={r * 1.4}
            colors={[lightC, rgba(c, 0.3), rgba(c, 0.2), dark]}
            positions={[0, 0.38, 0.74, 1]}
          />
        </Circle>
        {/* light bouncing through the bottom */}
        <Circle cx={cx + r * 0.12} cy={cy + r * 0.64} r={r * 0.5}>
          <RadialGradient c={vec(cx + r * 0.12, cy + r * 0.64)} r={r * 0.5} colors={["rgba(255,255,255,0.3)", "rgba(255,255,255,0)"]} />
        </Circle>
        {/* glassy rim */}
        <Circle cx={cx} cy={cy} r={r * 0.97} style="stroke" strokeWidth={1.3}>
          <LinearGradient
            start={vec(cx - r, cy - r)}
            end={vec(cx + r, cy + r)}
            colors={["rgba(255,255,255,0.7)", "rgba(255,255,255,0.08)", rgba(c, 0.55, -0.6)]}
            positions={[0, 0.5, 1]}
          />
        </Circle>
        {/* specular highlight */}
        <Group transform={[{ translateX: cx - r * 0.36 }, { translateY: cy - r * 0.52 }, { rotate: -0.6 }, { scaleY: 0.5 }]}>
          <Circle cx={0} cy={0} r={r * 0.36}>
            <RadialGradient c={vec(0, 0)} r={r * 0.36} colors={["rgba(255,255,255,0.95)", "rgba(255,255,255,0.35)", "rgba(255,255,255,0)"]} positions={[0, 0.5, 1]} />
          </Circle>
        </Group>
        <Circle cx={cx - r * 0.52} cy={cy - r * 0.26} r={r * 0.065} color="rgba(255,255,255,0.8)" />
        <Circle cx={cx + r * 0.46} cy={cy + r * 0.34} r={r * 0.07} color="rgba(255,255,255,0.3)" />
      </Group>

      {/* pop shockwave + faint burst */}
      <Circle cx={cx} cy={cy} r={ringR} style="stroke" strokeWidth={ringW} color="#ffffff" opacity={ringOp} />
      <Path path={burst} color="#ffffff" opacity={burstOp} />
    </Group>
  );
});

export function BubbleWrap({
  rows = 7,
  cols = 6,
  size = 42,
  color = "#8fd3ff",
  gap = 6,
  onPop,
  resetKey,
  haptics = true,
  style,
}: BubbleWrapProps) {
  const buzz = useHaptics(haptics);
  const pad = 16;
  const r = size / 2;
  const cell = size + gap;
  const rowH = cell * 0.9;
  const W = pad * 2 + cols * cell - gap + cell / 2;
  const H = pad * 2 + (rows - 1) * rowH + size;
  const total = rows * cols;

  const t = useSharedValue(0);
  const pops = useSharedValue<number[]>(Array.from({ length: total }, () => -1));
  const pressIdx = useSharedValue(-1);
  const pressT = useSharedValue(0);
  const resetT = useSharedValue(0);

  const poppedRef = useRef<boolean[]>(Array.from({ length: total }, () => false));
  const countRef = useRef(0);
  const [count, setCount] = useState(0);
  const onPopRef = useRef(onPop);
  onPopRef.current = onPop;

  const frameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const g = useRef({ active: false, sx: 0, sy: 0, lx0: 0, ly0: 0, px: 0, py: 0, pending: -1, moved: false });

  const frame = useFrameCallback((info) => {
    t.value += Math.min(info.timeSincePreviousFrame ?? 16, 50);
  }, false);

  const wake = (ms: number) => {
    frame.setActive(true);
    if (frameTimer.current) clearTimeout(frameTimer.current);
    frameTimer.current = setTimeout(() => frame.setActive(false), ms);
  };

  const cells = useMemo(
    () =>
      Array.from({ length: total }, (_, i) => {
        const row = Math.floor(i / cols);
        const col = i % cols;
        return {
          cx: pad + r + col * cell + (row % 2 ? cell / 2 : 0),
          cy: pad + r + row * rowH,
          stagger: row * 55 + col * 30,
        };
      }),
    [total, cols, r, cell, rowH],
  );

  const reset = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    g.current.pending = -1;
    poppedRef.current = Array.from({ length: total }, () => false);
    countRef.current = 0;
    setCount(0);
    pops.value = Array.from({ length: total }, () => -1);
    pressIdx.value = -1;
    resetT.value = t.value;
    wake(1800);
  };

  // Fresh sheet on mount, on resetKey, and when the grid changes.
  useEffect(() => {
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey, total]);

  useEffect(
    () => () => {
      if (frameTimer.current) clearTimeout(frameTimer.current);
      if (pressTimer.current) clearTimeout(pressTimer.current);
    },
    [],
  );

  const hit = (x: number, y: number) => {
    let best = -1;
    let bd = (r * 1.08) * (r * 1.08);
    for (let i = 0; i < cells.length; i++) {
      const dx = x - cells[i].cx;
      const dy = y - cells[i].cy;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  };

  const popAt = (i: number) => {
    if (i < 0 || poppedRef.current[i]) return;
    poppedRef.current[i] = true;
    buzz("light");
    const a = pops.value.slice();
    a[i] = t.value;
    pops.value = a;
    if (pressIdx.value === i) pressIdx.value = -1;
    if (g.current.pending === i) {
      g.current.pending = -1;
      if (pressTimer.current) clearTimeout(pressTimer.current);
    }
    countRef.current += 1;
    setCount(countRef.current);
    onPopRef.current?.(countRef.current);
    wake(900);
  };

  const sweep = (x0: number, y0: number, x1: number, y1: number) => {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / (r * 0.5)));
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      popAt(hit(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f));
    }
  };

  const onStart = (e: GestureResponderEvent) => {
    const d = g.current;
    const p = pagePoint(e);
    const l = localPoint(e, p);
    d.active = true;
    d.moved = false;
    d.sx = p.x;
    d.sy = p.y;
    d.lx0 = l.x;
    d.ly0 = l.y;
    d.px = l.x;
    d.py = l.y;
    const i = hit(l.x, l.y);
    if (i >= 0 && !poppedRef.current[i]) {
      wake(700);
      pressIdx.value = i;
      pressT.value = t.value;
      d.pending = i;
      if (pressTimer.current) clearTimeout(pressTimer.current);
      pressTimer.current = setTimeout(() => popAt(i), 150);
    }
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (!d.active) return;
    const p = pagePoint(e);
    const lx = d.lx0 + (p.x - d.sx);
    const ly = d.ly0 + (p.y - d.sy);
    if (!d.moved && Math.hypot(lx - d.lx0, ly - d.ly0) > 5) {
      d.moved = true;
      // a swipe: the bubble you started on pops right away
      popAt(d.pending);
    }
    if (d.moved) sweep(d.px, d.py, lx, ly);
    d.px = lx;
    d.py = ly;
  };
  const onEnd = () => {
    const d = g.current;
    d.active = false;
    if (d.pending >= 0) popAt(d.pending);
    pressIdx.value = -1;
  };

  const left = total - count;

  return (
    <View style={[styles.root, style]}>
      <View
        style={{ width: W, height: H }}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
      >
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          {/* the plastic sheet */}
          <RoundedRect x={0} y={0} width={W} height={H} r={20}>
            <LinearGradient
              start={vec(0, 0)}
              end={vec(W, H)}
              colors={[rgba(parse(color), 0.2, 0.3), rgba(parse(color), 0.09, 0.1), rgba(parse(color), 0.16, -0.2)]}
            />
          </RoundedRect>
          <RoundedRect x={0.5} y={0.5} width={W - 1} height={H - 1} r={20} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.2)" />
          {cells.map((cl, i) => (
            <Bubble
              key={i}
              i={i}
              cx={cl.cx}
              cy={cl.cy}
              r={r}
              stagger={cl.stagger}
              color={color}
              t={t}
              pops={pops}
              pressIdx={pressIdx}
              pressT={pressT}
              resetT={resetT}
            />
          ))}
          {/* a broad glare across the film */}
          <RoundedRect x={0} y={0} width={W} height={H} r={20}>
            <LinearGradient
              start={vec(0, H * 0.1)}
              end={vec(W, H * 0.55)}
              colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.09)", "rgba(255,255,255,0)"]}
              positions={[0.25, 0.5, 0.75]}
            />
          </RoundedRect>
        </Canvas>
      </View>
      <View style={styles.bar}>
        <Text style={styles.count}>{left === 0 ? "All popped" : `${left} left to pop`}</Text>
        <Pressable onPress={reset} hitSlop={8} style={({ pressed }) => [styles.btn, left === 0 && styles.btnHot, pressed && { opacity: 0.6 }]}>
          <Text style={styles.btnText}>New sheet</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: "center", gap: 14 },
  bar: { flexDirection: "row", alignItems: "center", gap: 14 },
  count: { color: "#a1a1aa", fontSize: 13, fontVariant: ["tabular-nums"] },
  btn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.3)",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  btnHot: { backgroundColor: "rgba(255,255,255,0.2)", borderColor: "rgba(255,255,255,0.6)" },
  btnText: { color: "#f4f4f5", fontSize: 13, fontWeight: "600" },
});
