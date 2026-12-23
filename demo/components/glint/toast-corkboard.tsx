import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  Platform,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Blur, Canvas, Circle, Group, LinearGradient, Oval, Path, Points, RadialGradient, RoundedRect, Skia, rect, rrect, vec } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * ToastCorkboard — notifications pinned to a cork board. Every toast is a
 * slightly crooked sticky note held by a glossy push-pin: it flutters down and
 * swings about the pin until it hangs still, notes overlap like real ones.
 * Tap or flick a note and the pin pops out while the paper curls up and flies
 * away; auto-dismiss does the same. Hold a note to keep it from expiring.
 * Use a `toasts` prop, the ref API, or `defaultToasts`.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type ToastItem = {
  id: string;
  title: string;
  message?: string;
  /** A string (emoji) or any element. */
  icon?: ReactNode;
  /** Colour of the note (and its pin). */
  color?: string;
  /** Per-toast auto-dismiss ms; 0 = sticky. Falls back to the `duration` prop. */
  duration?: number;
};

export type ToastInput = Omit<ToastItem, "id"> & { id?: string };

export type ToastCorkboardHandle = {
  show: (toast: ToastInput) => string;
  dismiss: (id: string) => void;
  clear: () => void;
};

export type ToastCorkboardProps = {
  /** Controlled list (oldest first). Omit to use the ref API. */
  toasts?: readonly ToastItem[];
  /** Uncontrolled initial toasts (e.g. for demos). */
  defaultToasts?: readonly ToastItem[];
  onDismiss?: (id: string) => void;
  /** Auto-dismiss in ms. 0 disables. */
  duration?: number;
  /** Board size in px. */
  width?: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
  ref?: Ref<ToastCorkboardHandle>;
};

const FRAME = 14;
const NW = 156;
const NH = 112;
// Where notes like to hang, as a share of the free room on the board.
const SLOTS: [number, number][] = [
  [0.0, 0.0],
  [1.0, 0.24],
  [0.05, 0.5],
  [0.95, 0.74],
  [0.5, 1.0],
];
const HAND = Platform.select({ ios: "Noteworthy", android: "casual", default: "'Segoe Print','Bradley Hand','Comic Sans MS',cursive" });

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
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10007) / 10007;
}
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return { x: n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0, y: n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0 };
}

/** Controlled-state helper: `const t = useCorkToasts(); <ToastCorkboard toasts={t.toasts} onDismiss={t.dismiss} />` */
export function useCorkToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const n = useRef(0);
  const show = useCallback((t: ToastInput) => {
    const id = t.id ?? `cork-${++n.current}`;
    setToasts((l) => [...l.filter((x) => x.id !== id), { ...t, id }]);
    return id;
  }, []);
  const dismiss = useCallback((id: string) => setToasts((l) => l.filter((x) => x.id !== id)), []);
  const clear = useCallback(() => setToasts([]), []);
  return { toasts, show, dismiss, clear };
}

// ---------------------------------------------------------------------------
// Board: cork, speckles and a wooden frame. Drawn once.
// ---------------------------------------------------------------------------

const Board = memo(function Board({ w, h }: { w: number; h: number }) {
  const art = useMemo(() => {
    const r = rng(7);
    const pts = (n: number) => {
      const a: { x: number; y: number }[] = [];
      for (let i = 0; i < n; i++) a.push({ x: r() * w, y: r() * h });
      return a;
    };
    const area = (w * h) / (340 * 400);
    const grain = Skia.PathBuilder.Make();
    for (let i = 0; i < 4; i++) {
      const y = 3 + i * 3.2;
      grain.moveTo(0, y);
      grain.quadTo(w * 0.3, y + 1.6, w * 0.55, y - 1);
      grain.quadTo(w * 0.8, y - 2.4, w, y + 0.8);
      const y2 = h - 3 - i * 3.2;
      grain.moveTo(0, y2);
      grain.quadTo(w * 0.35, y2 - 1.4, w * 0.6, y2 + 1);
      grain.quadTo(w * 0.85, y2 + 2.2, w, y2 - 0.6);
    }
    for (let i = 0; i < 4; i++) {
      const x = 3 + i * 3.2;
      grain.moveTo(x, 0);
      grain.quadTo(x + 1.5, h * 0.4, x - 1, h);
      const x2 = w - 3 - i * 3.2;
      grain.moveTo(x2, 0);
      grain.quadTo(x2 - 1.4, h * 0.5, x2 + 1, h);
    }
    const miter = Skia.PathBuilder.Make();
    miter.moveTo(0, 0);
    miter.lineTo(FRAME, FRAME);
    miter.moveTo(w, 0);
    miter.lineTo(w - FRAME, FRAME);
    miter.moveTo(0, h);
    miter.lineTo(FRAME, h - FRAME);
    miter.moveTo(w, h);
    miter.lineTo(w - FRAME, h - FRAME);
    return {
      dark: pts(Math.round(520 * area)),
      light: pts(Math.round(620 * area)),
      tiny: pts(Math.round(1100 * area)),
      fleck: pts(Math.round(70 * area)),
      grain: grain.build(),
      miter: miter.build(),
    };
  }, [w, h]);

  const clip = useMemo(() => rrect(rect(0, 0, w, h), 12, 12), [w, h]);

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Group clip={clip}>
        <RoundedRect x={0} y={0} width={w} height={h} r={12}>
          <LinearGradient start={vec(0, 0)} end={vec(w, h)} colors={["#d3a46a", "#c0905a", "#b5834d"]} />
        </RoundedRect>
        <Points points={art.fleck} mode="points" style="stroke" strokeCap="round" strokeWidth={4} color="#e2b982" opacity={0.55} />
        <Points points={art.light} mode="points" style="stroke" strokeCap="round" strokeWidth={1.8} color="#ebc896" opacity={0.7} />
        <Points points={art.dark} mode="points" style="stroke" strokeCap="round" strokeWidth={1.8} color="#7c4b22" opacity={0.6} />
        <Points points={art.tiny} mode="points" style="stroke" strokeCap="round" strokeWidth={1} color="#5a3414" opacity={0.5} />
        {/* soft vignette, the board is lit from the top left */}
        <RoundedRect x={0} y={0} width={w} height={h} r={12}>
          <RadialGradient c={vec(w * 0.35, h * 0.3)} r={Math.max(w, h) * 0.85} colors={["rgba(255,236,190,0.18)", "rgba(60,30,8,0.0)", "rgba(40,18,4,0.42)"]} positions={[0, 0.55, 1]} />
        </RoundedRect>

        {/* wooden frame */}
        <RoundedRect x={FRAME / 2} y={FRAME / 2} width={w - FRAME} height={h - FRAME} r={6} style="stroke" strokeWidth={FRAME}>
          <LinearGradient start={vec(0, 0)} end={vec(w, h)} colors={["#b98445", "#8f5d2b", "#6a4020", "#7e4f26"]} positions={[0, 0.35, 0.75, 1]} />
        </RoundedRect>
        <Path path={art.grain} style="stroke" strokeWidth={0.8} color="#3d210a" opacity={0.28} />
        <Path path={art.miter} style="stroke" strokeWidth={1} color="#2e1807" opacity={0.5} />
        <RoundedRect x={0.5} y={0.5} width={w - 1} height={h - 1} r={11.5} style="stroke" strokeWidth={1} color="rgba(255,226,170,0.55)" />
        <RoundedRect x={FRAME} y={FRAME} width={w - FRAME * 2} height={h - FRAME * 2} r={1} style="stroke" strokeWidth={1.2} color="rgba(30,14,2,0.7)" />

        {/* inner shadow cast by the frame */}
        <Group>
          <RoundedRect r={0} x={FRAME} y={FRAME} width={w - FRAME * 2} height={16}>
            <LinearGradient start={vec(0, FRAME)} end={vec(0, FRAME + 16)} colors={["rgba(30,12,0,0.45)", "rgba(30,12,0,0)"]} />
          </RoundedRect>
          <RoundedRect r={0} x={FRAME} y={FRAME} width={14} height={h - FRAME * 2}>
            <LinearGradient start={vec(FRAME, 0)} end={vec(FRAME + 14, 0)} colors={["rgba(30,12,0,0.35)", "rgba(30,12,0,0)"]} />
          </RoundedRect>
          <RoundedRect r={0} x={FRAME} y={h - FRAME - 8} width={w - FRAME * 2} height={8}>
            <LinearGradient start={vec(0, h - FRAME - 8)} end={vec(0, h - FRAME)} colors={["rgba(30,12,0,0)", "rgba(255,230,180,0.18)"]} />
          </RoundedRect>
        </Group>

        {/* brass screws in the corners */}
        {[
          [FRAME / 2, FRAME / 2],
          [w - FRAME / 2, FRAME / 2],
          [FRAME / 2, h - FRAME / 2],
          [w - FRAME / 2, h - FRAME / 2],
        ].map(([x, y], i) => (
          <Group key={i}>
            <Circle cx={x + 0.6} cy={y + 0.9} r={3.6} color="rgba(30,12,0,0.45)" />
            <Circle cx={x} cy={y} r={3.4}>
              <RadialGradient c={vec(x - 1, y - 1)} r={4.5} colors={["#fff1b8", "#d8a93c", "#7c5514"]} />
            </Circle>
            <Path path={Skia.PathBuilder.Make().moveTo(x - 2, y + 0.8).lineTo(x + 2, y - 0.8).build()} style="stroke" strokeWidth={0.9} color="rgba(60,30,0,0.8)" />
          </Group>
        ))}
      </Group>
    </Canvas>
  );
});

// ---------------------------------------------------------------------------
// Push-pin: a glossy head with a soft shadow on the paper.
// ---------------------------------------------------------------------------

const Pin = memo(function Pin({ color }: { color: string }) {
  const light = mix(color, "#ffffff", 0.55);
  const dark = mix(color, "#000000", 0.45);
  const rim = mix(color, "#000000", 0.62);
  return (
    <Canvas style={{ width: 34, height: 34 }} pointerEvents="none">
      <Oval x={13} y={19} width={20} height={11} color="rgba(40,20,0,0.34)">
        <Blur blur={2.2} />
      </Oval>
      {/* needle */}
      <Oval x={15.4} y={16} width={2.4} height={6.5} color="rgba(60,60,70,0.9)" />
      {/* stem under the head */}
      <Circle cx={16} cy={17} r={9.6} color={rim} />
      <Circle cx={16} cy={16} r={9}>
        <RadialGradient c={vec(12.5, 11.5)} r={15} colors={[light, color, dark]} positions={[0, 0.45, 1]} />
      </Circle>
      <Circle cx={16} cy={16} r={5.6} color="rgba(255,255,255,0.14)" />
      <Oval x={9.6} y={8.6} width={7} height={4.4} color="rgba(255,255,255,0.85)" />
      <Circle cx={21.5} cy={21.5} r={1.6} color="rgba(255,255,255,0.25)" />
    </Canvas>
  );
});

// ---------------------------------------------------------------------------
// A single note
// ---------------------------------------------------------------------------

type NoteProps = {
  toast: ToastItem;
  x: number;
  y: number;
  z: number;
  delay: number;
  duration: number;
  register: (id: string, fn: (() => void) | null) => void;
  onRemove: (id: string) => void;
};

const Note = memo(function Note({ toast, x, y, z, delay, duration, register, onRemove }: NoteProps) {
  const h1 = useMemo(() => hash(toast.id), [toast.id]);
  const h2 = useMemo(() => hash(toast.id + "~"), [toast.id]);
  const tilt = (h1 - 0.5) * 13;
  const swing0 = (h2 > 0.5 ? 1 : -1) * (20 + h1 * 14);
  const base = toast.color ?? "#fbbf24";
  const paper = mix(base, "#fffbe8", 0.66);
  const pinColor = mix(base, "#000000", 0.08);

  const drop = useSharedValue(0);
  const swing = useSharedValue(swing0);
  const pinIn = useSharedValue(0);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const peel = useSharedValue(0);
  const pop = useSharedValue(0);
  const dirSv = useSharedValue(h1 > 0.5 ? 1 : -1);

  const start = useRef({ x: 0, y: 0 });
  const moved = useRef(0);
  const leaving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const total = toast.duration ?? duration;

  const leave = useCallback(
    (sign: number) => {
      if (leaving.current) return;
      leaving.current = true;
      if (timer.current) clearTimeout(timer.current);
      dirSv.value = sign !== 0 ? sign : h1 > 0.5 ? 1 : -1;
      pop.value = withTiming(1, { duration: 460, easing: Easing.out(Easing.quad) });
      peel.value = withDelay(140, withTiming(1, { duration: 700, easing: Easing.in(Easing.cubic) }));
      exitTimer.current = setTimeout(() => onRemove(toast.id), 900);
    },
    [dirSv, h1, onRemove, peel, pop, toast.id],
  );

  const arm = useCallback(
    (extra: number) => {
      if (timer.current) clearTimeout(timer.current);
      if (total <= 0 || leaving.current) return;
      timer.current = setTimeout(() => leave(0), total + extra);
    },
    [leave, total],
  );

  useEffect(() => {
    drop.value = withDelay(delay, withSpring(1, { damping: 12, stiffness: 90, mass: 0.8 }));
    swing.value = withDelay(delay, withSpring(0, { damping: 4.2, stiffness: 46, mass: 1 }));
    pinIn.value = withDelay(delay + 260, withSpring(1, { damping: 9, stiffness: 260, mass: 0.6 }));
    arm(delay + 900);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [arm, delay, drop, pinIn, swing]);

  useEffect(() => {
    register(toast.id, () => leave(0));
    return () => register(toast.id, null);
  }, [leave, register, toast.id]);

  useEffect(
    () => () => {
      if (exitTimer.current) clearTimeout(exitTimer.current);
    },
    [],
  );

  const onStart = (e: GestureResponderEvent) => {
    if (leaving.current) return;
    start.current = pt(e);
    moved.current = 0;
    if (timer.current) clearTimeout(timer.current);
  };
  const onMove = (e: GestureResponderEvent) => {
    if (leaving.current) return;
    const p = pt(e);
    const dx = p.x - start.current.x;
    const dy = p.y - start.current.y;
    moved.current = Math.max(moved.current, Math.abs(dx) + Math.abs(dy));
    dragX.value = dx * 0.9;
    dragY.value = dy * 0.9;
  };
  const onEnd = () => {
    if (leaving.current) return;
    const dx = dragX.value;
    const dy = dragY.value;
    if (moved.current < 8 || Math.abs(dx) + Math.abs(dy) > 46) {
      leave(Math.abs(dx) > 10 ? Math.sign(dx) : 0);
    } else {
      dragX.value = withSpring(0, { damping: 6, stiffness: 160, mass: 0.7 });
      dragY.value = withSpring(0, { damping: 6, stiffness: 160, mass: 0.7 });
      arm(0);
    }
  };

  const paperStyle = useAnimatedStyle(() => {
    const p = peel.value;
    const d = dirSv.value;
    const dr = drop.value;
    const fade = Math.min(Math.max((p - 0.5) / 0.45, 0), 1);
    return {
      opacity: Math.min(dr * 5, 1) * (1 - fade),
      transform: [
        { perspective: 700 },
        { translateX: dragX.value + d * p * p * 330 },
        { translateY: (1 - dr) * -300 + dragY.value - p * 150 + p * p * 40 },
        { rotateZ: `${tilt + swing.value + dragX.value * 0.05 + d * p * 60}deg` },
        { rotateX: `${p * 72}deg` },
        { scale: 1 - p * 0.3 },
      ],
    };
  });
  const shadeStyle = useAnimatedStyle(() => ({ opacity: peel.value * 0.4 }));
  const pinStyle = useAnimatedStyle(() => {
    const pi = pinIn.value;
    const q = pop.value;
    const fade = Math.min(Math.max((q - 0.55) / 0.45, 0), 1);
    return {
      opacity: Math.min(pi * 3, 1) * (1 - fade),
      transform: [
        { translateY: (1 - pi) * -18 - 90 * q + 150 * q * q },
        { translateX: dirSv.value * q * 26 },
        { rotate: `${q * 200 * dirSv.value}deg` },
        { scale: 0.5 + 0.5 * pi + q * 0.35 },
      ],
    };
  });

  return (
    <View
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      style={[styles.note, { left: x, top: y, zIndex: z }]}
    >
      <Animated.View style={[styles.paper, { backgroundColor: paper, transformOrigin: "50% 12px" }, paperStyle]}>
        <View style={styles.tape} />
        <View style={styles.noteBody}>
          <View style={styles.noteHead}>
            <View style={[styles.chip, { backgroundColor: base }]}>
              {typeof toast.icon === "string" || toast.icon == null ? (
                <Text style={styles.chipText}>{toast.icon ?? "✦"}</Text>
              ) : (
                toast.icon
              )}
            </View>
            <Text style={styles.title} numberOfLines={2}>
              {toast.title}
            </Text>
          </View>
          {toast.message ? (
            <Text style={styles.message} numberOfLines={2}>
              {toast.message}
            </Text>
          ) : null}
        </View>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.shade, shadeStyle]} />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.pin, pinStyle]}>
        <Pin color={pinColor} />
      </Animated.View>
    </View>
  );
});

// ---------------------------------------------------------------------------
// The board
// ---------------------------------------------------------------------------

export function ToastCorkboard({
  toasts,
  defaultToasts,
  onDismiss,
  duration = 6000,
  width = 340,
  height = 400,
  style,
  ref,
}: ToastCorkboardProps) {
  const [own, setOwn] = useState<ToastItem[]>(() => [...(defaultToasts ?? [])]);
  const n = useRef(0);
  const list = toasts ?? own;
  const leaveFns = useRef(new Map<string, () => void>());
  const meta = useRef(new Map<string, { slot: number; z: number; jx: number; jy: number }>());
  const zc = useRef(0);
  const initial = useRef<Map<string, number> | null>(null);
  if (initial.current === null) initial.current = new Map(list.map((t, i) => [t.id, i]));

  const remove = useCallback(
    (id: string) => {
      if (toasts === undefined) setOwn((l) => l.filter((x) => x.id !== id));
      onDismiss?.(id);
    },
    [toasts, onDismiss],
  );

  const register = useCallback((id: string, fn: (() => void) | null) => {
    if (fn) leaveFns.current.set(id, fn);
    else leaveFns.current.delete(id);
  }, []);

  const dismissById = useCallback(
    (id: string) => {
      const f = leaveFns.current.get(id);
      if (f) f();
      else remove(id);
    },
    [remove],
  );

  useImperativeHandle(
    ref,
    () => ({
      show: (t) => {
        const id = t.id ?? `cork-${++n.current}`;
        setOwn((l) => [...l.filter((x) => x.id !== id), { ...t, id }]);
        return id;
      },
      dismiss: (id) => dismissById(id),
      clear: () => leaveFns.current.forEach((f) => f()),
    }),
    [dismissById],
  );

  // Give every note a spot: a free one if there is, else on top of the oldest.
  const ids = new Set(list.map((t) => t.id));
  meta.current.forEach((_, k) => {
    if (!ids.has(k)) meta.current.delete(k);
  });
  list.forEach((t) => {
    if (meta.current.has(t.id)) return;
    const used = new Set<number>();
    meta.current.forEach((m) => used.add(m.slot));
    let slot = -1;
    for (let i = 0; i < SLOTS.length; i++) {
      if (!used.has(i)) {
        slot = i;
        break;
      }
    }
    let jx = (hash(t.id + "x") - 0.5) * 14;
    let jy = (hash(t.id + "y") - 0.5) * 14;
    if (slot < 0) {
      let oldest: { slot: number; z: number } | null = null;
      meta.current.forEach((m) => {
        if (!oldest || m.z < oldest.z) oldest = m;
      });
      slot = (oldest as { slot: number } | null)?.slot ?? 0;
      jx = (hash(t.id + "x") - 0.5) * 50;
      jy = (hash(t.id + "y") - 0.5) * 40 + 14;
    }
    meta.current.set(t.id, { slot, z: ++zc.current, jx, jy });
  });

  const roomX = width - FRAME * 2 - NW - 16;
  const roomY = height - FRAME * 2 - NH - 16;

  return (
    <View pointerEvents="box-none" style={[{ width, height }, style]}>
      <View style={styles.boardShadow} pointerEvents="none" />
      <Board w={width} h={height} />
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        {list.map((t) => {
          const m = meta.current.get(t.id)!;
          const [fx, fy] = SLOTS[m.slot];
          const x = FRAME + 8 + fx * roomX + m.jx;
          const y = FRAME + 10 + fy * roomY + m.jy;
          const order = initial.current!.get(t.id);
          return (
            <Note
              key={t.id}
              toast={t}
              x={x}
              y={y}
              z={m.z}
              delay={order !== undefined ? order * 190 : 0}
              duration={duration}
              register={register}
              onRemove={remove}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  boardShadow: {
    ...StyleSheet.absoluteFill,
    borderRadius: 12,
    backgroundColor: "#6a4020",
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  note: { position: "absolute", width: NW, height: NH },
  paper: {
    width: NW,
    height: NH,
    borderRadius: 3,
    overflow: "hidden",
    shadowColor: "#2a1200",
    shadowOpacity: 0.45,
    shadowRadius: 5,
    shadowOffset: { width: 2, height: 4 },
    elevation: 5,
  },
  tape: { height: 24, backgroundColor: "rgba(255,255,255,0.3)" },
  shade: { backgroundColor: "#2a1400" },
  noteBody: { paddingHorizontal: 11, paddingTop: 2, gap: 7 },
  noteHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  chip: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "rgba(255,255,255,0.7)" },
  chipText: { fontSize: 15 },
  title: { flex: 1, color: "#3a2410", fontSize: 17, lineHeight: 20, fontWeight: "700", fontFamily: HAND },
  message: { color: "#5b4129", fontSize: 14, lineHeight: 17, fontFamily: HAND },
  pin: { position: "absolute", left: NW / 2 - 17, top: -3, width: 34, height: 34 },
});
