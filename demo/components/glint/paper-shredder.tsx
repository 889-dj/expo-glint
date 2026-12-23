import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, RoundedRect, rect, rrect, vec } from "@shopify/react-native-skia";
import { useHaptics } from "./use-haptics";

/**
 * PaperShredder — a desk shredder over a clear bin. Drag the card down into the
 * slot (or just tap it) and the motor grabs it: the cutter rollers turn, the
 * head hums, and the card comes out underneath in curling strips that drop into
 * the bin. A fresh card then slides into place.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type PaperShredderProps = {
  /** Called once a card has been fully shredded, with the running total. */
  onShredded?: (count: number) => void;
  /** Called when the motor grabs a card. */
  onFeed?: () => void;
  /** Heading printed on the card. */
  title?: string;
  /** Paper colour of the card and its strips. */
  cardColor?: string;
  /** Colour of the card's header band. */
  accentColor?: string;
  /** Colour of the shredder head. */
  bodyColor?: string;
  /** Time the motor takes to pull a whole card through, in ms. */
  feedDuration?: number;
  /** Bumps when the card is grabbed and when it is gone. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const W = 300;
const H = 470;
const CW = 156;
const CH = 118;
const CX = W / 2;
const CARD_X = CX - CW / 2;
const CARD_Y = 26;
const SLOT_Y = 178;
const REACH = SLOT_Y - (CARD_Y + CH); // travel before the card touches the slot
const END = REACH + CH; // travel at which the card is gone
const HEAD_X = 22;
const HEAD_W = W - HEAD_X * 2;
const HEAD_Y = 162;
const HEAD_H = 100;
const OUT_Y = HEAD_Y + HEAD_H - 4;
const FLOOR = 450;
const BAND = 30;
const STRIPS = 11;
const SW = CW / STRIPS;

// Fixed per-strip character so every curl is different but repeatable.
const CURL = Array.from({ length: STRIPS }, (_, i) => {
  const r = (n: number) => {
    const v = Math.sin((i + 1) * n) * 43758.5453;
    return v - Math.floor(v);
  };
  return { amp: 5 + r(12.9) * 9, freq: 0.045 + r(78.2) * 0.035, phase: r(39.4) * Math.PI * 2, drop: r(5.7) };
});

// Printed lines, measured from the top of the card: [y, left, right] in card px.
const INK: [number, number, number][] = [
  [48, 14, 142],
  [62, 14, 118],
  [76, 14, 134],
  [90, 14, 80],
];

/**
 * SVG path for every other strip (`parity`), limited to the part of the card
 * between `from` and `to` (measured down from its top).
 */
function stripPath(travel: number, fall: number, parity: number, from: number, to: number, ink: boolean) {
  "worklet";
  const len = Math.min(Math.max(travel - REACH, 0), CH);
  if (len < 1) return "M 0 0";
  let out = "";
  for (let i = parity; i < STRIPS; i += 2) {
    const c = CURL[i];
    const left = i * SW;
    if (ink) {
      let hit = false;
      for (let k = 0; k < INK.length; k++) {
        if (INK[k][1] < left + SW / 2 && INK[k][2] > left + SW / 2 && INK[k][0] >= from && INK[k][0] < to) hit = true;
      }
      if (!hit) continue;
    }
    // d is the distance below the cutters; the card's bottom edge leads.
    const d0 = Math.max(len - CH + from, 0);
    const d1 = Math.min(len - CH + to, len);
    if (d1 - d0 < 0.5) continue;
    const steps = Math.max(2, Math.ceil((d1 - d0) / 6));
    for (let s = 0; s <= steps; s++) {
      const d = d0 + ((d1 - d0) * s) / steps;
      const k = d / CH;
      const drop = fall * fall * (170 + c.drop * 90);
      let y = OUT_Y + d * (0.98 - c.drop * 0.16) - (1 - Math.cos(d * c.freq * 2)) * 3 * k + drop;
      let x = CARD_X + left + SW / 2 + Math.sin(d * c.freq + c.phase) * c.amp * k * (1 + fall) + (i - (STRIPS - 1) / 2) * 5 * k;
      const floor = FLOOR - 8 - c.drop * 20;
      if (y > floor) {
        // crumple into the heap
        x += Math.sin((y - floor) * 0.16 + c.phase) * 16;
        y = floor + Math.sin((y - floor) * 0.3 + i) * 5;
      }
      out += `${s === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)} `;
    }
  }
  return out || "M 0 0";
}

function Strips({
  travel,
  fall,
  paper,
  accent,
}: {
  travel: SharedValue<number>;
  fall: SharedValue<number>;
  paper: string;
  accent: string;
}) {
  const a = useDerivedValue(() => stripPath(travel.value, fall.value, 0, 0, CH, false));
  const b = useDerivedValue(() => stripPath(travel.value, fall.value, 1, 0, CH, false));
  const bandA = useDerivedValue(() => stripPath(travel.value, fall.value, 0, 0, BAND, false));
  const bandB = useDerivedValue(() => stripPath(travel.value, fall.value, 1, 0, BAND, false));
  const inkA = useDerivedValue(() => {
    let s = "";
    for (let k = 0; k < INK.length; k++) s += stripPath(travel.value, fall.value, 0, INK[k][0] - 2, INK[k][0] + 3, true) + " ";
    return s;
  });
  const inkB = useDerivedValue(() => {
    let s = "";
    for (let k = 0; k < INK.length; k++) s += stripPath(travel.value, fall.value, 1, INK[k][0] - 2, INK[k][0] + 3, true) + " ";
    return s;
  });
  const opacity = useDerivedValue(() => 1 - Math.max(0, (fall.value - 0.75) / 0.25));
  const sw = SW - 2.4;
  const layer = (p: SharedValue<string>, band: SharedValue<string>, ink: SharedValue<string>, shade: number) => (
    <>
      <Path path={p} style="stroke" strokeWidth={sw} strokeJoin="round" color="rgba(0,0,0,0.45)" transform={[{ translateX: 2 }, { translateY: 2 }]} />
      <Path path={p} style="stroke" strokeWidth={sw} strokeJoin="round" color={paper} />
      <Path path={band} style="stroke" strokeWidth={sw} strokeJoin="round" color={accent} />
      <Path path={ink} style="stroke" strokeWidth={sw} color="rgba(40,36,30,0.45)" />
      {shade > 0 ? <Path path={p} style="stroke" strokeWidth={sw} strokeJoin="round" color={`rgba(0,0,0,${shade})`} /> : null}
      <Path path={p} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.55)" transform={[{ translateX: -sw / 2 + 1.2 }]} />
    </>
  );
  return (
    <Group opacity={opacity}>
      {layer(b, bandB, inkB, 0.22)}
      {layer(a, bandA, inkA, 0)}
    </Group>
  );
}

const WIN = { x: 58, y: HEAD_Y + 38, w: W - 116, h: 40 };

// Cutter teeth visible on a roller turned to `angle`.
function teeth(angle: number, cy: number) {
  "worklet";
  let out = "";
  for (let j = 0; j < 15; j++) {
    const x = WIN.x + 6 + j * 11.8;
    for (let k = 0; k < 5; k++) {
      const th = angle + (k * Math.PI * 2) / 5 + j * 0.55;
      if (Math.cos(th) <= 0.1) continue;
      const y = cy + Math.sin(th) * 8;
      out += `M ${x.toFixed(1)} ${y.toFixed(1)} l 7 ${(Math.cos(th) * 1.6).toFixed(1)} `;
    }
  }
  return out || "M 0 0";
}

// Pile of old strips; each shredded card adds a layer.
const PILE = Array.from({ length: 70 }, (_, i) => {
  const r = (n: number) => {
    const v = Math.sin((i + 3) * n) * 9631.17;
    return v - Math.floor(v);
  };
  const x = 62 + r(17.3) * 176;
  const y = FLOOR - 5 - Math.floor(i / 14) * 7 - r(3.1) * 9;
  const dx = (r(51.7) - 0.5) * 34;
  return `M ${x - dx / 2} ${y} q ${dx / 2} ${(r(8.8) - 0.5) * 18} ${dx} ${(r(23.9) - 0.5) * 8}`;
});

export function PaperShredder({
  onShredded,
  onFeed,
  title = "CONFIDENTIAL",
  cardColor = "#f4efe2",
  accentColor = "#ef4444",
  bodyColor = "#3f4249",
  feedDuration = 1700,
  haptics = true,
  style,
}: PaperShredderProps) {
  const buzz = useHaptics(haptics);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const total = useRef(0);
  const travel = useSharedValue(0);
  const fall = useSharedValue(0);
  const spin = useSharedValue(0);
  const hum = useSharedValue(0);
  const appear = useSharedValue(1);
  const g = useRef({ active: false, busy: false, y0: 0, moved: 0, bit: false });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const onShreddedRef = useRef(onShredded);
  onShreddedRef.current = onShredded;

  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (ms: number, fn: () => void) => timers.current.push(setTimeout(fn, ms));

  const feed = () => {
    const d = g.current;
    if (d.busy) return;
    d.busy = true;
    setBusy(true);
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const from = Math.min(Math.max(travel.value, 0), END);
    const ms = Math.max(200, (feedDuration * (END - from)) / END);
    cancelAnimation(travel);
    travel.value = withTiming(END, { duration: ms, easing: Easing.linear });
    spin.value = withTiming(spin.value + ms * 0.012, { duration: ms + 180, easing: Easing.out(Easing.sin) });
    hum.value = withTiming(1, { duration: 120 });
    buzz("medium");
    onFeed?.();
    later(ms, () => {
      hum.value = withTiming(0, { duration: 200 });
      fall.value = withTiming(1, { duration: 850, easing: Easing.linear });
      total.current += 1;
      buzz("success");
      onShreddedRef.current?.(total.current);
    });
    later(ms + 880, () => {
      setCount(total.current);
      appear.value = 0;
      travel.value = 0;
      fall.value = 0;
      appear.value = withSpring(1, { damping: 16, stiffness: 160, mass: 0.7 });
      d.busy = false;
      setBusy(false);
    });
  };

  const onStart = (e: GestureResponderEvent) => {
    const d = g.current;
    const { locationX, locationY, pageY } = e.nativeEvent;
    if (d.busy || locationY > HEAD_Y + HEAD_H || locationX < HEAD_X || locationX > W - HEAD_X) return;
    d.active = true;
    d.bit = false;
    d.y0 = pageY;
    d.moved = 0;
    cancelAnimation(travel);
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (!d.active || d.busy) return;
    const dy = e.nativeEvent.pageY - d.y0;
    d.moved = Math.max(d.moved, Math.abs(dy));
    const next = Math.min(Math.max(dy, -14), REACH + CH * 0.5);
    travel.value = next;
    if (next > REACH) spin.value = (next - REACH) * 0.12;
    if (!d.bit && next > REACH + 2) {
      d.bit = true;
      buzz("light");
    }
    if (next > REACH + CH * 0.3) {
      d.active = false;
      feed();
    }
  };
  const onEnd = () => {
    const d = g.current;
    if (!d.active) return;
    d.active = false;
    if (d.moved < 8 || travel.value > REACH + 6) feed();
    else travel.value = withSpring(0, { damping: 18, stiffness: 220, overshootClamping: true });
  };
  const onCancel = () => {
    if (!g.current.active) return;
    g.current.active = false;
    travel.value = withSpring(0, { damping: 18, stiffness: 220, overshootClamping: true });
  };

  const cardStyle = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(appear.value, 0), 1),
    transform: [
      { translateY: travel.value - (1 - appear.value) * 40 },
      { translateX: Math.sin(travel.value * 0.9) * hum.value * 0.8 },
    ],
  }));
  const headStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: Math.sin(travel.value * 1.9) * hum.value * 1.1 }],
  }));

  const teethTop = useDerivedValue(() => teeth(spin.value, WIN.y + 11));
  const teethBot = useDerivedValue(() => teeth(-spin.value + 1.3, WIN.y + 29));
  const running = useDerivedValue(() => hum.value);
  const standby = useDerivedValue(() => 1 - hum.value);

  return (
    <View
      style={[{ width: W, height: H }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onCancel}
      accessible
      accessibilityRole="button"
      accessibilityLabel="Shred the card"
      onAccessibilityTap={feed}
    >
      {/* bin, old clippings and the fresh strips */}
      <Canvas pointerEvents="none" style={styles.fill}>
        <RoundedRect x={48} y={FLOOR - 2} width={W - 96} height={14} r={7} color="rgba(0,0,0,0.7)">
          <BlurMask blur={8} style="normal" />
        </RoundedRect>
        <RoundedRect x={40} y={OUT_Y - 20} width={W - 80} height={FLOOR - OUT_Y + 26} r={18}>
          <LinearGradient start={vec(40, 0)} end={vec(W - 40, 0)} colors={["#23252c", "#14151a", "#202228"]} />
        </RoundedRect>
        {PILE.slice(0, Math.min(count, 5) * 14).map((p, i) => (
          <Path key={i} path={p} style="stroke" strokeWidth={6} color={i % 9 === 0 ? accentColor : cardColor} opacity={0.55 + (i % 4) * 0.12} />
        ))}
        <Group clip={rect(0, OUT_Y, W, H - OUT_Y)}>
          <Strips travel={travel} fall={fall} paper={cardColor} accent={accentColor} />
        </Group>
        {/* clear front of the bin */}
        <RoundedRect x={40} y={OUT_Y - 20} width={W - 80} height={FLOOR - OUT_Y + 26} r={18}>
          <LinearGradient
            start={vec(40, 0)}
            end={vec(W - 40, 0)}
            colors={["rgba(255,255,255,0.11)", "rgba(255,255,255,0.01)", "rgba(255,255,255,0.01)", "rgba(255,255,255,0.07)"]}
            positions={[0, 0.2, 0.8, 1]}
          />
        </RoundedRect>
        <RoundedRect x={40.5} y={OUT_Y - 20} width={W - 81} height={FLOOR - OUT_Y + 25.5} r={18} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.16)" />
        <RoundedRect x={50} y={OUT_Y + 14} width={5} height={FLOOR - OUT_Y - 30} r={2.5} color="rgba(255,255,255,0.09)" />
      </Canvas>

      {/* shredder head */}
      <Animated.View pointerEvents="none" style={[styles.fill, headStyle]}>
        <Canvas style={styles.fill}>
          <RoundedRect x={HEAD_X + 6} y={HEAD_Y + 12} width={HEAD_W - 12} height={HEAD_H} r={20} color="rgba(0,0,0,0.6)">
            <BlurMask blur={12} style="normal" />
          </RoundedRect>
          <RoundedRect x={HEAD_X} y={HEAD_Y} width={HEAD_W} height={HEAD_H} r={20} color={bodyColor} />
          <RoundedRect x={HEAD_X} y={HEAD_Y} width={HEAD_W} height={HEAD_H} r={20}>
            <LinearGradient
              start={vec(0, HEAD_Y)}
              end={vec(0, HEAD_Y + HEAD_H)}
              colors={["rgba(255,255,255,0.3)", "rgba(255,255,255,0.08)", "rgba(0,0,0,0.12)", "rgba(0,0,0,0.48)"]}
              positions={[0, 0.28, 0.6, 1]}
            />
          </RoundedRect>
          <RoundedRect x={HEAD_X + 0.75} y={HEAD_Y + 0.75} width={HEAD_W - 1.5} height={HEAD_H - 1.5} r={19.5} style="stroke" strokeWidth={1.5}>
            <LinearGradient start={vec(0, HEAD_Y)} end={vec(0, HEAD_Y + HEAD_H)} colors={["rgba(255,255,255,0.5)", "rgba(255,255,255,0.03)", "rgba(0,0,0,0.5)"]} />
          </RoundedRect>
          {/* slot */}
          <RoundedRect x={CARD_X - 11} y={SLOT_Y - 4} width={CW + 22} height={10} r={5} color="#050506" />
          <RoundedRect x={CARD_X - 11} y={SLOT_Y - 4} width={CW + 22} height={10} r={5} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.22)" />
          {/* roller window */}
          <RoundedRect x={WIN.x - 3} y={WIN.y - 3} width={WIN.w + 6} height={WIN.h + 6} r={10} color="rgba(0,0,0,0.55)" />
          <Group clip={rrect(rect(WIN.x, WIN.y, WIN.w, WIN.h), 8, 8)}>
            <RoundedRect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} r={0} color="#08090b" />
            {[WIN.y + 1, WIN.y + 19].map((y) => (
              <RoundedRect key={y} x={WIN.x} y={y} width={WIN.w} height={20} r={4}>
                <LinearGradient start={vec(0, y)} end={vec(0, y + 20)} colors={["#22252b", "#aeb4bf", "#6c727d", "#1a1c21"]} positions={[0, 0.3, 0.55, 1]} />
              </RoundedRect>
            ))}
            <Path path={teethTop} style="stroke" strokeWidth={2.4} color="#1b1d22" />
            <Path path={teethBot} style="stroke" strokeWidth={2.4} color="#1b1d22" />
            <RoundedRect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} r={0}>
              <LinearGradient
                start={vec(WIN.x, WIN.y)}
                end={vec(WIN.x + WIN.w * 0.6, WIN.y + WIN.h * 2)}
                colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.14)", "rgba(255,255,255,0)"]}
                positions={[0.25, 0.4, 0.55]}
              />
            </RoundedRect>
          </Group>
          {/* status lamp */}
          <Circle cx={HEAD_X + 18} cy={WIN.y + 20} r={4} color="#0b0c0e" />
          <Group opacity={standby}>
            <Circle cx={HEAD_X + 18} cy={WIN.y + 20} r={3} color="#22c55e" />
          </Group>
          <Group opacity={running}>
            <Circle cx={HEAD_X + 18} cy={WIN.y + 20} r={8} color="#f59e0b" opacity={0.6}>
              <BlurMask blur={5} style="normal" />
            </Circle>
            <Circle cx={HEAD_X + 18} cy={WIN.y + 20} r={3} color="#fbbf24" />
          </Group>
          {/* exit mouth */}
          <RoundedRect x={CARD_X - 6} y={HEAD_Y + HEAD_H - 7} width={CW + 12} height={6} r={3} color="#050506" />
        </Canvas>
        <Text style={[styles.counter, { left: W - HEAD_X - 32, top: WIN.y + 12 }]}>{String(count % 100).padStart(2, "0")}</Text>
      </Animated.View>

      {/* the card, cut off at the slot */}
      <View pointerEvents="none" style={styles.mouth}>
        <Animated.View style={[styles.card, cardStyle]}>
          <Canvas style={styles.fill}>
            <RoundedRect x={0} y={0} width={CW} height={CH} r={6} color={cardColor} />
            <Group clip={rrect(rect(0, 0, CW, CH), 6, 6)}>
              <RoundedRect x={0} y={0} width={CW} height={BAND} r={0} color={accentColor} />
              {INK.map(([y, a, b]) => (
                <RoundedRect key={y} x={a} y={y - 2} width={b - a} height={5} r={2.5} color="rgba(40,36,30,0.35)" />
              ))}
              <Circle cx={128} cy={96} r={12} style="stroke" strokeWidth={2.5} color={accentColor} opacity={0.6} />
              <RoundedRect x={0} y={0} width={CW} height={CH} r={0}>
                <LinearGradient start={vec(0, 0)} end={vec(CW, CH)} colors={["rgba(255,255,255,0.25)", "rgba(255,255,255,0)", "rgba(60,45,20,0.14)"]} />
              </RoundedRect>
            </Group>
          </Canvas>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
        </Animated.View>
      </View>
      {/* front lip of the slot, over the card */}
      <View pointerEvents="none" style={styles.lip} />

      <Text style={styles.hint}>{busy ? "Shredding…" : "Drag the card into the slot, or tap it"}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { position: "absolute", left: 0, top: 0, width: W, height: H },
  mouth: { position: "absolute", left: 0, top: 0, width: W, height: SLOT_Y + 1, overflow: "hidden" },
  card: { position: "absolute", left: CARD_X, top: CARD_Y, width: CW, height: CH },
  lip: { position: "absolute", left: CARD_X - 9, top: SLOT_Y + 1, width: CW + 18, height: 2, borderRadius: 1, backgroundColor: "rgba(255,255,255,0.2)" },
  title: { position: "absolute", left: 0, right: 0, top: 8, textAlign: "center", color: "#fff", fontSize: 12, fontWeight: "800", letterSpacing: 2 },
  counter: { position: "absolute", width: 24, textAlign: "center", color: "rgba(255,255,255,0.55)", fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  hint: { position: "absolute", left: 0, right: 0, bottom: 0, textAlign: "center", color: "#71717a", fontSize: 12, pointerEvents: "none" },
});
