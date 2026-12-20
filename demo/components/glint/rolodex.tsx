import { useCallback, useRef } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

/**
 * Rolodex — a wheel of index cards seen side-on. The cards hang off a horizontal
 * axle, so the one in front is face-on and the ones above and below it tip away
 * and shrink into the depth, dimmer the further round they are. Drag up and
 * down to spin it: let go and it carries on with your momentum. A hard flick
 * blurs and streaks the cards; a slow drag falls into the nearest detent with
 * a mechanical overshoot, and the little pawls either side flick as each card
 * clicks past.
 *
 * `onChange` fires when a new card is in front. Inside a ScrollView the wheel
 * claims vertical drags through the responder system, so it still spins.
 *
 * Dependencies: react-native-reanimated
 */

export type RolodexItem = { title: string; subtitle?: string; color: string };

export type RolodexProps = {
  items?: RolodexItem[];
  /** Called when a new card settles (or slowly passes) the front. */
  onChange?: (index: number, item: RolodexItem) => void;
  /** Height of one card in px. */
  cardHeight?: number;
  /** Width of one card in px. Defaults to 2.3 x the height. */
  cardWidth?: number;
  /** Card shown at the start. */
  initialIndex?: number;
  style?: StyleProp<ViewStyle>;
};

const DEFAULT_ITEMS: RolodexItem[] = [
  { title: "Ada Lovelace", subtitle: "Analytical Engines · London", color: "#e11d48" },
  { title: "Grace Hopper", subtitle: "Compilers · Arlington", color: "#f97316" },
  { title: "Alan Turing", subtitle: "Computable numbers · Wilmslow", color: "#eab308" },
  { title: "Margaret Hamilton", subtitle: "Flight software · Cambridge", color: "#22c55e" },
  { title: "Katherine Johnson", subtitle: "Orbital mechanics · Hampton", color: "#06b6d4" },
  { title: "Claude Shannon", subtitle: "Information theory · Murray Hill", color: "#6366f1" },
  { title: "Hedy Lamarr", subtitle: "Frequency hopping · Vienna", color: "#d946ef" },
];

const STEP = Math.PI / 6; // angle between cards, 30 deg
const PERSP = 760;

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

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return { x: n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0, y: n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0 };
}

type CardProps = {
  item: RolodexItem;
  index: number;
  count: number;
  pos: SharedValue<number>;
  vel: SharedValue<number>;
  W: number;
  H: number;
  R: number;
  pitch: number;
  left: number;
  top: number;
};

function Card({ item, index, count, pos, vel, W, H, R, pitch, left, top }: CardProps) {
  const wrap = (p: number) => {
    "worklet";
    const r = index - p;
    return r - count * Math.round(r / count);
  };
  const body = useAnimatedStyle(() => {
    const th = wrap(pos.value) * STEP;
    const c = Math.cos(th);
    const sc = PERSP / (PERSP + R * (1 - c));
    return {
      opacity: Math.abs(th) < 1.5 ? Math.max(0, Math.min(1, (c - 0.1) * 2.4)) : 0,
      zIndex: Math.round(c * 1000),
      transform: [
        { perspective: PERSP },
        { translateY: R * Math.sin(th) * sc },
        { rotateX: `${-th}rad` },
        { scale: sc },
      ],
    };
  });
  const shade = useAnimatedStyle(() => {
    const c = Math.cos(wrap(pos.value) * STEP);
    return { opacity: Math.max(0, (1 - c) * 0.75) };
  });
  const content = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(0.65, Math.max(0, (Math.abs(vel.value) - 3) / 10)),
  }));
  const ghost1 = useAnimatedStyle(() => {
    const s = Math.min(1, Math.max(0, (Math.abs(vel.value) - 3) / 9));
    const g = Math.max(-H * 0.7, Math.min(H * 0.7, vel.value * pitch * 0.04));
    return { opacity: s * 0.4, transform: [{ translateY: g }] };
  });
  const ghost2 = useAnimatedStyle(() => {
    const s = Math.min(1, Math.max(0, (Math.abs(vel.value) - 3) / 9));
    const g = Math.max(-H * 1.3, Math.min(H * 1.3, vel.value * pitch * 0.085));
    return { opacity: s * 0.24, transform: [{ translateY: g }] };
  });

  const face = mix(item.color, "#fffaf0", 0.86);
  const ink = mix(item.color, "#000000", 0.78);
  const rad = Math.max(6, H * 0.09);
  return (
    <Animated.View style={[styles.card, { left, top, width: W, height: H, borderRadius: rad, backgroundColor: face }, body]}>
      <View style={[styles.tab, { backgroundColor: item.color, left: W * 0.08 }]}>
        <Text style={styles.tabText} numberOfLines={1}>
          {item.title.slice(0, 1).toUpperCase()}
        </Text>
      </View>
      <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: rad, backgroundColor: item.color }, ghost2]} />
      <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: rad, backgroundColor: item.color }, ghost1]} />
      <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: rad, backgroundColor: face, overflow: "hidden" }, content]}>
        <View style={[styles.band, { backgroundColor: item.color, width: H * 0.09 }]} />
        <View style={[styles.hole, { top: H / 2 - 5, left: H * 0.16 }]} />
        <View style={{ paddingLeft: H * 0.3, paddingRight: 12, paddingTop: H * 0.17 }}>
          <Text style={{ color: ink, fontSize: Math.max(13, H * 0.19), fontWeight: "800", letterSpacing: -0.3 }} numberOfLines={1}>
            {item.title}
          </Text>
          {item.subtitle ? (
            <Text style={{ color: mix(item.color, "#000000", 0.45), opacity: 0.75, fontSize: Math.max(10, H * 0.115), marginTop: 3 }} numberOfLines={1}>
              {item.subtitle}
            </Text>
          ) : null}
        </View>
        <View style={{ position: "absolute", left: H * 0.3, right: 14, bottom: H * 0.14 }}>
          <View style={[styles.rule, { backgroundColor: item.color }]} />
          <View style={[styles.rule, { backgroundColor: item.color, marginTop: H * 0.075, width: "62%" }]} />
        </View>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: rad, backgroundColor: "#000" }, shade]} />
    </Animated.View>
  );
}

function Pawl({ side, pos, y, H }: { side: "l" | "r"; pos: SharedValue<number>; y: number; H: number }) {
  const st = useAnimatedStyle(() => {
    const f = pos.value - Math.round(pos.value);
    const a = Math.min(1, Math.abs(f) * 2.4) * 34;
    return { transform: [{ rotate: `${side === "l" ? a : -a}deg` }] };
  });
  const w = Math.max(20, H * 0.26);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.pawl,
        { top: y - 3, width: w, [side === "l" ? "left" : "right"]: 2, transformOrigin: side === "l" ? "0% 50%" : "100% 50%" },
        side === "l" ? { borderTopRightRadius: 3, borderBottomRightRadius: 3 } : { borderTopLeftRadius: 3, borderBottomLeftRadius: 3 },
        st,
      ]}
    />
  );
}

function Streak({ i, n, pos, vel, pitch, CW, CH }: { i: number; n: number; pos: SharedValue<number>; vel: SharedValue<number>; pitch: number; CW: number; CH: number }) {
  const len = CH * 0.32;
  const st = useAnimatedStyle(() => {
    const M = CH + len;
    const y = ((((-pos.value * pitch * 1.7 + (i * M) / n * 1.37) % M) + M) % M) - len;
    return {
      opacity: Math.min(1, Math.max(0, (Math.abs(vel.value) - 5) / 9)) * 0.55,
      transform: [{ translateY: y }],
    };
  });
  const x = CW * (0.16 + 0.68 * (((i * 0.618) % 1) + 0.0));
  return <Animated.View pointerEvents="none" style={[styles.streak, { left: x, height: len }, st]} />;
}

export function Rolodex({ items = DEFAULT_ITEMS, onChange, cardHeight = 112, cardWidth, initialIndex = 0, style }: RolodexProps) {
  const list = items.length > 0 ? items : DEFAULT_ITEMS;
  const N = list.length;
  const H = cardHeight;
  const W = cardWidth ?? Math.round(H * 2.3);
  const R = H * 1.25;
  const pitch = R * STEP;
  const CW = W + 64;
  const CH = Math.round(H * 3.5);

  const pos = useSharedValue(initialIndex);
  const vel = useSharedValue(0); // items per second
  const dragging = useSharedValue(0);
  const curY = useSharedValue(0);
  const lastY = useSharedValue(0);
  const reported = useSharedValue(((initialIndex % N) + N) % N);

  const cbRef = useRef(onChange);
  cbRef.current = onChange;
  const listRef = useRef(list);
  listRef.current = list;
  const fire = useCallback((i: number) => {
    const l = listRef.current;
    cbRef.current?.(i, l[i]);
  }, []);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    if (dt <= 0) return;
    if (dragging.value === 1) {
      const dy = curY.value - lastY.value;
      lastY.value = curY.value;
      const dp = -dy / pitch;
      pos.value += dp;
      const inst = Math.max(-40, Math.min(40, dp / dt));
      vel.value += (inst - vel.value) * Math.min(1, dt * 14);
    } else {
      // Detent wheel: a periodic restoring force toward whole cards, light drag
      // at speed and heavy, underdamped drag when slow (so it overshoots, clicks back).
      const K = 190;
      const h = dt / 2;
      for (let s = 0; s < 2; s++) {
        const v = vel.value;
        const a = Math.abs(v);
        const slow = Math.min(1, Math.max(0, (4.8 - a) / 3.4));
        const c = 0.9 + 9.6 * slow * slow;
        const acc = (-K * Math.sin(2 * Math.PI * pos.value)) / (2 * Math.PI) - c * v;
        vel.value = v + acc * h;
        pos.value += vel.value * h;
      }
      const f = pos.value - Math.round(pos.value);
      if (Math.abs(vel.value) < 0.015 && Math.abs(f) < 0.0015) {
        vel.value = 0;
        pos.value = Math.round(pos.value);
      }
    }
    const idx = ((Math.round(pos.value) % N) + N) % N;
    if (idx !== reported.value && (Math.abs(vel.value) < 4 || (Math.abs(vel.value) < 0.05 && dragging.value === 0))) {
      reported.value = idx;
      runOnJS(fire)(idx);
    }
  });

  const start = useRef({ x: 0, y: 0 });
  const onStart = (e: GestureResponderEvent) => {
    const p = pt(e);
    start.current = p;
    curY.value = p.y;
    lastY.value = p.y;
    dragging.value = 1;
  };
  const onMove = (e: GestureResponderEvent) => {
    curY.value = pt(e).y;
  };
  const onEnd = () => {
    dragging.value = 0;
  };
  const captureVertical = (e: GestureResponderEvent) => {
    const p = pt(e);
    return Math.abs(p.y - start.current.y) >= Math.abs(p.x - start.current.x) * 0.8;
  };

  const flat = StyleSheet.flatten([{ width: CW, height: CH }, style]) as ViewStyle;
  const left = (CW - W) / 2;
  const top = (CH - H) / 2;
  const streaks = 9;

  return (
    <View
      style={flat}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponderCapture={captureVertical}
      onResponderGrant={() => true}
      onResponderTerminationRequest={() => false}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {list.map((it, i) => (
          <Card key={i} item={it} index={i} count={N} pos={pos} vel={vel} W={W} H={H} R={R} pitch={pitch} left={left} top={top} />
        ))}
        {Array.from({ length: streaks }, (_, i) => (
          <Streak key={i} i={i} n={streaks} pos={pos} vel={vel} pitch={pitch} CW={CW} CH={CH} />
        ))}
        <Pawl side="l" pos={pos} y={CH / 2} H={H} />
        <Pawl side="r" pos={pos} y={CH / 2} H={H} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: "absolute",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  tab: {
    position: "absolute",
    top: -14,
    height: 15,
    width: 52,
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    alignItems: "center",
    justifyContent: "center",
  },
  tabText: { color: "rgba(255,255,255,0.95)", fontSize: 9, fontWeight: "900" },
  band: { position: "absolute", left: 0, top: 0, bottom: 0 },
  hole: { position: "absolute", width: 10, height: 10, borderRadius: 5, backgroundColor: "#1c1917", opacity: 0.8 },
  rule: { height: 1.5, opacity: 0.28, borderRadius: 1 },
  pawl: { position: "absolute", height: 6, backgroundColor: "#c9ced4", borderWidth: 1, borderColor: "#6b7280" },
  streak: { position: "absolute", top: 0, width: 1.5, backgroundColor: "#ffffff", borderRadius: 1 },
});
