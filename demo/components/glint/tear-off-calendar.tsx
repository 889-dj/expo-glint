import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * TearOffCalendar — a day-a-page desk pad. Drag the top page down and it rips
 * along the perforation, starting on the side you grabbed; pull far enough (or
 * let go past the threshold) and it comes away, flutters to the floor and
 * leaves the next date on the pad. Let go early and the page settles back.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type TearOffCalendarProps = {
  /** Date on the first page. Defaults to today. */
  startDate?: Date;
  /** Called after a page is torn off, with the date now showing. */
  onTear?: (date: Date) => void;
  /** Width of the pad in px; the height follows. */
  width?: number;
  /** Colour of the binding and the month lettering. */
  color?: string;
  /** Paper colour. */
  paperColor?: string;
  /** Colour of the day number. */
  inkColor?: string;
  /** Fraction (0..1) of the tear needed before it rips free on release. */
  threshold?: number;
  /** Perforations ticking as they tear, and the final rip. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const MONTHS = [
  "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
  "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER",
];
const WEEKDAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

const HEAD = 54; // binding height
const PAD = 18; // canvas margin for shadows
const TICKS = 8;
const TILT = 11; // degrees the page swings while still hanging on one corner
const FALL_MS = 1500;

// One fixed ragged line, shared by the page's top edge and the stub left behind.
const JAG = (() => {
  let s = 4211;
  const out: number[] = [];
  for (let k = 0; k <= 34; k++) {
    s = (s * 16807) % 2147483647;
    out.push((k % 2 ? 1 : -1) * (0.6 + (s / 2147483647) * 2.2));
  }
  return out;
})();
const EDGE = 8; // y of the tear line below the binding

function pagePath(w: number, h: number) {
  const b = Skia.PathBuilder.Make();
  const n = JAG.length - 1;
  b.moveTo(0, EDGE + JAG[0]);
  for (let k = 1; k <= n; k++) b.lineTo((w * k) / n, EDGE + JAG[k]);
  b.lineTo(w, h - 8);
  b.quadTo(w, h, w - 8, h);
  b.lineTo(8, h);
  b.quadTo(0, h, 0, h - 8);
  b.close();
  return b.build();
}

function stubPath(w: number) {
  const b = Skia.PathBuilder.Make();
  const n = JAG.length - 1;
  b.moveTo(0, 0);
  b.lineTo(w, 0);
  for (let k = n; k >= 0; k--) b.lineTo((w * k) / n, EDGE + JAG[k]);
  b.close();
  return b.build();
}

export function TearOffCalendar({
  startDate,
  onTear,
  width = 232,
  color = "#d9382f",
  paperColor = "#fbf6ea",
  inkColor = "#22201d",
  threshold = 0.5,
  haptics = true,
  style,
}: TearOffCalendarProps) {
  const W = width;
  const pageH = Math.round(W * 1.14);
  const H = HEAD + pageH + 14;

  const [today] = useState(() => new Date());
  const base = startDate ?? today;
  const dateAt = (i: number) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);

  const [index, setIndex] = useState(0);
  const [falling, setFalling] = useState<number[]>([]);
  const indexRef = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const tear = () => {
    const gone = indexRef.current;
    indexRef.current = gone + 1;
    setIndex(gone + 1);
    setFalling((f) => [...f, gone]);
    timers.current.push(setTimeout(() => setFalling((f) => f.filter((i) => i !== gone)), FALL_MS + 80));
    onTear?.(dateAt(gone + 1));
  };

  const stub = useMemo(() => stubPath(W), [W]);
  const pages = [...falling, index, index + 1];

  return (
    <View style={[{ width: W, height: H }, style]}>
      {/* backing board and the thickness of the pad */}
      <Canvas pointerEvents="none" style={{ position: "absolute", left: -PAD, top: -PAD, width: W + PAD * 2, height: H + PAD * 2 }}>
        <RoundedRect x={PAD - 6} y={PAD + 12} width={W + 12} height={H - 6} r={12} color="rgba(0,0,0,0.6)">
          <BlurMask blur={10} style="normal" />
        </RoundedRect>
        <RoundedRect x={PAD - 6} y={PAD + 4} width={W + 12} height={H - 2} r={12}>
          <LinearGradient start={vec(0, PAD)} end={vec(0, PAD + H)} colors={["#4a3a2c", "#2a2018"]} />
        </RoundedRect>
        {[4, 3, 2, 1].map((k) => (
          <RoundedRect
            key={k}
            x={PAD + k * 0.8}
            y={PAD + HEAD}
            width={W - k * 1.6}
            height={pageH + k * 2.6}
            r={8}
            color={k % 2 ? "#d9d1bf" : "#ece5d3"}
          />
        ))}
      </Canvas>

      {pages.map((i) => (
        <Page
          key={i}
          role={i < index ? "falling" : i === index ? "top" : "under"}
          date={dateAt(i)}
          order={i}
          width={W}
          height={pageH}
          color={color}
          paperColor={paperColor}
          inkColor={inkColor}
          threshold={threshold}
          haptics={haptics}
          onRip={tear}
        />
      ))}

      {/* what stays behind on the binding */}
      <Canvas pointerEvents="none" style={{ position: "absolute", left: 0, top: HEAD, width: W, height: 16, zIndex: 20 }}>
        <Path path={stub} color={paperColor} />
        <Path path={stub} color="rgba(120,95,55,0.16)" />
        {Array.from({ length: 22 }, (_, k) => (
          <Circle key={k} cx={((k + 0.5) * W) / 22} cy={EDGE - 3} r={1.2} color="rgba(60,40,20,0.4)" />
        ))}
      </Canvas>

      <Canvas
        pointerEvents="none"
        style={{ position: "absolute", left: -PAD, top: -PAD, width: W + PAD * 2, height: HEAD + PAD * 2, zIndex: 30 }}
      >
        <RoundedRect x={PAD - 2} y={PAD + 5} width={W + 4} height={HEAD} r={8} color="rgba(0,0,0,0.35)">
          <BlurMask blur={5} style="normal" />
        </RoundedRect>
        <RoundedRect x={PAD - 2} y={PAD} width={W + 4} height={HEAD} r={8} color={color} />
        <RoundedRect x={PAD - 2} y={PAD} width={W + 4} height={HEAD} r={8}>
          <LinearGradient
            start={vec(0, PAD)}
            end={vec(0, PAD + HEAD)}
            colors={["rgba(255,255,255,0.3)", "rgba(255,255,255,0.02)", "rgba(0,0,0,0.28)"]}
          />
        </RoundedRect>
        <RoundedRect x={PAD + 8} y={PAD + 2} width={W - 16} height={1.5} r={0.75} color="rgba(255,255,255,0.45)" />
        {[0.22, 0.78].map((p) => (
          <RivetShape key={p} x={PAD + W * p} y={PAD + HEAD / 2} />
        ))}
      </Canvas>
    </View>
  );
}

function RivetShape({ x, y }: { x: number; y: number }) {
  return (
    <>
      <Circle cx={x} cy={y + 2} r={9} color="rgba(0,0,0,0.35)">
        <BlurMask blur={2} style="normal" />
      </Circle>
      <Circle cx={x} cy={y} r={8.5}>
        <LinearGradient start={vec(x - 6, y - 8)} end={vec(x + 6, y + 8)} colors={["#f8fafc", "#9ca3af", "#4b5563"]} />
      </Circle>
      <Circle cx={x} cy={y} r={3.5}>
        <LinearGradient start={vec(x, y - 4)} end={vec(x, y + 4)} colors={["#4b5563", "#d1d5db"]} />
      </Circle>
    </>
  );
}

type PageProps = {
  role: "under" | "top" | "falling";
  date: Date;
  order: number;
  width: number;
  height: number;
  color: string;
  paperColor: string;
  inkColor: string;
  threshold: number;
  haptics: boolean;
  onRip: () => void;
};

function Page({ role, date, order, width: W, height: H, color, paperColor, inkColor, threshold, haptics, onRip }: PageProps) {
  const buzz = useHaptics(haptics);
  const snap = useHaptics(haptics); // own throttle, so a tick never swallows the rip
  const t = useSharedValue(0); // tear 0..1
  const fly = useSharedValue(0); // fall 0..1
  const side = useSharedValue(1); // 1 = left side tears first, -1 = right
  const g = useRef({ sy: 0, notch: 0, torn: false, active: false });
  const path = useMemo(() => pagePath(W, H), [W, H]);

  const rip = () => {
    if (g.current.torn) return;
    g.current.torn = true;
    snap("heavy");
    fly.value = withTiming(1, { duration: FALL_MS, easing: Easing.linear });
    onRip();
  };

  const onStart = (e: GestureResponderEvent) => {
    if (role !== "top" || g.current.torn) return;
    cancelAnimation(t);
    g.current.active = true;
    g.current.sy = e.nativeEvent.pageY - t.value * H * 0.4;
    g.current.notch = Math.floor(t.value * TICKS);
    if (t.value < 0.05) side.value = e.nativeEvent.locationX < W / 2 ? 1 : -1;
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (!d.active || d.torn) return;
    const next = Math.min(Math.max((e.nativeEvent.pageY - d.sy) / (H * 0.4), 0), 1);
    t.value = next;
    if (next >= 1) return rip();
    const notch = Math.floor(next * TICKS);
    if (notch > d.notch) buzz("tick");
    d.notch = Math.max(d.notch, notch);
  };
  const onEnd = () => {
    const d = g.current;
    if (!d.active) return;
    d.active = false;
    if (d.torn) return;
    if (t.value >= threshold) rip();
    else t.value = withSpring(0, { damping: 18, stiffness: 240, overshootClamping: true });
  };

  const moving = useAnimatedStyle(() => {
    const s = side.value;
    const p = t.value;
    const f = fly.value;
    // hinge: the top corner that is still attached
    const hx = (s * W) / 2;
    const hy = EDGE - H / 2;
    const fade = f < 0.72 ? 1 : 1 - (f - 0.72) / 0.28;
    return {
      opacity: fade,
      transform: [
        { perspective: 700 },
        { translateX: s * f * 34 + Math.sin(f * 10) * 46 * f },
        { translateY: p * 12 + f * 60 + f * f * 360 },
        { rotate: `${Math.sin(f * 8) * 0.34 - s * f * 0.25}rad` },
        { rotateX: `${Math.sin(f * 11) * 52}deg` },
        { rotateY: `${s * Math.sin(f * 7) * 38}deg` },
        { translateX: hx * (1 - f) },
        { translateY: hy * (1 - f) },
        { rotate: `${-s * p * TILT * (1 - f * 0.6)}deg` },
        { translateX: -hx * (1 - f) },
        { translateY: -hy * (1 - f) },
      ],
    };
  });
  const shadow = useDerivedValue(() => Math.min(t.value * 2, 1) * (1 - fly.value));

  const day = date.getDate();
  const month = MONTHS[date.getMonth()];
  const weekday = WEEKDAYS[date.getDay()];
  const k = W / 232;

  return (
    <Animated.View
      pointerEvents={role === "top" ? "auto" : "none"}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      accessible={role === "top"}
      accessibilityRole="button"
      accessibilityLabel={`${weekday} ${day} ${month}. Tear off page`}
      onAccessibilityTap={role === "top" ? rip : undefined}
      style={[
        {
          position: "absolute",
          left: 0,
          top: HEAD,
          width: W,
          height: H,
          zIndex: role === "falling" ? 100 + order : role === "top" ? 10 : 5,
        },
        moving,
      ]}
    >
      {/* one canvas per page: its cast shadow (only once it lifts) and the paper */}
      <Canvas
        pointerEvents="none"
        style={{ position: "absolute", left: -PAD, top: -PAD, width: W + PAD * 2, height: H + PAD * 2 }}
      >
        <Group transform={[{ translateX: PAD }, { translateY: PAD }]}>
          <Group opacity={shadow}>
            <Path path={path} color="rgba(0,0,0,0.4)" transform={[{ translateY: 7 }]}>
              <BlurMask blur={8} style="normal" />
            </Path>
          </Group>
        <Path path={path} color={paperColor} />
        <Path path={path}>
          <LinearGradient
            start={vec(0, 0)}
            end={vec(W * 0.5, H)}
            colors={["rgba(255,255,255,0.35)", "rgba(255,255,255,0)", "rgba(120,95,55,0.14)"]}
          />
        </Path>
        {Array.from({ length: 22 }, (_, i) => (
          <Circle key={i} cx={((i + 0.5) * W) / 22} cy={EDGE + 5} r={1.1} color="rgba(60,40,20,0.22)" />
        ))}
        <RoundedRect x={W * 0.18} y={H - 46 * k} width={W * 0.64} height={1} r={0} color="rgba(60,40,20,0.2)" />
        </Group>
      </Canvas>
      <View pointerEvents="none" style={[styles.face, { paddingTop: 22 * k }]}>
        <Text allowFontScaling={false} style={[styles.month, { color, fontSize: 17 * k }]}>
          {month}
        </Text>
        <Text
          allowFontScaling={false}
          style={[styles.day, { color: inkColor, fontSize: 128 * k, lineHeight: 142 * k }]}
        >
          {day}
        </Text>
        <Text allowFontScaling={false} style={[styles.weekday, { color: inkColor, fontSize: 15 * k }]}>
          {weekday}
        </Text>
        <Text allowFontScaling={false} style={[styles.year, { fontSize: 11 * k, bottom: 20 * k }]}>
          {date.getFullYear()}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  face: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, alignItems: "center" },
  month: { fontWeight: "800", letterSpacing: 4 },
  day: { fontWeight: "800", letterSpacing: -4, textAlign: "center", fontVariant: ["tabular-nums"] },
  weekday: { fontWeight: "700", letterSpacing: 3, opacity: 0.8 },
  year: { position: "absolute", color: "#8a7b62", fontWeight: "600", letterSpacing: 3 },
});
