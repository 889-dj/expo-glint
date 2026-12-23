import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { BlurMask, Canvas, Circle, LinearGradient, Oval, Path, RoundedRect, rect, vec } from "@shopify/react-native-skia";
import { useHaptics } from "./use-haptics";

/**
 * TicketDispenser — the red take-a-number dispenser from the deli counter. Pull
 * the paper tab down: it feeds out of the slot, rips off on the serrated blade
 * with your number and flutters down, and the next ticket peeks out. A short
 * tug just springs back.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type TicketDispenserProps = {
  /** Number printed on the first ticket. */
  start?: number;
  /** Called with the number of each ticket torn off. */
  onTake?: (number: number) => void;
  /** Colour of the dispenser shell. */
  color?: string;
  /** Colour of the ticket paper. */
  paperColor?: string;
  /** Colour of the print on the ticket. */
  inkColor?: string;
  /** Ticks while the paper feeds and a thump when it tears. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const W = 300;
const H = 500;
const CX = W / 2;
const SLOT_Y = 214;
const TW = 100; // ticket width
const TH = 164; // ticket length
const PEEK = 46; // length hanging out at rest
const TEAR_AT = 0.6; // fraction of the travel that tears on release
const TEETH = 10;

function shade(hex: string, amt: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const to = amt > 0 ? 255 : 0;
  const k = Math.abs(amt);
  const f = (c: number) => Math.round(c + (to - c) * k);
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** A strip with torn (zig-zag) top and bottom edges. */
const TICKET_PATH = (() => {
  const step = TW / TEETH;
  let d = "M 0 4";
  for (let k = 0; k < TEETH; k++) d += ` L ${(k + 0.5) * step} 0 L ${(k + 1) * step} 4`;
  d += ` L ${TW} ${TH - 4}`;
  for (let k = TEETH; k > 0; k--) d += ` L ${(k - 0.5) * step} ${TH} L ${(k - 1) * step} ${TH - 4}`;
  return d + " Z";
})();

function Ticket({ n, paper, ink }: { n: number; paper: string; ink: string }) {
  return (
    <View style={{ width: TW, height: TH }}>
      <Canvas style={{ width: TW, height: TH }}>
        <Path path={TICKET_PATH}>
          <LinearGradient
            start={vec(0, 0)}
            end={vec(TW, 0)}
            colors={[shade(paper, -0.12), paper, paper, shade(paper, -0.08)]}
            positions={[0, 0.2, 0.82, 1]}
          />
        </Path>
        <RoundedRect x={8} y={14} width={TW - 16} height={TH - PEEK - 14} r={6} style="stroke" strokeWidth={1.2} color={ink} opacity={0.45} />
        {Array.from({ length: 12 }, (_, k) => (
          <Circle key={k} cx={10 + (k * (TW - 20)) / 11} cy={TH - PEEK + 8} r={1.1} color={ink} opacity={0.4} />
        ))}
      </Canvas>
      <View style={styles.print}>
        <Text allowFontScaling={false} style={[styles.kicker, { color: ink }]}>
          YOUR NUMBER
        </Text>
        <Text allowFontScaling={false} numberOfLines={1} style={[styles.number, { color: ink, fontSize: n > 999 ? 30 : 44 }]}>
          {String(n).padStart(2, "0")}
        </Text>
        <Text allowFontScaling={false} style={[styles.small, { color: ink }]}>
          PLEASE WAIT
        </Text>
      </View>
      <View style={styles.tab}>
        <Text allowFontScaling={false} style={[styles.kicker, { color: ink }]}>
          PULL
        </Text>
        <Text allowFontScaling={false} style={[styles.small, { color: ink }]}>
          ▼
        </Text>
      </View>
    </View>
  );
}

type Torn = { id: number; n: number; from: number };

/** The ticket you just took: drops clear of the slot, sways, rests, then fades. */
function TornTicket({ torn, paper, ink }: { torn: Torn; paper: string; ink: string }) {
  const fall = useSharedValue(0);
  const sway = useSharedValue(0);
  const fade = useSharedValue(1);
  useEffect(() => {
    fall.value = withSpring(1, { damping: 13, stiffness: 80, mass: 0.9 });
    sway.value = withSequence(
      withTiming(1, { duration: 260, easing: Easing.out(Easing.quad) }),
      withSpring(0.35, { damping: 6, stiffness: 60 }),
    );
    fade.value = withDelay(2600, withTiming(0, { duration: 500 }));
  }, [fall, sway, fade]);
  const side = torn.id % 2 ? 1 : -1;
  const animated = useAnimatedStyle(() => {
    const y0 = torn.from - TH;
    const y1 = 112; // resting offset below the slot
    return {
      opacity: fade.value,
      transform: [
        { translateX: side * sway.value * 14 },
        { translateY: y0 + (y1 - y0) * fall.value },
        { rotate: `${side * sway.value * 0.14}rad` },
      ],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[{ position: "absolute", left: CX - TW / 2, top: SLOT_Y }, animated]}>
      <View style={styles.tornShadow} />
      <Ticket n={torn.n} paper={paper} ink={ink} />
    </Animated.View>
  );
}

export function TicketDispenser({
  start = 42,
  onTake,
  color = "#d3222a",
  paperColor = "#f7ecd2",
  inkColor = "#7a1f1c",
  haptics = true,
  style,
}: TicketDispenserProps) {
  const buzz = useHaptics(haptics);
  const rip = useHaptics(haptics); // own throttle so a tick never swallows the tear
  const [next, setNext] = useState(start);
  const [torn, setTorn] = useState<Torn | null>(null);
  const out = useSharedValue(PEEK); // length of paper showing below the slot
  const jolt = useSharedValue(0);
  const g = useRef({ active: false, y0: 0, len: PEEK, notch: 0 });
  const count = useRef({ n: start, id: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  useEffect(() => {
    count.current.n = start;
    setNext(start);
  }, [start]);

  // the next ticket creeps out of the slot after a tear
  useEffect(() => {
    if (torn) out.value = withDelay(260, withSpring(PEEK, { damping: 12, stiffness: 130 }));
  }, [torn, out]);

  const tear = () => {
    const n = count.current.n;
    g.current.active = false;
    count.current = { n: n + 1, id: count.current.id + 1 };
    cancelAnimation(out);
    out.value = 0;
    jolt.value = withSequence(
      withTiming(-1, { duration: 60 }),
      withSpring(0, { damping: 7, stiffness: 260, mass: 0.6 }),
    );
    rip("heavy");
    setTorn({ id: count.current.id, n, from: g.current.len });
    setNext(n + 1);
    onTake?.(n);
  };

  // finish the pull first, so the loose ticket starts fully clear of the blade
  const yank = () => {
    if (timer.current) return;
    g.current.len = TH;
    out.value = withTiming(TH, { duration: 90 });
    timer.current = setTimeout(() => {
      timer.current = null;
      tear();
    }, 95);
  };

  const onStart = (e: GestureResponderEvent) => {
    if (timer.current) return;
    const { locationX: x, locationY: y, pageY } = e.nativeEvent;
    if (Math.abs(x - CX) > TW / 2 + 24 || y < SLOT_Y - 14 || y > SLOT_Y + PEEK + 40) return;
    cancelAnimation(out);
    g.current = { active: true, y0: pageY, len: PEEK, notch: 0 };
    out.value = withTiming(PEEK + 4, { duration: 80 });
    buzz("light");
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (!d.active) return;
    const len = Math.min(Math.max(PEEK + e.nativeEvent.pageY - d.y0, PEEK - 10), TH);
    d.len = len;
    out.value = len;
    jolt.value = (len - PEEK) / (TH - PEEK);
    if (len >= TH) return tear();
    const notch = Math.floor((len - PEEK) / 20);
    if (notch > d.notch) {
      d.notch = notch;
      buzz("tick");
    }
  };
  const onEnd = () => {
    const d = g.current;
    if (!d.active) return;
    d.active = false;
    if (d.len - PEEK > (TH - PEEK) * TEAR_AT) return yank();
    out.value = withSpring(PEEK, { damping: 11, stiffness: 200 });
    jolt.value = withSpring(0, { damping: 9, stiffness: 220 });
  };

  const paperStyle = useAnimatedStyle(() => ({ transform: [{ translateY: out.value - TH }] }));
  const bodyStyle = useAnimatedStyle(() => ({ transform: [{ translateY: jolt.value * 3 }] }));

  const shell = useMemo(
    () => ({ hi: shade(color, 0.42), mid: color, lo: shade(color, -0.35), deep: shade(color, -0.62) }),
    [color],
  );

  return (
    <View
      style={[{ width: W, height: H }, style]}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`Take ticket number ${next}`}
      onAccessibilityTap={yank}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, bodyStyle]}>
          <Canvas style={{ width: W, height: H }}>
            {/* shadow on the wall */}
            <RoundedRect x={50} y={30} width={200} height={196} r={80} color="rgba(0,0,0,0.85)">
              <BlurMask blur={16} style="normal" />
            </RoundedRect>
            {/* metal wall bracket */}
            <RoundedRect x={CX - 34} y={2} width={68} height={50} r={9}>
              <LinearGradient start={vec(CX - 34, 0)} end={vec(CX + 34, 0)} colors={["#4a4c52", "#c9ccd3", "#6b6e76", "#35363b"]} />
            </RoundedRect>
            <Circle cx={CX} cy={11} r={4} color="#24252a" />
            {/* mouth under the drum */}
            <RoundedRect x={CX - 70} y={150} width={140} height={70} r={20}>
              <LinearGradient start={vec(CX - 70, 0)} end={vec(CX + 70, 0)} colors={[shell.deep, shell.mid, shell.lo, shell.deep]} />
            </RoundedRect>
            {/* drum */}
            <Circle cx={CX} cy={108} r={92}>
              <LinearGradient start={vec(CX - 60, 30)} end={vec(CX + 60, 196)} colors={[shell.hi, shell.mid, shell.lo, shell.deep]} positions={[0, 0.3, 0.72, 1]} />
            </Circle>
            <Circle cx={CX} cy={108} r={91} style="stroke" strokeWidth={1.5} color="rgba(255,255,255,0.22)" />
            <Circle cx={CX} cy={108} r={74} style="stroke" strokeWidth={3} color={shell.deep} opacity={0.55} />
            <Circle cx={CX} cy={110.5} r={74} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.25)" />
            {/* gloss */}
            <Oval rect={rect(CX - 62, 24, 90, 34)} color="rgba(255,255,255,0.34)">
              <BlurMask blur={9} style="normal" />
            </Oval>
            {/* label plate */}
            <RoundedRect x={CX - 56} y={80} width={112} height={58} r={8} color="rgba(0,0,0,0.4)" />
            <RoundedRect x={CX - 56} y={78} width={112} height={58} r={8}>
              <LinearGradient start={vec(0, 78)} end={vec(0, 136)} colors={["#fffaf0", "#e7ddc6"]} />
            </RoundedRect>
            {/* slot */}
            <RoundedRect x={CX - TW / 2 - 9} y={SLOT_Y - 9} width={TW + 18} height={12} r={6} color="#140506" />
          </Canvas>
          <View style={styles.plate}>
            <Text allowFontScaling={false} style={[styles.plateTop, { color: shell.lo }]}>
              TAKE A
            </Text>
            <Text allowFontScaling={false} style={[styles.plateBig, { color: shell.lo }]}>
              NUMBER
            </Text>
          </View>
        </Animated.View>

        {/* the ticket still on the roll, clipped at the slot */}
        <Animated.View style={[styles.clip, bodyStyle]}>
          <Animated.View style={[{ marginLeft: 6 }, paperStyle]}>
            <Ticket n={next} paper={paperColor} ink={inkColor} />
          </Animated.View>
        </Animated.View>

        {/* serrated tear blade over the paper */}
        <Animated.View style={[StyleSheet.absoluteFill, bodyStyle]}>
          <Canvas style={{ width: W, height: H }}>
            <Path path={BLADE}>
              <LinearGradient start={vec(0, SLOT_Y - 6)} end={vec(0, SLOT_Y + 5)} colors={["#f1f3f7", "#8b8f98", "#4b4e55"]} />
            </Path>
          </Canvas>
        </Animated.View>

        {torn ? <TornTicket key={torn.id} torn={torn} paper={paperColor} ink={inkColor} /> : null}
      </View>
    </View>
  );
}

const BLADE = (() => {
  const x0 = CX - TW / 2 - 6;
  const n = 24;
  const step = (TW + 12) / n;
  let d = `M ${x0} ${SLOT_Y - 6} L ${x0 + TW + 12} ${SLOT_Y - 6} L ${x0 + TW + 12} ${SLOT_Y}`;
  for (let k = n; k > 0; k--) d += ` L ${x0 + (k - 0.5) * step} ${SLOT_Y + 4} L ${x0 + (k - 1) * step} ${SLOT_Y}`;
  return d + " Z";
})();

const styles = StyleSheet.create({
  clip: { position: "absolute", left: CX - TW / 2 - 6, top: SLOT_Y, width: TW + 12, height: TH + 12, overflow: "hidden" },
  print: { position: "absolute", left: 0, right: 0, top: 18, height: TH - PEEK - 22, alignItems: "center", justifyContent: "center" },
  tab: { position: "absolute", left: 0, right: 0, bottom: 7, height: PEEK - 18, alignItems: "center", justifyContent: "center" },
  kicker: { fontSize: 10, fontWeight: "800", letterSpacing: 1.2 },
  number: { fontWeight: "900", fontVariant: ["tabular-nums"], lineHeight: 52 },
  small: { fontSize: 8, fontWeight: "700", letterSpacing: 1 },
  tornShadow: { position: "absolute", left: 3, right: -3, top: 9, bottom: -3, backgroundColor: "rgba(0,0,0,0.35)", borderRadius: 3 },
  plate: { position: "absolute", left: CX - 56, top: 78, width: 112, height: 58, alignItems: "center", justifyContent: "center" },
  plateTop: { fontSize: 13, fontWeight: "800", letterSpacing: 3 },
  plateBig: { fontSize: 22, fontWeight: "900", letterSpacing: 1.5 },
});
