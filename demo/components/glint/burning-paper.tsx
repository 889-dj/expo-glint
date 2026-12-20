import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Path,
  Skia,
  rect,
  rrect,
  useClock,
} from "@shopify/react-native-skia";
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * BurningPaper — the opposite of crumple-and-delete. Tap the note and it
 * catches fire at the edge nearest your finger. A ragged, glowing ember line
 * eats across the paper, the paper scorches ahead of it, the burnt part
 * crumbles to charred flakes, and sparks and ash drift up and away. When the
 * fire has crossed the whole note it is gone (`onBurn`); tap the ash to bring
 * it back.
 *
 * The burn front is a straight (ragged-looking) line, so any React children
 * can be burnt away with it, not just drawings.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type BurningPaperProps = {
  /** The note's content. A default handwritten-style note is used if omitted. */
  children?: ReactNode;
  width?: number;
  height?: number;
  paperColor?: string;
  /** Glow colour of the burning edge. */
  emberColor?: string;
  /** How long the fire takes to cross the note, ms. */
  duration?: number;
  /** Show a "tap to restore" ash heap after the burn. */
  restorable?: boolean;
  restoreLabel?: string;
  /** Called when the note has burnt away completely. */
  onBurn?: () => void;
  /** Called when the note is restored. */
  onRestore?: () => void;
  style?: StyleProp<ViewStyle>;
};

const PAD = 70;
const MARGIN = 18;
const N = 44;
const SPARKS = 16;
const ASH = 14;

function ease(x: number) {
  "worklet";
  const c = Math.min(Math.max(x, 0), 1);
  return c * c * (3 - 2 * c);
}

function hash(x: number) {
  "worklet";
  const v = Math.sin(x * 12.9898) * 43758.5453;
  return v - Math.floor(v);
}

// Position of the burn front along its travel direction, measured from the
// card centre. Starts just behind the far edge and ends just past the near one.
function frontPos(b: number, nx: number, ny: number, W: number, H: number) {
  "worklet";
  const h = (Math.abs(nx) * W + Math.abs(ny) * H) / 2 + MARGIN;
  return -h + 2 * h * b;
}

export function BurningPaper({
  children,
  width = 260,
  height = 300,
  paperColor = "#f3e9d2",
  emberColor = "#ff7a18",
  duration = 3400,
  restorable = true,
  restoreLabel = "Tap to restore",
  onBurn,
  onRestore,
  style,
}: BurningPaperProps) {
  const W = width;
  const H = height;
  const L = Math.sqrt(W * W + H * H) * 2;

  const [phase, setPhase] = useState<"idle" | "burning" | "ash">("idle");
  const b = useSharedValue(0);
  const nx = useSharedValue(0);
  const ny = useSharedValue(-1);
  const appear = useSharedValue(1);
  const g = useRef({ sx: 0, sy: 0, lx: 0, ly: 0, moved: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const ignite = (lx: number, ly: number) => {
    // The fire travels from the touch toward the middle of the note.
    let dx = W / 2 - lx;
    let dy = H / 2 - ly;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < Math.min(W, H) * 0.12) {
      dx = 0;
      dy = -1;
    } else {
      dx /= len;
      dy /= len;
    }
    nx.value = dx;
    ny.value = dy;
    b.value = 0;
    setPhase("burning");
    b.value = withTiming(1, { duration, easing: Easing.bezier(0.35, 0.1, 0.7, 0.85) });
    timer.current = setTimeout(() => {
      setPhase("ash");
      onBurn?.();
    }, duration + 60);
  };

  const restore = () => {
    if (timer.current) clearTimeout(timer.current);
    b.value = 0;
    appear.value = 0;
    appear.value = withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) });
    setPhase("idle");
    onRestore?.();
  };

  const onStart = (e: GestureResponderEvent) => {
    const d = g.current;
    d.sx = e.nativeEvent.pageX;
    d.sy = e.nativeEvent.pageY;
    d.lx = e.nativeEvent.locationX;
    d.ly = e.nativeEvent.locationY;
    d.moved = 0;
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    d.moved = Math.max(d.moved, Math.abs(e.nativeEvent.pageX - d.sx) + Math.abs(e.nativeEvent.pageY - d.sy));
  };
  const onEnd = () => {
    const d = g.current;
    if (d.moved > 12) return;
    if (phase === "idle") ignite(d.lx, d.ly);
    else if (phase === "ash" && restorable) restore();
  };

  // Content is clipped to the unburnt side of the front by a rotated,
  // overflow-hidden box holding a counter-rotated copy of the paper.
  const clip = (inner: boolean) => () => {
    "worklet";
    const fnx = nx.value;
    const fny = ny.value;
    const s = frontPos(b.value, fnx, fny, W, H);
    // Burnt side is behind the front (-n); the box keeps the +n side.
    const kx = -fnx;
    const ky = -fny;
    const mx = W / 2 + fnx * s;
    const my = H / 2 + fny * s;
    const phi = Math.atan2(ky, kx);
    const qx = mx - (kx * L) / 2;
    const qy = my - (ky * L) / 2;
    if (!inner) return { left: qx - L / 2, top: qy - L / 2, transform: [{ rotate: `${phi}rad` }] };
    const dx = W / 2 - qx;
    const dy = H / 2 - qy;
    const c = Math.cos(phi);
    const sn = Math.sin(phi);
    return {
      left: L / 2 + (c * dx + sn * dy) - W / 2,
      top: L / 2 + (-sn * dx + c * dy) - H / 2,
      transform: [{ rotate: `${-phi}rad` }],
    };
  };
  const wrapStyle = useAnimatedStyle(clip(false));
  const innerStyle = useAnimatedStyle(clip(true));
  const appearStyle = useAnimatedStyle(() => ({
    opacity: appear.value,
    transform: [{ scale: 0.96 + 0.04 * appear.value }],
  }));

  return (
    <View
      style={[{ width: W, height: H }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
    >
      <Animated.View style={[StyleSheet.absoluteFill, appearStyle]} pointerEvents="none">
        <View style={[StyleSheet.absoluteFill, { borderRadius: 8, overflow: "hidden" }]}>
          <Animated.View style={[styles.wrap, { width: L, height: L }, wrapStyle]}>
            <Animated.View style={[styles.inner, { width: W, height: H }, innerStyle]}>
              <View style={[StyleSheet.absoluteFill, { backgroundColor: paperColor }]}>
                {children ?? <DefaultNote />}
              </View>
            </Animated.View>
          </Animated.View>
        </View>
      </Animated.View>
      {phase !== "idle" ? <BurnFx W={W} H={H} b={b} nx={nx} ny={ny} ember={emberColor} /> : null}
      {phase === "ash" && restorable ? (
        <View style={styles.restore} pointerEvents="none">
          <Text style={styles.restoreText}>{restoreLabel}</Text>
        </View>
      ) : null}
    </View>
  );
}

function BurnFx({
  W,
  H,
  b,
  nx,
  ny,
  ember,
}: {
  W: number;
  H: number;
  b: SharedValue<number>;
  nx: SharedValue<number>;
  ny: SharedValue<number>;
  ember: string;
}) {
  const clock = useClock();
  const jag = useMemo(() => {
    let s = 4242;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    const a: number[] = [];
    const c: number[] = [];
    for (let i = 0; i <= N; i++) {
      a.push(0.55 * rnd() + 0.45 * (i % 3 === 0 ? 1 : rnd() * 0.5));
      c.push(rnd());
    }
    return { a, c };
  }, []);

  const s = useDerivedValue(() => frontPos(b.value, nx.value, ny.value, W, H));

  const fx = useDerivedValue(() => {
    const t = clock.value;
    const fnx = nx.value;
    const fny = ny.value;
    const tx = -fny;
    const ty = fnx;
    const sv = s.value;
    const D = (Math.abs(tx) * W + Math.abs(ty) * H) / 2 + 24;
    const ox = W / 2 + PAD;
    const oy = H / 2 + PAD;
    const band = Skia.PathBuilder.Make();
    const edge = Skia.PathBuilder.Make();
    for (let i = 0; i <= N; i++) {
      const u = -D + (2 * D * i) / N;
      const flick = 1 + 0.25 * Math.sin(t * 0.009 + i * 1.9);
      const off = sv + 2.5 + 11 * jag.a[i] * flick;
      const x = ox + tx * u + fnx * off;
      const y = oy + ty * u + fny * off;
      if (i === 0) {
        band.moveTo(x, y);
        edge.moveTo(x, y);
      } else {
        band.lineTo(x, y);
        edge.lineTo(x, y);
      }
    }
    for (let i = N; i >= 0; i--) {
      const u = -D + (2 * D * i) / N;
      const off = sv - (5 + 16 * jag.c[i]);
      band.lineTo(ox + tx * u + fnx * off, oy + ty * u + fny * off);
    }
    band.close();
    const sc = Skia.PathBuilder.Make();
    sc.moveTo(ox - tx * D + fnx * (sv + 2), oy - ty * D + fny * (sv + 2));
    sc.lineTo(ox + tx * D + fnx * (sv + 2), oy + ty * D + fny * (sv + 2));
    sc.lineTo(ox + tx * D + fnx * (sv + 56), oy + ty * D + fny * (sv + 56));
    sc.lineTo(ox - tx * D + fnx * (sv + 56), oy - ty * D + fny * (sv + 56));
    sc.close();
    return { band: band.build(), edge: edge.build(), scorch: sc.build() };
  });
  const band = useDerivedValue(() => fx.value.band);
  const edge = useDerivedValue(() => fx.value.edge);
  const scorch = useDerivedValue(() => fx.value.scorch);

  const bandGrad = useDerivedValue(() => {
    const ox = W / 2 + PAD;
    const oy = H / 2 + PAD;
    return {
      a: { x: ox + nx.value * (s.value + 14), y: oy + ny.value * (s.value + 14) },
      b: { x: ox + nx.value * (s.value - 22), y: oy + ny.value * (s.value - 22) },
    };
  });
  const bandA = useDerivedValue(() => bandGrad.value.a);
  const bandB = useDerivedValue(() => bandGrad.value.b);
  const scorchA = useDerivedValue(() => ({ x: W / 2 + PAD + nx.value * s.value, y: H / 2 + PAD + ny.value * s.value }));
  const scorchB = useDerivedValue(() => ({
    x: W / 2 + PAD + nx.value * (s.value + 56),
    y: H / 2 + PAD + ny.value * (s.value + 56),
  }));
  const glow = useDerivedValue(() => 0.75 + 0.25 * Math.sin(clock.value * 0.011));

  const clipShape = useMemo(() => rrect(rect(PAD, PAD, W, H), 8, 8), [W, H]);

  return (
    <Canvas style={{ position: "absolute", left: -PAD, top: -PAD, width: W + PAD * 2, height: H + PAD * 2 }} pointerEvents="none">
      <Group clip={clipShape}>
        <Path path={scorch}>
          <LinearGradient start={scorchA} end={scorchB} colors={["rgba(110,48,8,0.7)", "rgba(110,48,8,0)"]} />
        </Path>
        <Path path={edge} style="stroke" strokeWidth={22} color={ember} opacity={0.3}>
          <Blur blur={14} />
        </Path>
        <Path path={band}>
          <LinearGradient
            start={bandA}
            end={bandB}
            positions={[0, 0.14, 0.34, 0.62, 1]}
            colors={["#ffeaa6", ember, "#3a1708", "#27211d", "rgba(70,64,58,0.25)"]}
          />
        </Path>
        <Path path={edge} style="stroke" strokeWidth={4} color={ember} opacity={glow}>
          <Blur blur={4} />
        </Path>
      </Group>
      {Array.from({ length: SPARKS }, (_, i) => (
        <Particle key={`s${i}`} i={i} ash={false} W={W} H={H} s={s} nx={nx} ny={ny} clock={clock} ember={ember} />
      ))}
      {Array.from({ length: ASH }, (_, i) => (
        <Particle key={`a${i}`} i={i + 100} ash W={W} H={H} s={s} nx={nx} ny={ny} clock={clock} ember={ember} />
      ))}
    </Canvas>
  );
}

function Particle({
  i,
  ash,
  W,
  H,
  s,
  nx,
  ny,
  clock,
  ember,
}: {
  i: number;
  ash: boolean;
  W: number;
  H: number;
  s: SharedValue<number>;
  nx: SharedValue<number>;
  ny: SharedValue<number>;
  clock: SharedValue<number>;
  ember: string;
}) {
  const life = ash ? 1800 + hash(i * 3.1) * 1400 : 700 + hash(i * 3.1) * 1100;
  const off = hash(i * 7.7);
  const st = useDerivedValue(() => {
    const raw = clock.value / life + off;
    const cycle = Math.floor(raw);
    const ph = raw - cycle;
    const r1 = hash(i * 1.37 + cycle * 5.11);
    const r2 = hash(i * 2.71 + cycle * 3.17);
    const r3 = hash(i * 4.19 + cycle * 1.93);
    const fnx = nx.value;
    const fny = ny.value;
    const tx = -fny;
    const ty = fnx;
    const h = (Math.abs(fnx) * W + Math.abs(fny) * H) / 2;
    const D = ((Math.abs(tx) * W + Math.abs(ty) * H) / 2) * 0.92;
    const sv = s.value;
    const u = (r1 - 0.5) * 2 * D;
    const ox = W / 2 + PAD;
    const oy = H / 2 + PAD;
    // How far behind (ash) or at (sparks) the front this one spawns.
    const along = ash ? sv - 14 - r2 * 70 : sv + 2;
    const x0 = ox + tx * u + fnx * along;
    const y0 = oy + ty * u + fny * along;
    const inside = ease((sv + h) / 24) * ease((h - sv) / 24) * ease((along + h) / 14);
    let x: number;
    let y: number;
    let r: number;
    let o: number;
    if (ash) {
      x = x0 + Math.sin(ph * 5 + r3 * 6) * 10 + (r3 - 0.4) * 30 * ph;
      y = y0 + 90 * ph * (0.5 + 0.5 * ph) * (0.6 + r2 * 0.6);
      r = 1.4 + r3 * 1.8;
      o = ease(ph / 0.12) * (1 - ph) * 0.8 * inside;
    } else {
      const rise = (50 + r2 * 130) * ph * (1 - 0.35 * ph);
      x = x0 + (r3 - 0.5) * 60 * ph + Math.sin(ph * 7 + r1 * 9) * 6;
      y = y0 - rise;
      r = (1 + r3 * 1.8) * (1 - 0.6 * ph);
      o = (1 - ph) * (1 - ph) * (0.7 + 0.3 * Math.sin(clock.value * 0.03 + i)) * inside;
    }
    return { x, y, r, o };
  });
  const cx = useDerivedValue(() => st.value.x);
  const cy = useDerivedValue(() => st.value.y);
  const r = useDerivedValue(() => st.value.r);
  const o = useDerivedValue(() => st.value.o);
  const color = ash ? (i % 2 ? "#6b655f" : "#3d3834") : i % 3 === 0 ? "#ffe08a" : i % 3 === 1 ? ember : "#ff9a3c";
  return <Circle cx={cx} cy={cy} r={r} color={color} opacity={o} />;
}

function DefaultNote() {
  return (
    <View style={styles.note}>
      <Text style={styles.noteTitle}>Note to self</Text>
      {[0.92, 0.8, 0.88, 0.6, 0.84, 0.7].map((w, i) => (
        <View key={i} style={[styles.line, { width: `${w * 100}%` }]} />
      ))}
      <Text style={styles.noteBody}>Things I never want to see again.</Text>
      <Text style={styles.noteHint}>tap to burn</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", overflow: "hidden" },
  inner: { position: "absolute" },
  note: { flex: 1, padding: 22, gap: 16 },
  noteTitle: { color: "#3b2f1e", fontSize: 24, fontWeight: "800", letterSpacing: -0.4 },
  line: { height: 2, borderRadius: 1, backgroundColor: "rgba(59,47,30,0.22)" },
  noteBody: { color: "#6b5a3e", fontSize: 15, fontWeight: "500", marginTop: 4 },
  noteHint: { position: "absolute", right: 20, bottom: 16, color: "#a8977a", fontSize: 12, fontWeight: "600" },
  restore: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  restoreText: { color: "#a1a1aa", fontSize: 13, fontWeight: "600", letterSpacing: 0.6 },
});
