import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  BlurMask,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Oval,
  Path,
  RadialGradient,
  RoundedRect,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * PiggyBank — a glass piggy bank. Tap to drop a coin: it flips through the air,
 * slips into the slot, falls through the belly and lands on the pile you can
 * see inside. The pig wobbles with each landing and the total counts up toward
 * the goal.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type PiggyBankProps = {
  /** Called as each coin lands, with the new total. */
  onDeposit?: (total: number) => void;
  /** Worth of one coin. */
  coinValue?: number;
  /** Savings target; the belly looks full when it is reached. */
  goal?: number;
  /** Symbol printed before the amounts. */
  currency?: string;
  /** Tint of the glass. */
  color?: string;
  /** Metal of the coins. */
  coinColor?: string;
  /** Click as a coin drops, thud as it lands. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const W = 320;
const H = 380;
const PIG_TOP = 140; // where the pig's 320x230 box starts
const PIG_H = 230;
const SLOT_X = 176;
const SLOT_Y = 33; // in pig space
const COIN = 34;
const DROP_MS = 640; // flight to the slot
const SINK_MS = 420; // fall inside the belly
const MAX_PILE = 48;

// belly centre and the inner radii the pile has to stay within
const CX = 166;
const CY = 112;
const IRX = 106;
const IRY = 78;

type Spot = { x: number; y: number; tilt: number };

// Rows from the belly floor up, each filled from the middle outwards.
function makeSpots(n: number): Spot[] {
  let s = 977;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const out: Spot[] = [];
  for (let row = 0; out.length < n && row < 14; row++) {
    const y = CY + IRY - 9 - row * 8.5;
    const d = Math.min(Math.abs(y - CY) / IRY, 0.97);
    const half = Math.max(IRX * Math.sqrt(1 - d * d) - 17, 12);
    const count = Math.floor((half * 2) / 25) + 1;
    const xs = Array.from({ length: count }, (_, i) => CX - half + (count === 1 ? half : (i * half * 2) / (count - 1)));
    xs.sort((a, b) => Math.abs(a - SLOT_X) + rnd() * 30 - (Math.abs(b - SLOT_X) + rnd() * 30));
    for (const x of xs) out.push({ x: x + rnd() * 6 - 3, y: y + rnd() * 3 - 1.5, tilt: rnd() * 0.36 - 0.18 });
  }
  return out.slice(0, n);
}

function mix(hex: string, target: number, amt: number, alpha = 1) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0xf472b6;
  const f = (c: number) => Math.round(c + (target - c) * amt);
  return `rgba(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)},${alpha})`;
}

function svg(d: string) {
  return Skia.Path.MakeFromSVGString(d)!;
}

const PATHS = {
  earFar: "M 112 46 C 108 20 122 6 134 4 C 140 18 142 32 138 44 Z",
  earNear: "M 74 62 C 62 36 68 16 74 8 C 94 14 108 28 112 46 Z",
  earInner: "M 80 52 C 73 36 76 25 79 20 C 91 25 99 34 102 44 Z",
  tail: "M 275 108 C 292 112 306 98 297 88 C 289 80 278 92 288 100 C 296 106 306 102 310 94",
  smile: "M 54 152 C 62 164 76 166 86 160",
  shine: "M 82 96 C 88 62 120 42 154 39",
  shineLow: "M 262 134 C 250 162 226 178 200 185",
};

export function PiggyBank({
  onDeposit,
  coinValue = 1,
  goal = 25,
  currency = "$",
  color = "#f472b6",
  coinColor = "#f2b632",
  haptics = true,
  style,
}: PiggyBankProps) {
  const buzz = useHaptics(haptics);
  const thud = useHaptics(haptics); // own throttle, so a drop never swallows a landing

  const need = Math.max(1, Math.ceil(goal / (coinValue > 0 ? coinValue : 1)) || 1);
  const slots = Math.min(need, MAX_PILE);
  const spots = useMemo(() => makeSpots(slots), [slots]);
  const paths = useMemo(
    () => ({
      earFar: svg(PATHS.earFar),
      earNear: svg(PATHS.earNear),
      earInner: svg(PATHS.earInner),
      tail: svg(PATHS.tail),
      smile: svg(PATHS.smile),
      shine: svg(PATHS.shine),
      shineLow: svg(PATHS.shineLow),
    }),
    [],
  );
  const pileCount = (coins: number) => Math.min(slots, Math.ceil((coins * slots) / need));

  const [saved, setSaved] = useState(0); // coins that have landed
  const [flights, setFlights] = useState<{ id: number; spot: Spot }[]>([]);
  const dropped = useRef(0);
  const landed = useRef(0);
  const lastDrop = useRef(0);
  const touch = useRef({ x: 0, y: 0 });
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const set = timers.current;
    return () => set.forEach(clearTimeout);
  }, []);

  const rock = useSharedValue(0); // degrees
  const squash = useSharedValue(0);

  const after = (ms: number, fn: () => void) => {
    const id = setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  };

  const drop = () => {
    const now = Date.now();
    if (now - lastDrop.current < 130) return;
    lastDrop.current = now;
    const id = ++dropped.current;
    const spot = spots[Math.min(Math.max(pileCount(id) - 1, 0), spots.length - 1)];
    setFlights((f) => [...f, { id, spot }]);
    buzz("tick");
    after(DROP_MS, () => buzz("light"));
    after(DROP_MS + SINK_MS, () => {
      setFlights((f) => f.filter((c) => c.id !== id));
      const n = ++landed.current;
      setSaved(n);
      thud(n === need ? "success" : "medium");
      const dir = n % 2 ? 1 : -1;
      cancelAnimation(rock);
      cancelAnimation(squash);
      rock.value = withSequence(
        withTiming(dir * 4.5, { duration: 90, easing: Easing.out(Easing.quad) }),
        withSpring(0, { damping: 6, stiffness: 210, mass: 0.7 }),
      );
      squash.value = withSequence(withTiming(1, { duration: 80 }), withSpring(0, { damping: 8, stiffness: 260 }));
      onDeposit?.(Math.round(n * coinValue * 100) / 100);
    });
  };

  const onStart = (e: GestureResponderEvent) => {
    touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
  };
  const onEnd = (e: GestureResponderEvent) => {
    const dx = e.nativeEvent.pageX - touch.current.x;
    const dy = e.nativeEvent.pageY - touch.current.y;
    if (Math.abs(dx) + Math.abs(dy) < 14) drop();
  };

  const pigStyle = useAnimatedStyle(() => {
    const half = PIG_H / 2 - 16;
    return {
      transform: [
        { translateY: half },
        { rotate: `${rock.value}deg` },
        { scaleX: 1 + squash.value * 0.025 },
        { scaleY: 1 - squash.value * 0.035 },
        { translateY: -half },
      ],
    };
  });

  const money = (v: number) => {
    const whole = Number.isInteger(coinValue) && Number.isInteger(goal);
    return `${currency}${v.toFixed(whole ? 0 : 2)}`;
  };
  const total = saved * coinValue;
  const progress = Math.min(saved / need, 1);
  const pile = pileCount(saved);

  const glassDeep = mix(color, 0, 0.35, 0.3);
  const glassMid = mix(color, 255, 0.1, 0.16);
  const glassLight = mix(color, 255, 0.6, 0.12);
  const rim = mix(color, 255, 0.45, 0.85);
  const solidTop = mix(color, 255, 0.3, 0.9);
  const solidBot = mix(color, 0, 0.3, 0.9);

  const full = { position: "absolute", left: 0, top: 0, width: W, height: PIG_H } as const;

  return (
    <View
      style={[{ width: W, height: H }, style]}
      onTouchStart={onStart}
      onTouchEnd={onEnd}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`Piggy bank, ${money(total)} of ${money(goal)}. Drop a coin`}
      onAccessibilityTap={drop}
    >
      <View pointerEvents="none" style={styles.readout}>
        <Text allowFontScaling={false} style={styles.total}>
          {money(total)}
        </Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: coinColor }]} />
        </View>
        <Text allowFontScaling={false} style={styles.goal}>
          {saved >= need ? "GOAL REACHED" : `GOAL ${money(goal)}`}
        </Text>
      </View>

      {/* shadow on the table stays put while the pig rocks */}
      <Canvas pointerEvents="none" style={StyleSheet.flatten([full, { top: PIG_TOP }])}>
        <Oval x={60} y={203} width={220} height={20} color="rgba(0,0,0,0.75)">
          <BlurMask blur={8} style="normal" />
        </Oval>
        <Oval x={80} y={204} width={180} height={14} color={mix(color, 0, 0.2, 0.22)}>
          <BlurMask blur={9} style="normal" />
        </Oval>
      </Canvas>

      <Animated.View pointerEvents="none" style={[full, { top: PIG_TOP }, pigStyle]}>
        {/* far side of the glass */}
        <Canvas style={full}>
          <Path path={paths.earFar} color={mix(color, 0, 0.35, 0.75)} />
          {[104, 210].map((x) => (
            <RoundedRect key={x} x={x} y={166} width={28} height={44} r={11} color={mix(color, 0, 0.4, 0.7)} />
          ))}
          <Path path={paths.tail} style="stroke" strokeWidth={6} strokeCap="round" color={rim} />
          <Oval x={52} y={28} width={228} height={168} color="#17111a" />
          <Oval x={52} y={28} width={228} height={168}>
            <RadialGradient c={vec(150, 90)} r={140} colors={[glassLight, glassMid, glassDeep]} />
          </Oval>
          {spots.slice(0, pile).map((p, i) => (
            <Group key={i} origin={vec(p.x, p.y)} transform={[{ rotate: p.tilt }]}>
              <FlatCoin x={p.x} y={p.y} color={coinColor} />
            </Group>
          ))}
        </Canvas>

        {flights.map((f) => (
          <SinkingCoin key={f.id} spot={f.spot} color={coinColor} />
        ))}

        {/* near side of the glass and the solid fittings */}
        <Canvas style={full}>
          <Oval x={52} y={28} width={228} height={168}>
            <LinearGradient
              start={vec(90, 28)}
              end={vec(220, 196)}
              colors={["rgba(255,255,255,0.16)", "rgba(255,255,255,0)", mix(color, 255, 0, 0.14)]}
            />
          </Oval>
          <Oval x={52} y={28} width={228} height={168} style="stroke" strokeWidth={2.5}>
            <LinearGradient start={vec(80, 28)} end={vec(240, 196)} colors={[rim, mix(color, 255, 0, 0.45), rim]} />
          </Oval>
          <Oval x={57} y={33} width={218} height={158} style="stroke" strokeWidth={5} color={mix(color, 255, 0.3, 0.14)} />
          <Path path={paths.shine} style="stroke" strokeWidth={9} strokeCap="round" color="rgba(255,255,255,0.42)">
            <BlurMask blur={2} style="normal" />
          </Path>
          <Circle cx={170} cy={40} r={3} color="rgba(255,255,255,0.6)" />
          <Path path={paths.shineLow} style="stroke" strokeWidth={4} strokeCap="round" color="rgba(255,255,255,0.25)" />

          {[76, 232].map((x) => (
            <Group key={x}>
              <RoundedRect x={x} y={170} width={32} height={46} r={12}>
                <LinearGradient start={vec(x, 0)} end={vec(x + 32, 0)} colors={[solidTop, solidBot]} />
              </RoundedRect>
              <RoundedRect x={x + 6} y={176} width={5} height={26} r={2.5} color="rgba(255,255,255,0.4)" />
              <RoundedRect x={x + 2} y={206} width={28} height={9} r={4.5} color="rgba(40,10,25,0.35)" />
            </Group>
          ))}

          <Path path={paths.earNear}>
            <LinearGradient start={vec(70, 10)} end={vec(108, 60)} colors={[solidTop, solidBot]} />
          </Path>
          <Path path={paths.earInner} color={mix(color, 0, 0.3, 0.8)} />

          <Oval x={28} y={95} width={46} height={62} color={solidBot} />
          <Oval x={24} y={94} width={42} height={60}>
            <LinearGradient start={vec(30, 94)} end={vec(60, 154)} colors={[mix(color, 255, 0.45), mix(color, 0, 0.1)]} />
          </Oval>
          <Oval x={32} y={112} width={8} height={17} color={mix(color, 0, 0.6)} />
          <Oval x={48} y={112} width={8} height={17} color={mix(color, 0, 0.6)} />
          <Oval x={33} y={99} width={16} height={7} color="rgba(255,255,255,0.55)" />

          <Circle cx={92} cy={91} r={8} color="#fff" />
          <Circle cx={90} cy={92} r={5.5} color="#231019" />
          <Circle cx={88} cy={89.5} r={2} color="#fff" />
          <Circle cx={96} cy={118} r={11} color={mix(color, 255, 0, 0.45)}>
            <BlurMask blur={5} style="normal" />
          </Circle>
          <Path path={paths.smile} style="stroke" strokeWidth={2.5} strokeCap="round" color={rim} />

          {/* slot */}
          <RoundedRect x={SLOT_X - 29} y={SLOT_Y - 6} width={58} height={13} r={6.5}>
            <LinearGradient start={vec(0, SLOT_Y - 6)} end={vec(0, SLOT_Y + 7)} colors={[solidBot, solidTop]} />
          </RoundedRect>
          <RoundedRect x={SLOT_X - 22} y={SLOT_Y - 2.5} width={44} height={5} r={2.5} color="#14060d" />
        </Canvas>
      </Animated.View>

      {/* coins in the air; the box ends at the slot so they vanish into it */}
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: W, height: PIG_TOP + SLOT_Y, overflow: "hidden" }}>
        {flights.map((f) => (
          <FlyingCoin key={f.id} id={f.id} color={coinColor} />
        ))}
      </View>
    </View>
  );
}

// A coin lying on the pile, seen from slightly above.
function FlatCoin({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <>
      <Oval x={x - 17} y={y - 4} width={34} height={14} color={mix(color, 0, 0.5)} />
      <Oval x={x - 17} y={y - 7} width={34} height={13}>
        <LinearGradient start={vec(x - 17, y - 7)} end={vec(x + 17, y + 6)} colors={[mix(color, 255, 0.55), color, mix(color, 0, 0.22)]} />
      </Oval>
      <Oval x={x - 11} y={y - 4.5} width={22} height={8} style="stroke" strokeWidth={1} color={mix(color, 0, 0.32)} />
    </>
  );
}

// A coin in motion. Plain views, so a burst of taps doesn't create a canvas per coin.
function CoinFace({ color }: { color: string }) {
  return (
    <View style={[styles.face, { backgroundColor: color, borderColor: mix(color, 0, 0.42) }]}>
      <View style={[styles.glint, { backgroundColor: mix(color, 255, 0.6, 0.75) }]} />
      <View style={[styles.ring, { borderColor: mix(color, 0, 0.25) }]} />
      <View style={[styles.mark, { backgroundColor: mix(color, 0, 0.3) }]} />
    </View>
  );
}

// Above the slot: tossed in from the top, flipping, ending face-on.
function FlyingCoin({ id, color }: { id: number; color: string }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, { duration: DROP_MS, easing: Easing.linear });
  }, [p]);
  const from = (id % 2 ? 1 : -1) * (18 + ((id * 13) % 30));
  const style = useAnimatedStyle(() => {
    const q = p.value;
    const end = PIG_TOP + SLOT_Y;
    const start = end - 74;
    // a short toss up, then gravity, finishing fully below the slot
    const y = start - 44 * Math.sin(Math.min(q / 0.7, 1) * Math.PI) + q * q * q * (end - start + COIN / 2 + 2);
    return {
      opacity: q >= 1 ? 0 : Math.min(q * 8, 1),
      transform: [
        { translateX: SLOT_X - COIN / 2 + from * (1 - q) * (1 - q) },
        { translateY: y - COIN / 2 },
        { scaleX: Math.max(Math.abs(Math.cos(q * Math.PI * 4)), 0.14) },
      ],
    };
  });
  return (
    <Animated.View style={[styles.coin, style]}>
      <CoinFace color={color} />
    </Animated.View>
  );
}

// Below the slot: falls through the belly and flattens onto its spot.
function SinkingCoin({ spot, color }: { spot: Spot; color: string }) {
  const p = useSharedValue(0);
  useEffect(() => {
    // timed by a delay here so it starts as the flying coin leaves
    const id = setTimeout(() => {
      p.value = withTiming(1, { duration: SINK_MS, easing: Easing.linear });
    }, DROP_MS - 30);
    return () => clearTimeout(id);
  }, [p]);
  const style = useAnimatedStyle(() => {
    const q = p.value;
    const g = q * q;
    const flat = 1 - 0.62 * g;
    return {
      opacity: q <= 0 ? 0 : 1,
      transform: [
        { translateX: SLOT_X + (spot.x - SLOT_X) * q - COIN / 2 },
        { translateY: SLOT_Y + 14 + (spot.y - SLOT_Y - 14) * g - COIN / 2 },
        { rotate: `${spot.tilt * q}rad` },
        { scaleY: flat },
        { scaleX: q < 0.8 ? Math.max(Math.abs(Math.cos(q * Math.PI * 2.5)), 0.2) : 1 },
      ],
    };
  });
  return (
    <Animated.View style={[styles.coin, style]}>
      <CoinFace color={color} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  readout: { position: "absolute", left: 0, right: 0, top: 0, alignItems: "center", gap: 6 },
  total: { color: "#fafafa", fontSize: 38, fontWeight: "800", letterSpacing: -1, fontVariant: ["tabular-nums"] },
  track: { width: 140, height: 5, borderRadius: 3, backgroundColor: "#27272a", overflow: "hidden" },
  fill: { height: 5, borderRadius: 3 },
  goal: { color: "#a1a1aa", fontSize: 11, fontWeight: "700", letterSpacing: 2 },
  coin: { position: "absolute", left: 0, top: 0, width: COIN, height: COIN },
  face: {
    width: COIN - 2,
    height: COIN - 2,
    margin: 1,
    borderRadius: COIN / 2,
    borderWidth: 1.5,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  glint: { position: "absolute", left: -8, top: -12, width: 28, height: 24, borderRadius: 14 },
  ring: { position: "absolute", width: 22, height: 22, borderRadius: 11, borderWidth: 1.5 },
  mark: { width: 4, height: 13, borderRadius: 2 },
});
