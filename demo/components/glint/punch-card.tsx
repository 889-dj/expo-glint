import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import { useHaptics } from "./use-haptics";

/**
 * PunchCard — a paper loyalty card. Tap it and a steel punch drives down on the
 * next slot, clicks a hole clean through and the paper chad drops away. Fill the
 * card and it hops, throws confetti and gets a reward stamp; tap again for a
 * fresh card.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type PunchCardProps = {
  /** Number of slots on the card (1 to 12). */
  slots?: number;
  /** Controlled number of punched slots. */
  punched?: number;
  /** Initial punched count when uncontrolled. */
  defaultPunched?: number;
  /** Called with the new count each time a hole is punched. */
  onPunch?: (count: number) => void;
  /** Called once when the last slot is punched. */
  onComplete?: () => void;
  /** Called when a full card is tapped to start over. */
  onReset?: () => void;
  /** Heading printed on the card. */
  title?: string;
  /** Line printed under the heading. */
  subtitle?: string;
  /** Text of the stamp on a full card. */
  reward?: string;
  /** Card width in px. */
  width?: number;
  /** Card paper colour (#rrggbb). */
  color?: string;
  /** Print colour. */
  inkColor?: string;
  /** Colour of the stamp and accents. */
  accentColor?: string;
  /** Feel each punch and the reward. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const PAD = 24;
const HEAD = 70;
const FOOT = 30;
const TOOL_H = 88;
const IMPACT = 150; // ms from tap until the die is through the paper

function shade(hex: string, amt: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const to = amt < 0 ? 0 : 255;
  const a = Math.abs(amt);
  const f = (c: number) => Math.round(c + (to - c) * a);
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function starPath(cx: number, cy: number, r: number) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.45 : r;
    return `${cx + Math.cos(a) * d} ${cy + Math.sin(a) * d}`;
  });
  return Skia.Path.MakeFromSVGString(`M ${pts.join(" L ")} Z`)!;
}

export function PunchCard({
  slots = 8,
  punched,
  defaultPunched = 0,
  onPunch,
  onComplete,
  onReset,
  title = "Corner Coffee",
  subtitle,
  reward = "FREE CUP",
  width = 310,
  color = "#f4e9d0",
  inkColor = "#3b2a1a",
  accentColor = "#d9480f",
  haptics = true,
  style,
}: PunchCardProps) {
  const buzz = useHaptics(haptics);
  const total = Math.min(Math.max(Math.round(slots) || 1, 1), 12);
  const [inner, setInner] = useState(defaultPunched);
  const count = Math.min(Math.max(Math.round(punched ?? inner) || 0, 0), total);
  const full = count >= total;
  const [chads, setChads] = useState<{ id: number; index: number }[]>([]);
  const [party, setParty] = useState(0);

  const W = width;
  const cols = total > 5 ? Math.ceil(total / 2) : total;
  const rows = Math.ceil(total / cols);
  const cellW = (W - 32) / cols;
  const cellH = Math.min(Math.max(cellW, 56), 66);
  const H = HEAD + rows * cellH + FOOT;
  const R = Math.max(6, Math.min(20, cellW * 0.36));

  const centers = useMemo(
    () =>
      Array.from({ length: total }, (_, i) => {
        const row = Math.floor(i / cols);
        const inRow = Math.min(cols, total - row * cols);
        const x0 = (W - inRow * cellW) / 2;
        return { x: x0 + cellW * ((i % cols) + 0.5), y: HEAD + cellH * (row + 0.5) };
      }),
    [total, cols, W, cellW, cellH],
  );

  const body = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    b.addRRect({ rect: { x: 0, y: 0, width: W, height: H }, rx: 16, ry: 16 });
    for (let i = 0; i < count; i++) b.addCircle(centers[i].x, centers[i].y, R);
    return b.build();
  }, [W, H, R, count, centers]);
  const star = useMemo(() => {
    const c = centers[total - 1];
    return starPath(c.x, c.y, R * 0.55);
  }, [centers, total, R]);

  const toolX = useSharedValue(0);
  const toolY = useSharedValue(0);
  const lift = useSharedValue(1); // 1 = raised, 0 = through the card
  const toolO = useSharedValue(0);
  const jolt = useSharedValue(0);
  const hop = useSharedValue(0);
  const stamp = useSharedValue(full ? 1 : 0);
  const deal = useSharedValue(0);

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const busy = useRef(false);
  const chadId = useRef(0);
  const start = useRef({ x: 0, y: 0, ok: false });
  const later = (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  };
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // Keep the stamp in step with a controlled count.
  useEffect(() => {
    if (full) {
      stamp.value = withDelay(280, withSpring(1, { damping: 13, stiffness: 260, mass: 0.7 }));
    } else {
      stamp.value = 0;
      setParty(0);
    }
  }, [full, stamp]);

  const punch = () => {
    if (busy.current) return;
    busy.current = true;
    if (full) {
      deal.value = withTiming(1, { duration: 230, easing: Easing.in(Easing.cubic) });
      later(() => {
        setChads([]);
        setParty(0);
        if (punched === undefined) setInner(0);
        onReset?.();
        deal.value = -1;
        deal.value = withSpring(0, { damping: 17, stiffness: 160 });
        busy.current = false;
      }, 240);
      return;
    }
    const index = count;
    toolX.value = centers[index].x;
    toolY.value = centers[index].y;
    lift.value = 1;
    toolO.value = withTiming(1, { duration: 50 });
    lift.value = withSequence(
      withTiming(0, { duration: IMPACT, easing: Easing.in(Easing.cubic) }),
      withDelay(70, withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) })),
    );
    later(() => {
      const next = index + 1;
      buzz("heavy");
      jolt.value = withSequence(withTiming(1, { duration: 45 }), withSpring(0, { damping: 9, stiffness: 320, mass: 0.6 }));
      if (punched === undefined) setInner(next);
      const id = ++chadId.current;
      setChads((c) => [...c, { id, index }]);
      later(() => setChads((c) => c.filter((k) => k.id !== id)), 850);
      onPunch?.(next);
      if (next >= total) {
        later(() => {
          buzz("success");
          setParty((p) => p + 1);
          hop.value = withSequence(
            withTiming(1, { duration: 180, easing: Easing.out(Easing.quad) }),
            withSpring(0, { damping: 8, stiffness: 200, mass: 0.7 }),
          );
          onComplete?.();
        }, 300);
      }
    }, IMPACT);
    later(() => {
      toolO.value = withTiming(0, { duration: 130 });
    }, IMPACT + 180);
    later(
      () => {
        busy.current = false;
      },
      index + 1 >= total ? 900 : 360,
    );
  };

  const cardStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(Math.abs(deal.value), 1),
    transform: [
      { translateX: deal.value * 160 },
      { translateY: jolt.value * 4 - hop.value * 18 },
      { rotate: `${deal.value * 8 - hop.value * 3}deg` },
      { scale: 1 - jolt.value * 0.012 + hop.value * 0.03 },
    ],
  }));
  const toolStyle = useAnimatedStyle(() => ({
    opacity: toolO.value,
    transform: [{ translateX: toolX.value }, { translateY: toolY.value - lift.value * 46 }],
  }));
  const toolShadowStyle = useAnimatedStyle(() => ({
    opacity: toolO.value * (1 - lift.value * 0.7),
    transform: [{ translateX: toolX.value }, { translateY: toolY.value }, { scale: 1 + lift.value * 0.7 }],
  }));
  const stampStyle = useAnimatedStyle(() => ({
    opacity: Math.min(Math.max(stamp.value * 1.5, 0), 1),
    transform: [{ rotate: "-9deg" }, { scale: 1 + (1 - stamp.value) * 1.1 }],
  }));

  const onStart = (e: GestureResponderEvent) => {
    start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, ok: true };
  };
  const onMove = (e: GestureResponderEvent) => {
    const s = start.current;
    if (s.ok && Math.abs(e.nativeEvent.pageX - s.x) + Math.abs(e.nativeEvent.pageY - s.y) > 12) s.ok = false;
  };
  const onEnd = () => {
    if (start.current.ok) punch();
    start.current.ok = false;
  };
  const onCancel = () => {
    start.current.ok = false;
  };

  const tw = R * 2 + 16;
  const tc = tw / 2;

  return (
    <View
      style={[{ width: W, height: H }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onCancel}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${count} of ${total} punched`}
      onAccessibilityTap={punch}
    >
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, cardStyle]}>
        <Canvas style={{ position: "absolute", left: -PAD, top: -PAD, width: W + PAD * 2, height: H + PAD * 2 }}>
          <Group transform={[{ translateX: PAD }, { translateY: PAD }]}>
            <Path path={body} fillType="evenOdd" color="rgba(0,0,0,0.55)" transform={[{ translateY: 9 }]}>
              <BlurMask blur={11} style="normal" />
            </Path>
            {/* card edge, then face */}
            <Path path={body} fillType="evenOdd" color={shade(color, -0.3)} transform={[{ translateY: 2 }]} />
            <Path path={body} fillType="evenOdd">
              <LinearGradient start={vec(0, 0)} end={vec(W, H)} colors={[shade(color, 0.25), color, shade(color, -0.1)]} />
            </Path>
            <RoundedRect x={7} y={7} width={W - 14} height={H - 14} r={11} style="stroke" strokeWidth={1} color={inkColor} opacity={0.25} />
            {centers.map((c, i) =>
              i < count ? (
                <Circle key={i} cx={c.x} cy={c.y} r={R} style="stroke" strokeWidth={1.5}>
                  <LinearGradient
                    start={vec(c.x, c.y - R)}
                    end={vec(c.x, c.y + R)}
                    colors={["rgba(40,22,5,0.6)", "rgba(255,255,255,0.85)"]}
                  />
                </Circle>
              ) : (
                <Group key={i}>
                  <Circle cx={c.x} cy={c.y} r={R} color={inkColor} opacity={0.07} />
                  <Circle cx={c.x} cy={c.y} r={R} style="stroke" strokeWidth={1.5} color={inkColor} opacity={0.4} />
                </Group>
              ),
            )}
            {count < total ? <Path path={star} color={accentColor} /> : null}
          </Group>
        </Canvas>
        <View style={styles.head}>
          <Text style={[styles.title, { color: inkColor }]} numberOfLines={1}>
            {title}
          </Text>
          <Text style={[styles.sub, { color: inkColor }]} numberOfLines={1}>
            {subtitle ?? `Collect ${total}, the next one is on us`}
          </Text>
        </View>
        {centers.map((c, i) =>
          i >= count && i < total - 1 ? (
            <Text key={i} style={[styles.num, { color: inkColor, left: c.x - R, top: c.y - 8, width: R * 2 }]}>
              {i + 1}
            </Text>
          ) : null,
        )}
        <Text style={[styles.foot, { color: inkColor }]}>
          {full ? "CARD COMPLETE · TAP FOR A NEW ONE" : `${count} / ${total} · TAP TO PUNCH`}
        </Text>
        {full ? (
          <Animated.View style={[styles.stampWrap, { top: HEAD, height: rows * cellH }, stampStyle]}>
            <View style={[styles.stamp, { borderColor: accentColor, backgroundColor: shade(color, 0.3) }]}>
              <Text style={[styles.stampText, { color: accentColor }]}>{reward}</Text>
            </View>
          </Animated.View>
        ) : null}
      </Animated.View>

      {chads.map((k) => (
        <Chad key={k.id} x={centers[k.index]?.x ?? 0} y={centers[k.index]?.y ?? 0} r={R} color={color} dir={k.index % 2 ? 1 : -1} />
      ))}

      <Animated.View
        pointerEvents="none"
        style={[
          { position: "absolute", left: -R, top: -R, width: R * 2, height: R * 2, borderRadius: R, backgroundColor: "rgba(30,15,0,0.35)" },
          toolShadowStyle,
        ]}
      />
      {/* the punch: its die face sits at the bottom of this box */}
      <Animated.View
        pointerEvents="none"
        style={[{ position: "absolute", left: -tc, top: -TOOL_H, width: tw, height: TOOL_H }, toolStyle]}
      >
        <Canvas style={{ width: tw, height: TOOL_H }}>
          {/* knob */}
          <RoundedRect x={1} y={4} width={tw - 2} height={22} r={11}>
            <LinearGradient start={vec(0, 4)} end={vec(0, 26)} colors={[shade(accentColor, 0.3), shade(accentColor, -0.35)]} />
          </RoundedRect>
          {/* steel shaft */}
          <RoundedRect x={tc - R * 0.6} y={24} width={R * 1.2} height={TOOL_H - 40} r={3}>
            <LinearGradient
              start={vec(tc - R * 0.6, 0)}
              end={vec(tc + R * 0.6, 0)}
              colors={["#52525b", "#f4f4f5", "#a1a1aa", "#3f3f46"]}
              positions={[0, 0.35, 0.65, 1]}
            />
          </RoundedRect>
          {/* die */}
          <RoundedRect x={tc - R} y={TOOL_H - 18} width={R * 2} height={18} r={4}>
            <LinearGradient
              start={vec(tc - R, 0)}
              end={vec(tc + R, 0)}
              colors={["#3f3f46", "#e4e4e7", "#71717a", "#27272a"]}
              positions={[0, 0.3, 0.7, 1]}
            />
          </RoundedRect>
        </Canvas>
      </Animated.View>

      {party > 0 ? <Confetti key={party} x={W / 2} y={HEAD + (rows * cellH) / 2} accent={accentColor} /> : null}
    </View>
  );
}

function Chad({ x, y, r, color, dir }: { x: number; y: number; r: number; color: string; dir: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 800, easing: Easing.linear });
  }, [t]);
  const anim = useAnimatedStyle(() => {
    const v = t.value;
    return {
      opacity: 1 - v * v * v,
      transform: [
        { translateX: dir * v * 34 },
        { translateY: 320 * v * v - 20 * v },
        { rotate: `${dir * v * 160}deg` },
        { scaleY: 0.2 + 0.8 * Math.abs(Math.cos(v * 9)) },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: x - r,
          top: y - r,
          width: r * 2,
          height: r * 2,
          borderRadius: r,
          backgroundColor: color,
          borderBottomWidth: 2,
          borderBottomColor: shade(color, -0.3),
        },
        anim,
      ]}
    />
  );
}

const BITS = 22;

function Confetti({ x, y, accent }: { x: number; y: number; accent: string }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: 1200, easing: Easing.linear });
  }, [t]);
  const palette = [accent, "#facc15", "#34d399", "#60a5fa", "#f472b6"];
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: x, top: y }}>
      {Array.from({ length: BITS }, (_, i) => (
        <Bit key={i} i={i} t={t} color={palette[i % palette.length]} />
      ))}
    </View>
  );
}

function Bit({ i, t, color }: { i: number; t: { value: number }; color: string }) {
  const anim = useAnimatedStyle(() => {
    const v = t.value;
    const a = (i / BITS) * Math.PI * 2;
    const speed = 110 + ((i * 47) % 80);
    const out = 1 - (1 - v) * (1 - v);
    return {
      opacity: v >= 1 ? 0 : 1 - v * v,
      transform: [
        { translateX: Math.cos(a) * speed * out },
        { translateY: Math.sin(a) * speed * out - 60 * out + 190 * v * v },
        { rotate: `${v * (i % 2 ? 540 : -420)}deg` },
      ],
    };
  });
  return <Animated.View style={[{ position: "absolute", width: 7, height: 11, borderRadius: 1.5, backgroundColor: color }, anim]} />;
}

const styles = StyleSheet.create({
  head: { position: "absolute", left: 0, right: 0, top: 18, alignItems: "center", paddingHorizontal: 16, gap: 2 },
  title: { fontSize: 22, fontWeight: "800", letterSpacing: -0.4 },
  sub: { fontSize: 12, fontWeight: "500", opacity: 0.65 },
  num: { position: "absolute", textAlign: "center", fontSize: 12, fontWeight: "700", opacity: 0.45 },
  foot: { position: "absolute", left: 0, right: 0, bottom: 13, textAlign: "center", fontSize: 10, fontWeight: "800", letterSpacing: 1.5, opacity: 0.55 },
  stampWrap: { position: "absolute", left: 0, right: 0, alignItems: "center", justifyContent: "center" },
  stamp: { borderWidth: 4, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 8 },
  stampText: { fontSize: 28, fontWeight: "900", letterSpacing: 2 },
});
