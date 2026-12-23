import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Blur, Canvas, Circle, Group, LinearGradient, Oval, Path, Points, RadialGradient, RoundedRect, Skia, rect, vec } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * ToastToaster — a chrome two-slot (or three-slot) toaster. Notifications pop
 * up out of the slots as slices of toast: each springs up with overshoot, the
 * older ones pop out higher, and when the slots are full the oldest is tossed
 * out to make room. Tap a slice to flip it away. Press the lever to push every
 * slice back down with a clunk. Turn the dial to change how brown the toast is.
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
  /** Colour of the icon chip. */
  color?: string;
  /** Per-toast auto-dismiss ms; 0 = sticky. Falls back to the `duration` prop. */
  duration?: number;
};

export type ToastInput = Omit<ToastItem, "id"> & { id?: string };

export type ToastToasterHandle = {
  show: (toast: ToastInput) => string;
  dismiss: (id: string) => void;
  clear: () => void;
};

export type ToastToasterProps = {
  /** Controlled list (oldest first). Omit to use the ref API. */
  toasts?: readonly ToastItem[];
  /** Uncontrolled initial toasts (e.g. for demos). */
  defaultToasts?: readonly ToastItem[];
  onDismiss?: (id: string) => void;
  /** Auto-dismiss in ms. 0 disables. */
  duration?: number;
  /** Number of slots, 2 or 3. */
  slots?: 2 | 3;
  /** How toasted the bread is, 1 (pale) to 5 (dark). Also set by the dial. */
  browning?: 1 | 2 | 3 | 4 | 5;
  /** Toaster size in px. */
  width?: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
  ref?: Ref<ToastToasterHandle>;
};

/** Controlled-state helper: `const t = useToasterToasts(); <ToastToaster toasts={t.toasts} onDismiss={t.dismiss} />` */
export function useToasterToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const n = useRef(0);
  const show = useCallback((t: ToastInput) => {
    const id = t.id ?? `toaster-${++n.current}`;
    setToasts((l) => [...l.filter((x) => x.id !== id), { ...t, id }]);
    return id;
  }, []);
  const dismiss = useCallback((id: string) => setToasts((l) => l.filter((x) => x.id !== id)), []);
  const clear = useCallback(() => setToasts([]), []);
  return { toasts, show, dismiss, clear };
}

const BH = 146; // height of the front face
const TF = 30; // height of the top face
const FEET = 8;
const SH = 150; // slice height
const PAD = 10;
const GAP = 4;
const BROWN = [0.04, 0.18, 0.36, 0.58, 0.85];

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

/** The silhouette of a slice of bread: two round lobes on top, a waist below. */
function breadPath(w: number, h: number) {
  const b = Skia.PathBuilder.Make();
  const r = 8;
  b.moveTo(0.09 * w + r, h);
  b.quadTo(0.09 * w, h, 0.09 * w, h - r);
  b.lineTo(0.09 * w, 0.6 * h);
  b.cubicTo(0.0, 0.56 * h, 0.0, 0.16 * h, 0.23 * w, 0.06 * h);
  b.cubicTo(0.33 * w, 0.015 * h, 0.44 * w, 0.04 * h, 0.5 * w, 0.1 * h);
  b.cubicTo(0.56 * w, 0.04 * h, 0.67 * w, 0.015 * h, 0.77 * w, 0.06 * h);
  b.cubicTo(w, 0.16 * h, w, 0.56 * h, 0.91 * w, 0.6 * h);
  b.lineTo(0.91 * w, h - r);
  b.quadTo(0.91 * w, h, 0.91 * w - r, h);
  b.close();
  return b.build();
}

// ---------------------------------------------------------------------------
// One slice of toast
// ---------------------------------------------------------------------------

type Ctl = { eject: () => void; push: () => void };

type SliceProps = {
  toast: ToastItem;
  cx: number;
  sy: number;
  sw: number;
  rank: number;
  level: number;
  delay: number;
  duration: number;
  register: (id: string, c: Ctl | null) => void;
  onRelease: (id: string) => void;
  onRemove: (id: string) => void;
};

const Slice = memo(function Slice({ toast, cx, sy, sw, rank, level, delay, duration, register, onRelease, onRemove }: SliceProps) {
  const rise = useSharedValue(0);
  const fly = useSharedValue(0);
  const dirSv = useSharedValue(1);
  const leaving = useRef(false);
  const first = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef({ x: 0, y: 0 });
  const total = toast.duration ?? duration;
  const crook = (hash(toast.id) - 0.5) * 5;
  const b = BROWN[Math.min(Math.max(level, 1), 5) - 1];

  const target = SH * (0.8 + 0.07 * Math.min(rank, 2));

  const eject = useCallback(
    (sign: number) => {
      if (leaving.current) return;
      leaving.current = true;
      if (timer.current) clearTimeout(timer.current);
      dirSv.value = sign !== 0 ? sign : hash(toast.id + "d") > 0.5 ? 1 : -1;
      onRelease(toast.id);
      fly.value = withTiming(1, { duration: 820, easing: Easing.linear });
      exitTimer.current = setTimeout(() => onRemove(toast.id), 850);
    },
    [dirSv, fly, onRelease, onRemove, toast.id],
  );

  const push = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    if (timer.current) clearTimeout(timer.current);
    onRelease(toast.id);
    rise.value = withTiming(0, { duration: 230, easing: Easing.in(Easing.quad) });
    exitTimer.current = setTimeout(() => onRemove(toast.id), 260);
  }, [onRelease, onRemove, rise, toast.id]);

  const arm = useCallback(
    (extra: number) => {
      if (timer.current) clearTimeout(timer.current);
      if (total <= 0 || leaving.current) return;
      timer.current = setTimeout(() => eject(0), total + extra);
    },
    [eject, total],
  );

  useEffect(() => {
    if (leaving.current) return;
    if (first.current) {
      first.current = false;
      rise.value = withDelay(delay, withSpring(target, { damping: 7, stiffness: 150, mass: 0.9 }));
      arm(delay + 700);
    } else {
      rise.value = withSpring(target, { damping: 12, stiffness: 140, mass: 0.9 });
    }
  }, [target, delay, rise, arm]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (exitTimer.current) clearTimeout(exitTimer.current);
    },
    [],
  );

  useEffect(() => {
    register(toast.id, { eject: () => eject(0), push });
    return () => register(toast.id, null);
  }, [eject, push, register, toast.id]);

  const onStart = (e: GestureResponderEvent) => {
    start.current = pt(e);
    if (timer.current) clearTimeout(timer.current);
  };
  const onEnd = (e: GestureResponderEvent) => {
    if (leaving.current) return;
    const p = pt(e);
    const dx = p.x - start.current.x;
    eject(Math.abs(dx) > 14 ? Math.sign(dx) : 0);
  };

  const sliceStyle = useAnimatedStyle(() => {
    const p = fly.value;
    const d = dirSv.value;
    const fade = Math.min(Math.max((p - 0.7) / 0.3, 0), 1);
    return {
      opacity: 1 - fade,
      transform: [
        { perspective: 700 },
        { translateX: d * p * 120 },
        { translateY: -rise.value - 430 * p + 230 * p * p },
        { rotateZ: `${crook * (1 - p) + d * p * 230}deg` },
        { rotateX: `${p * 540}deg` },
        { scale: 1 - p * 0.2 },
      ],
    };
  });
  const hitStyle = useAnimatedStyle(() => ({ height: Math.max(rise.value, 0) }));

  const art = useMemo(() => {
    const r = rng(Math.floor(hash(toast.id) * 9999) + 3);
    const holes: { x: number; y: number }[] = [];
    for (let i = 0; i < 34; i++) holes.push({ x: sw * (0.2 + r() * 0.6), y: SH * (0.22 + r() * 0.66) });
    return { path: breadPath(sw, SH), holes };
  }, [sw, toast.id]);

  const pale = "#f7e2b4";
  const crustTop = mix("#c98235", "#5a2a0a", b * 0.55);
  const crustBot = mix("#a05f20", "#3d1b05", b * 0.6);
  const crumbMid = mix("#f9e6bd", "#cf8236", b * 0.85);
  const crumbEdge = mix("#efc27f", "#7d3b0c", b);
  const ink = b > 0.6 ? "#fff1d6" : "#3b1f08";
  const inkSoft = b > 0.6 ? "rgba(255,241,214,0.8)" : "rgba(59,31,8,0.72)";
  const sx = 0.84;
  const sy2 = 0.88;
  const ox = sw * 0.5 * (1 - sx);
  const oy = SH * 0.54 * (1 - sy2);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.slice, { left: cx - sw / 2, top: sy, width: sw, height: SH }, sliceStyle]}
    >
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Path path={art.path}>
          <LinearGradient start={vec(0, 0)} end={vec(0, SH)} colors={[crustTop, crustBot]} />
        </Path>
        <Group transform={[{ translateX: ox }, { translateY: oy }, { scaleX: sx }, { scaleY: sy2 }]}>
          <Path path={art.path}>
            <RadialGradient c={vec(sw * 0.5, SH * 0.5)} r={SH * 0.62} colors={[crumbMid, crumbEdge]} />
          </Path>
          <Points points={art.holes.map((p) => ({ x: (p.x - ox) / sx, y: (p.y - oy) / sy2 }))} mode="points" style="stroke" strokeCap="round" strokeWidth={1.6} color="rgba(90,45,8,0.22)" />
        </Group>
        <Path path={art.path} style="stroke" strokeWidth={1.2} color="rgba(255,225,170,0.4)" />
        <Oval x={sw * 0.16} y={SH * 0.1} width={sw * 0.26} height={5} color="rgba(255,255,255,0.28)">
          <Blur blur={1.5} />
        </Oval>
      </Canvas>
      <View style={[styles.sliceText, { paddingHorizontal: sw * 0.12 }]} pointerEvents="none">
        <View style={[styles.chip, { backgroundColor: toast.color ?? "#60a5fa" }]}>
          {typeof toast.icon === "string" || toast.icon == null ? (
            <Text style={styles.chipText}>{toast.icon ?? "✦"}</Text>
          ) : (
            toast.icon
          )}
        </View>
        <Text style={[styles.title, { color: ink }]} numberOfLines={2}>
          {toast.title}
        </Text>
        {toast.message ? (
          <Text style={[styles.message, { color: inkSoft }]} numberOfLines={3}>
            {toast.message}
          </Text>
        ) : null}
      </View>
      <Animated.View
        onTouchStart={onStart}
        onTouchEnd={onEnd}
        style={[{ position: "absolute", top: 0, left: 0, right: 0 }, hitStyle]}
      />
    </Animated.View>
  );
});

// ---------------------------------------------------------------------------
// The toaster
// ---------------------------------------------------------------------------

export function ToastToaster({
  toasts,
  defaultToasts,
  onDismiss,
  duration = 6000,
  slots = 3,
  browning = 3,
  width = 350,
  height = 360,
  style,
  ref,
}: ToastToasterProps) {
  const [own, setOwn] = useState<ToastItem[]>(() => [...(defaultToasts ?? [])]);
  const [level, setLevel] = useState<number>(browning);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const n = useRef(0);
  const list = toasts ?? own;
  const ctl = useRef(new Map<string, Ctl>());
  const slotOf = useRef(new Map<string, number>());
  const gone = useRef(new Set<string>());
  const active = useRef<string[]>([]);
  const initial = useRef<Map<string, number> | null>(null);
  if (initial.current === null) initial.current = new Map(list.map((t, i) => [t.id, i]));

  const dial = useSharedValue(0);
  const lever = useSharedValue(0);
  const jolt = useSharedValue(0);
  const busy = useRef(false);

  useEffect(() => {
    setLevel(browning);
  }, [browning]);
  useEffect(() => {
    dial.value = withSpring((level - 3) * 52, { damping: 9, stiffness: 180, mass: 0.7 });
  }, [level, dial]);

  const remove = useCallback(
    (id: string) => {
      if (toasts === undefined) setOwn((l) => l.filter((x) => x.id !== id));
      onDismiss?.(id);
    },
    [toasts, onDismiss],
  );
  const register = useCallback((id: string, c: Ctl | null) => {
    if (c) ctl.current.set(id, c);
    else ctl.current.delete(id);
  }, []);
  const release = useCallback((id: string) => {
    gone.current.add(id);
    bump();
  }, []);

  const dismissById = useCallback(
    (id: string) => {
      const c = ctl.current.get(id);
      if (c) c.eject();
      else remove(id);
    },
    [remove],
  );

  useImperativeHandle(
    ref,
    () => ({
      show: (t) => {
        const id = t.id ?? `toaster-${++n.current}`;
        // Slots full: the oldest slice is tossed out to make room.
        if (active.current.length >= slots) {
          const oldest = active.current[0];
          if (oldest) ctl.current.get(oldest)?.eject();
        }
        setOwn((l) => [...l.filter((x) => x.id !== id), { ...t, id }]);
        return id;
      },
      dismiss: (id) => dismissById(id),
      clear: () => ctl.current.forEach((c) => c.eject()),
    }),
    [dismissById, slots],
  );

  const pressLever = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    jolt.value = withDelay(120, withSequence(withTiming(1, { duration: 50 }), withSpring(0, { damping: 4, stiffness: 420, mass: 0.6 })));
    setTimeout(() => ctl.current.forEach((c) => c.push()), 90);
    lever.value = withSequence(
      withTiming(1, { duration: 130, easing: Easing.in(Easing.quad) }),
      withDelay(420, withSpring(0, { damping: 9, stiffness: 200, mass: 0.7 })),
    );
    setTimeout(() => {
      busy.current = false;
    }, 800);
  }, [jolt, lever]);

  const turnDial = useCallback(() => {
    setLevel((l) => (l >= 5 ? 1 : l + 1));
  }, []);

  // Slot assignment: free slot if there is one, otherwise the toast waits.
  const ids = new Set(list.map((t) => t.id));
  slotOf.current.forEach((_, k) => {
    if (!ids.has(k)) slotOf.current.delete(k);
  });
  gone.current.forEach((k) => {
    if (!ids.has(k)) gone.current.delete(k);
  });
  list.forEach((t) => {
    if (slotOf.current.has(t.id)) return;
    const used = new Set<number>();
    slotOf.current.forEach((s, k) => {
      if (!gone.current.has(k)) used.add(s);
    });
    for (let i = 0; i < slots; i++) {
      if (!used.has(i)) {
        slotOf.current.set(t.id, i);
        break;
      }
    }
  });
  const act = list.filter((t) => slotOf.current.has(t.id) && !gone.current.has(t.id)).map((t) => t.id);
  active.current = act;

  // Geometry
  const bodyX = 8;
  const bodyW = width - 16;
  const bodyBottom = height - FEET;
  const frontTop = bodyBottom - BH;
  const topY = frontTop - TF;
  const sy = frontTop - 13;
  const slotW = (bodyW - PAD * 2 - GAP * (slots - 1)) / slots;
  const sw = Math.min(slotW - 4, 132);
  const slotCx = (i: number) => bodyX + PAD + slotW / 2 + i * (slotW + GAP);

  const art = useMemo(() => {
    const r = rng(11);
    const brush: { x: number; y: number }[] = [];
    for (let i = 0; i < 140; i++) brush.push({ x: bodyX + 10 + r() * (bodyW - 20), y: frontTop + 6 + r() * (BH - 14) });
    return { brush };
  }, [bodyW, frontTop]);

  const jStyle = useAnimatedStyle(() => ({ transform: [{ translateY: jolt.value * 3 }] }));
  const dialStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${dial.value}deg` }] }));
  const leverStyle = useAnimatedStyle(() => ({ transform: [{ translateY: lever.value * 62 }] }));

  const dialCx = bodyX + 52;
  const dialCy = frontTop + 76;
  const trackX = bodyX + bodyW - 44;
  const trackY = frontTop + 24;
  const trackH = 104;

  const ticks = useMemo(() => {
    const p = Skia.PathBuilder.Make();
    for (let i = 0; i < 5; i++) {
      const a = ((-104 + i * 52) * Math.PI) / 180;
      const r1 = 33;
      const r2 = i % 2 === 0 ? 40 : 38;
      p.moveTo(dialCx + Math.sin(a) * r1, dialCy - Math.cos(a) * r1);
      p.lineTo(dialCx + Math.sin(a) * r2, dialCy - Math.cos(a) * r2);
    }
    return p.build();
  }, [dialCx, dialCy]);

  return (
    <View pointerEvents="box-none" style={[{ width, height }, style]}>
      <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, jStyle]}>
        {/* back: table shadow, body, top face with the slot openings */}
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Oval x={bodyX - 4} y={bodyBottom - 14} width={bodyW + 8} height={30} color="rgba(0,0,0,0.5)">
            <Blur blur={7} />
          </Oval>
          {[bodyX + 26, bodyX + bodyW - 56].map((x) => (
            <RoundedRect key={x} x={x} y={bodyBottom - 2} width={30} height={FEET + 2} r={4} color="#16181b" />
          ))}
          <RoundedRect x={bodyX} y={topY} width={bodyW} height={bodyBottom - topY} r={26}>
            <LinearGradient start={vec(0, topY)} end={vec(0, frontTop)} colors={["#9aa2aa", "#dfe3e7"]} />
          </RoundedRect>
          {Array.from({ length: slots }).map((_, i) => {
            const x = slotCx(i) - slotW / 2 + 1;
            return (
              <Group key={i}>
                <RoundedRect x={x} y={sy - 10} width={slotW - 2} height={16} r={7} color="#08090b" />
                <RoundedRect x={x + 3} y={sy - 8} width={slotW - 8} height={9} r={4}>
                  <LinearGradient start={vec(0, sy - 8)} end={vec(0, sy + 1)} colors={["#000000", "#2a1208"]} />
                </RoundedRect>
                <RoundedRect x={x + 8} y={sy - 4} width={slotW - 18} height={2.4} r={1.2} color="rgba(255,106,31,0.5)" />
                <RoundedRect x={x} y={sy - 10} width={slotW - 2} height={16} r={7} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.35)" />
              </Group>
            );
          })}
        </Canvas>

        {/* the slices, rising out of the slots */}
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {list.map((t) => {
            const slot = slotOf.current.get(t.id);
            if (slot === undefined) return null;
            const isGone = gone.current.has(t.id);
            const idx = act.indexOf(t.id);
            const rank = isGone ? 0 : act.length - 1 - idx;
            const order = initial.current!.get(t.id);
            return (
              <Slice
                key={t.id}
                toast={t}
                cx={slotCx(slot)}
                sy={sy}
                sw={sw}
                rank={rank}
                level={level}
                delay={order !== undefined ? order * 300 : 220}
                duration={duration}
                register={register}
                onRelease={release}
                onRemove={remove}
              />
            );
          })}
        </View>

        {/* front: lip of the slots, brushed chrome face, reflections */}
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Group clip={rect(0, sy, width, height - sy)}>
            <RoundedRect x={bodyX} y={topY} width={bodyW} height={bodyBottom - topY} r={26}>
              <LinearGradient start={vec(0, sy)} end={vec(0, frontTop)} colors={["#cfd4d9", "#f6f8fa"]} />
            </RoundedRect>
            {/* shadow where the toast goes into the slot */}
            {Array.from({ length: slots }).map((_, i) => (
              <RoundedRect r={0} key={i} x={slotCx(i) - slotW / 2 + 5} y={sy} width={slotW - 10} height={5}>
                <LinearGradient start={vec(0, sy)} end={vec(0, sy + 5)} colors={["rgba(0,0,0,0.55)", "rgba(0,0,0,0)"]} />
              </RoundedRect>
            ))}
            {/* front face */}
            <RoundedRect x={bodyX} y={frontTop} width={bodyW} height={BH} r={24}>
              <LinearGradient
                start={vec(bodyX, 0)}
                end={vec(bodyX + bodyW, 0)}
                colors={["#7c838a", "#c9ced3", "#f4f6f8", "#aeb4ba", "#8a9097", "#cdd2d7", "#f1f3f5", "#8b9199"]}
                positions={[0, 0.1, 0.22, 0.38, 0.55, 0.72, 0.88, 1]}
              />
            </RoundedRect>
            <Points points={art.brush} mode="points" style="stroke" strokeCap="round" strokeWidth={1} color="rgba(255,255,255,0.22)" />
            {/* the room, reflected */}
            <Path
              path={Skia.PathBuilder.Make()
                .moveTo(bodyX + 86, frontTop + 4)
                .lineTo(bodyX + 124, frontTop + 4)
                .lineTo(bodyX + 78, frontTop + BH)
                .lineTo(bodyX + 40, frontTop + BH)
                .close()
                .build()}
              color="rgba(255,255,255,0.3)"
            />
            <Path
              path={Skia.PathBuilder.Make()
                .moveTo(bodyX + 136, frontTop + 4)
                .lineTo(bodyX + 150, frontTop + 4)
                .lineTo(bodyX + 104, frontTop + BH)
                .lineTo(bodyX + 90, frontTop + BH)
                .close()
                .build()}
              color="rgba(255,255,255,0.22)"
            />
            <RoundedRect r={0} x={bodyX} y={frontTop + BH * 0.5} width={bodyW} height={9}>
              <LinearGradient start={vec(0, frontTop + BH * 0.5)} end={vec(0, frontTop + BH * 0.5 + 9)} colors={["rgba(30,40,50,0)", "rgba(30,40,50,0.22)", "rgba(30,40,50,0)"]} />
            </RoundedRect>
            <RoundedRect r={0} x={bodyX} y={frontTop} width={bodyW} height={BH}>
              <LinearGradient start={vec(0, frontTop)} end={vec(0, bodyBottom)} colors={["rgba(255,255,255,0.0)", "rgba(0,0,0,0.0)", "rgba(10,14,20,0.4)"]} positions={[0, 0.55, 1]} />
            </RoundedRect>
            {/* edges */}
            <Path path={Skia.PathBuilder.Make().moveTo(bodyX + 22, frontTop).lineTo(bodyX + bodyW - 22, frontTop).build()} style="stroke" strokeWidth={1.6} color="rgba(255,255,255,0.9)" />
            <Path path={Skia.PathBuilder.Make().moveTo(bodyX + 22, frontTop + 1.6).lineTo(bodyX + bodyW - 22, frontTop + 1.6).build()} style="stroke" strokeWidth={1} color="rgba(40,48,56,0.35)" />
            <RoundedRect x={bodyX + 0.5} y={topY + 0.5} width={bodyW - 1} height={bodyBottom - topY - 1} r={25.5} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.45)" />

            {/* dial */}
            <Circle cx={dialCx} cy={dialCy + 2} r={30} color="rgba(0,0,0,0.3)">
              <Blur blur={3} />
            </Circle>
            <Circle cx={dialCx} cy={dialCy} r={28}>
              <LinearGradient start={vec(dialCx - 20, dialCy - 24)} end={vec(dialCx + 20, dialCy + 26)} colors={["#f7f9fb", "#8b9299", "#d9dde1"]} />
            </Circle>
            <Circle cx={dialCx} cy={dialCy} r={22}>
              <RadialGradient c={vec(dialCx - 7, dialCy - 9)} r={32} colors={["#5a5f66", "#202327", "#0c0d0f"]} positions={[0, 0.55, 1]} />
            </Circle>
            <Path path={ticks} style="stroke" strokeWidth={1.8} strokeCap="round" color="rgba(25,28,32,0.85)" />
            <Oval x={dialCx - 13} y={dialCy - 19} width={16} height={7} color="rgba(255,255,255,0.22)">
              <Blur blur={1.5} />
            </Oval>

            {/* lever track */}
            <RoundedRect x={trackX - 9} y={trackY - 8} width={18} height={trackH + 16} r={9}>
              <LinearGradient start={vec(trackX - 9, 0)} end={vec(trackX + 9, 0)} colors={["#7e858c", "#e9ecef", "#9aa1a8"]} />
            </RoundedRect>
            <RoundedRect x={trackX - 5} y={trackY - 4} width={10} height={trackH + 8} r={5}>
              <LinearGradient start={vec(trackX - 5, 0)} end={vec(trackX + 5, 0)} colors={["#050607", "#1c1f22", "#050607"]} />
            </RoundedRect>

            {/* badge */}
            <RoundedRect x={bodyX + bodyW / 2 - 40} y={frontTop + 22} width={80} height={20} r={10}>
              <LinearGradient start={vec(0, frontTop + 22)} end={vec(0, frontTop + 42)} colors={["#4d535a", "#2a2e33"]} />
            </RoundedRect>
            <Circle cx={bodyX + bodyW / 2 + 28} cy={frontTop + 32} r={3}>
              <RadialGradient c={vec(bodyX + bodyW / 2 + 27, frontTop + 31)} r={4} colors={["#ffd9b0", "#ff6a1f", "#7a2400"]} />
            </Circle>
          </Group>
        </Canvas>

        {/* dial pointer */}
        <Animated.View pointerEvents="none" style={[styles.dialPointer, { left: dialCx - 28, top: dialCy - 28 }, dialStyle]}>
          <View style={styles.pointerBar} />
        </Animated.View>
        <View pointerEvents="none" style={[styles.badge, { left: bodyX + bodyW / 2 - 40, top: frontTop + 22 }]}>
          <Text style={styles.badgeText}>GLINT</Text>
        </View>

        {/* lever */}
        <Animated.View pointerEvents="none" style={[styles.leverKnob, { left: trackX - 19, top: trackY - 10 }, leverStyle]}>
          <Canvas style={{ width: 38, height: 28 }} pointerEvents="none">
            <RoundedRect x={1} y={5} width={36} height={22} r={9} color="rgba(0,0,0,0.35)">
              <Blur blur={2} />
            </RoundedRect>
            <RoundedRect x={1} y={1} width={36} height={22} r={9}>
              <LinearGradient start={vec(0, 1)} end={vec(0, 23)} colors={["#4a4f55", "#14161a", "#050506"]} positions={[0, 0.5, 1]} />
            </RoundedRect>
            <RoundedRect x={5} y={3} width={28} height={5} r={2.5} color="rgba(255,255,255,0.32)" />
            <Path path={Skia.PathBuilder.Make().moveTo(8, 13).lineTo(30, 13).moveTo(8, 17).lineTo(30, 17).build()} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.12)" />
          </Canvas>
        </Animated.View>
      </Animated.View>

      {/* touch targets: tap the dial to brown the toast, tap the lever to push it down */}
      <View style={[styles.hit, { left: dialCx - 36, top: dialCy - 36, width: 72, height: 72, borderRadius: 36 }]} onTouchEnd={turnDial} />
      <View style={[styles.hit, { left: trackX - 28, top: trackY - 20, width: 56, height: trackH + 50 }]} onTouchStart={pressLever} />
    </View>
  );
}

const styles = StyleSheet.create({
  slice: { position: "absolute" },
  sliceText: { position: "absolute", left: 0, right: 0, top: 26, alignItems: "center", gap: 3 },
  chip: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "rgba(255,255,255,0.75)" },
  chipText: { fontSize: 12 },
  title: { fontSize: 12.5, lineHeight: 14, fontWeight: "800", textAlign: "center" },
  message: { fontSize: 10.5, lineHeight: 12.5, textAlign: "center" },
  dialPointer: { position: "absolute", width: 56, height: 56, alignItems: "center" },
  pointerBar: { marginTop: 8, width: 4, height: 13, borderRadius: 2, backgroundColor: "#ff8a3d" },
  badge: { position: "absolute", width: 80, height: 20, alignItems: "center", justifyContent: "center" },
  badgeText: { color: "#c9ced3", fontSize: 9, fontWeight: "800", letterSpacing: 3.5, marginRight: 14 },
  leverKnob: { position: "absolute", width: 38, height: 28 },
  hit: { position: "absolute" },
});
