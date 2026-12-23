import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Circle, Group, LinearGradient, Oval, Path, RadialGradient, RoundedRect, Skia, vec, type SkPath } from "@shopify/react-native-skia";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * SlideConfirmLever — a lever in a slotted steel plate with four detents.
 * Push it along the slot: it catches at each notch (the knob dips, the lamp
 * above that notch lights amber). Let go anywhere short of the last notch and
 * the spring returns it, clicking back through the notches. Push it into the
 * final notch and it latches with a clunk: the plate jolts, the lamps turn
 * green and the label changes. It lets go again after `resetAfter` ms.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type SlideConfirmLeverProps = {
  label?: string;
  doneLabel?: string;
  onConfirm?: () => void;
  /** Milliseconds the lever stays latched before it releases. 0 keeps it latched. */
  resetAfter?: number;
  style?: StyleProp<ViewStyle>;
  /** Set to false to turn haptic feedback off. */
  haptics?: boolean;
};

type TouchBits = { pageX?: number; clientX?: number };
function pageX(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0;
}

const H = 134;
const SLOT_Y = 68;
const CS = 44; // knob centre at rest
const KNOB_R = 17;
const DETENTS = [0.25, 0.5, 0.75, 1];
const CAPTURE = 9; // px of magnetic pull around each notch
const LED_Y = 27;

/** Finger travel -> lever travel: sticky around every notch. */
function withDetents(f: number, max: number) {
  let out = f;
  for (let i = 0; i < DETENTS.length; i++) {
    const d = DETENTS[i] * max;
    const dx = f - d;
    if (Math.abs(dx) < CAPTURE) {
      out = d + dx * (Math.abs(dx) / CAPTURE);
      break;
    }
  }
  return out;
}

/** Notches passed at finger travel `f`, with some slack so a resting finger doesn't chatter. */
function notchAt(f: number, max: number, prev: number) {
  let n = prev;
  while (n < DETENTS.length && f >= DETENTS[n] * max - CAPTURE) n++;
  while (n > 0 && f < DETENTS[n - 1] * max - CAPTURE - 4) n--;
  return n;
}

function LedLamp({ cx, i, x, max, green }: { cx: number; i: number; x: SharedValue<number>; max: SharedValue<number>; green: SharedValue<number> }) {
  const lit = useDerivedValue(() => Math.min(Math.max((x.value - DETENTS[i] * max.value + 10) / 8, 0), 1));
  const amber = useDerivedValue(() => lit.value * (1 - green.value));
  const glowAmber = useDerivedValue(() => amber.value * 0.55);
  const glowGreen = useDerivedValue(() => green.value * 0.6);
  return (
    <Group>
      <Circle cx={cx} cy={LED_Y} r={8.5} color="#050606" />
      <Circle cx={cx} cy={LED_Y} r={8.5} style="stroke" strokeWidth={1}>
        <LinearGradient start={vec(cx, LED_Y - 9)} end={vec(cx, LED_Y + 9)} colors={["rgba(0,0,0,0.9)", "rgba(255,255,255,0.35)"]} />
      </Circle>
      <Circle cx={cx} cy={LED_Y} r={6} color="#2a1a08" />
      <Circle cx={cx} cy={LED_Y} r={6} color="#ffae2b" opacity={amber} />
      <Circle cx={cx} cy={LED_Y} r={6} color="#3fe07a" opacity={green} />
      <Circle cx={cx} cy={LED_Y} r={15} color="#ffae2b" opacity={glowAmber}>
        <RadialGradient c={vec(cx, LED_Y)} r={15} colors={["rgba(255,174,43,0.9)", "rgba(255,174,43,0)"]} />
      </Circle>
      <Circle cx={cx} cy={LED_Y} r={15} opacity={glowGreen}>
        <RadialGradient c={vec(cx, LED_Y)} r={15} colors={["rgba(63,224,122,0.9)", "rgba(63,224,122,0)"]} />
      </Circle>
      <Circle cx={cx - 1.8} cy={LED_Y - 2} r={1.7} color="rgba(255,255,255,0.65)" />
    </Group>
  );
}

export function SlideConfirmLever({
  label = "Push to confirm",
  doneLabel = "Confirmed",
  onConfirm,
  resetAfter = 2400,
  style,
  haptics = true,
}: SlideConfirmLeverProps) {
  const [width, setWidth] = useState(320);
  const buzz = useHaptics(haptics);
  const [done, setDone] = useState(false);
  const notch = useRef(0); // notches the finger has passed
  const doneRef = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const cb = useRef(onConfirm);
  cb.current = onConfirm;

  const max = Math.max(width - 2 * CS, 120);
  const maxSV = useSharedValue(max);
  maxSV.value = max;

  const x = useSharedValue(0);
  const green = useSharedValue(0);
  const jolt = useSharedValue(0);
  const fRef = useRef(0);
  const startX = useRef(0);

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );

  const onStart = (e: GestureResponderEvent) => {
    if (doneRef.current) return;
    cancelAnimation(x);
    fRef.current = Math.max(x.value, 0);
    startX.current = pageX(e) - fRef.current;
    notch.current = notchAt(fRef.current, max, 0);
  };
  const onMove = (e: GestureResponderEvent) => {
    if (doneRef.current) return;
    const f = Math.min(Math.max(pageX(e) - startX.current, 0), max);
    fRef.current = f;
    x.value = withDetents(f, max);
    const n = notchAt(f, max, notch.current);
    if (n !== notch.current) {
      notch.current = n;
      buzz("tick");
    }
  };
  const onEnd = () => {
    if (doneRef.current) return;
    if (fRef.current >= max - 10) {
      doneRef.current = true;
      x.value = withSpring(max, { damping: 12, stiffness: 520, mass: 0.5 });
      jolt.value = withSequence(withTiming(1, { duration: 45 }), withSpring(0, { damping: 4.5, stiffness: 380, mass: 0.6 }));
      green.value = withDelay(60, withTiming(1, { duration: 220 }));
      buzz("heavy"); // latch clunks home
      setDone(true);
      cb.current?.();
      if (resetAfter > 0) {
        timers.current.push(
          setTimeout(() => {
            setDone(false);
            green.value = withTiming(0, { duration: 250 });
            jolt.value = withSequence(withTiming(-0.6, { duration: 40 }), withSpring(0, { damping: 6, stiffness: 300 }));
            x.value = withSpring(0, { damping: 13, stiffness: 150, mass: 0.9 });
            timers.current.push(
              setTimeout(() => {
                doneRef.current = false;
              }, 700),
            );
          }, resetAfter),
        );
      }
    } else {
      x.value = withSpring(0, { damping: 15, stiffness: 120, mass: 0.9 });
    }
  };

  // ---------- geometry ----------
  const slotL = CS - 30;
  const slotW = max + 60;
  const g = useMemo(() => {
    let minor = "";
    let major = "";
    for (let i = 0; i <= 16; i++) {
      const tx = CS + (i / 16) * max;
      if (i % 4 === 0) continue;
      minor += `M${tx.toFixed(1)} ${SLOT_Y + 30} v4 `;
    }
    DETENTS.forEach((f) => {
      const tx = CS + f * max;
      major += `M${(tx - 4.5).toFixed(1)} ${SLOT_Y + 36} L${(tx + 4.5).toFixed(1)} ${SLOT_Y + 36} L${tx.toFixed(1)} ${SLOT_Y + 29.5} Z `;
    });
    let brushed = "";
    for (let y = 8; y < H - 6; y += 3) brushed += `M12 ${y} H${(width - 12).toFixed(1)} `;
    let knurl = "";
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      knurl += `M${(Math.cos(a) * 12.6).toFixed(2)} ${(Math.sin(a) * 12.6).toFixed(2)} L${(Math.cos(a) * 14.8).toFixed(2)} ${(Math.sin(a) * 14.8).toFixed(2)} `;
    }
    const mk = (s: string): SkPath => Skia.Path.MakeFromSVGString(s) ?? Skia.Path.Make();
    return {
      minor: mk(minor),
      major: mk(major),
      brushed: mk(brushed),
      knurl: mk(knurl),
      chev: mk("M-3 -4.5 L2.5 0 L-3 4.5"),
    };
  }, [max, width]);

  // ---------- animated bits ----------
  const dip = useDerivedValue(() => {
    let m = 0;
    for (let i = 0; i < DETENTS.length; i++) {
      const dx = (x.value - DETENTS[i] * maxSV.value) / 6.5;
      m = Math.max(m, Math.exp(-dx * dx));
    }
    return m;
  });
  const knobPos = useDerivedValue(() => [{ translateX: CS + x.value }, { translateY: SLOT_Y + dip.value * 1.4 }]);
  const knobScale = useDerivedValue(() => [{ scale: 1 - dip.value * 0.075 }]);
  const knobShadow = useDerivedValue(() => [{ translateX: CS + x.value + 3 - dip.value * 1.5 }, { translateY: SLOT_Y + 6 - dip.value * 2.5 }]);
  const plateJolt = useDerivedValue(() => [{ translateY: jolt.value * 2.4 }]);
  const panelGlow = useDerivedValue(() => green.value * 0.16);
  const hitStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  const ledX = DETENTS.map((f) => CS + f * max);

  return (
    <View style={[styles.root, { height: H }, style]} onLayout={(e) => setWidth(Math.max(e.nativeEvent.layout.width, 240))}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Group transform={plateJolt}>
          {/* plate */}
          <RoundedRect x={2} y={6} width={width - 4} height={H - 8} r={18} color="rgba(0,0,0,0.5)" />
          <RoundedRect x={2} y={3} width={width - 4} height={H - 8} r={18}>
            <LinearGradient start={vec(0, 3)} end={vec(0, H - 5)} colors={["#4b515a", "#30353b", "#1e2227"]} />
          </RoundedRect>
          <Path path={g.brushed} style="stroke" strokeWidth={0.6} color="rgba(255,255,255,0.035)" />
          <RoundedRect x={3} y={4} width={width - 6} height={H - 10} r={17} style="stroke" strokeWidth={1}>
            <LinearGradient start={vec(0, 3)} end={vec(0, H - 5)} colors={["rgba(255,255,255,0.45)", "rgba(255,255,255,0)", "rgba(0,0,0,0.55)"]} />
          </RoundedRect>
          {/* plate screws */}
          {[
            [14, 14],
            [width - 14, 14],
            [14, H - 16],
            [width - 14, H - 16],
          ].map(([sx, sy], i) => (
            <Group key={i}>
              <Circle cx={sx} cy={sy + 0.8} r={3.4} color="rgba(255,255,255,0.12)" />
              <Circle cx={sx} cy={sy} r={3.2} color="#14171a" />
              <Circle cx={sx} cy={sy} r={2.5}>
                <LinearGradient start={vec(sx - 2, sy - 2)} end={vec(sx + 2, sy + 2)} colors={["#a9b0b8", "#5b626b"]} />
              </Circle>
              <Path path={`M${sx - 1.7} ${sy + 0.6} L${sx + 1.7} ${sy - 0.6}`} style="stroke" strokeWidth={0.8} color="#16181b" />
            </Group>
          ))}

          {/* lamp panel */}
          <RoundedRect x={slotL} y={LED_Y - 17} width={slotW} height={34} r={10} color="#0b0d0f" />
          <RoundedRect x={slotL} y={LED_Y - 17} width={slotW} height={34} r={10} style="stroke" strokeWidth={1}>
            <LinearGradient start={vec(0, LED_Y - 17)} end={vec(0, LED_Y + 17)} colors={["rgba(0,0,0,0.9)", "rgba(255,255,255,0.28)"]} />
          </RoundedRect>
          <RoundedRect x={slotL} y={LED_Y - 17} width={slotW} height={34} r={10} color="#3fe07a" opacity={panelGlow}>
            <Blur blur={6} />
          </RoundedRect>
          {ledX.map((cx, i) => (
            <LedLamp key={i} cx={cx} i={i} x={x} max={maxSV} green={green} />
          ))}

          {/* slot */}
          <RoundedRect x={slotL - 2} y={SLOT_Y - 14} width={slotW + 4} height={28} r={14}>
            <LinearGradient start={vec(0, SLOT_Y - 14)} end={vec(0, SLOT_Y + 14)} colors={["rgba(0,0,0,0.85)", "rgba(255,255,255,0.3)"]} />
          </RoundedRect>
          <RoundedRect x={slotL} y={SLOT_Y - 12} width={slotW} height={24} r={12}>
            <LinearGradient start={vec(0, SLOT_Y - 12)} end={vec(0, SLOT_Y + 12)} colors={["#000", "#0d0f11", "#1d2126"]} />
          </RoundedRect>
          {/* latch socket at the far end */}
          
          <Circle cx={CS + max} cy={SLOT_Y} r={19} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.16)" />

          {/* notch rack */}
          <Path path={g.minor} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.22)" />
          <Path path={g.major} color="#c4cad2" />
          <Path path={g.major} style="stroke" strokeWidth={0.6} color="rgba(0,0,0,0.5)" />

          {/* knob: shadow, carriage, knob */}
          <Group transform={knobShadow} opacity={0.55}>
            <RoundedRect x={-24} y={-17} width={48} height={34} r={8} color="#000">
              <Blur blur={3} />
            </RoundedRect>
          </Group>
          <Group transform={knobPos}>
            <Group transform={knobScale}>
              <RoundedRect x={-25} y={-15} width={50} height={30} r={7}>
                <LinearGradient start={vec(0, -15)} end={vec(0, 15)} colors={["#d6dbe0", "#8f979f", "#5a616a"]} />
              </RoundedRect>
              <RoundedRect x={-24.4} y={-14.4} width={48.8} height={28.8} r={6.5} style="stroke" strokeWidth={0.8} color="rgba(255,255,255,0.55)" />
              <Circle cx={-21} cy={0} r={2.2} color="#3a4046" />
              <Circle cx={21} cy={0} r={2.2} color="#3a4046" />
              {/* collar */}
              <Circle cx={0} cy={0} r={KNOB_R}>
                <LinearGradient start={vec(-12, -14)} end={vec(12, 14)} colors={["#f4f6f8", "#7b838c", "#d5dae0"]} />
              </Circle>
              <Circle cx={0} cy={0} r={15.6}>
                <LinearGradient start={vec(0, -15)} end={vec(0, 15)} colors={["#4a1410", "#1a0705"]} />
              </Circle>
              <Path path={g.knurl} style="stroke" strokeWidth={1} color="rgba(255,120,100,0.35)" />
              <Circle cx={0} cy={0} r={11}>
                <RadialGradient c={vec(-3.5, -4.5)} r={16} colors={["#ff8a6e", "#e0301e", "#8a1409"]} positions={[0, 0.45, 1]} />
              </Circle>
              <Circle cx={0} cy={0} r={11} style="stroke" strokeWidth={0.8} color="rgba(60,5,2,0.6)" />
              <Oval x={-6.5} y={-9} width={10} height={5.5} color="rgba(255,255,255,0.5)" />
              <Group transform={[{ translateX: 1 }]} opacity={0.75}>
                <Path path={g.chev} style="stroke" strokeWidth={1.8} strokeCap="round" strokeJoin="round" color="rgba(70,6,2,0.8)" />
              </Group>
            </Group>
          </Group>
        </Group>
      </Canvas>

      <Text pointerEvents="none" style={[styles.label, { top: SLOT_Y + 51 }, done && styles.labelDone]}>
        {done ? doneLabel : label}
      </Text>

      <Animated.View
        style={[styles.hit, { left: CS - 32, top: SLOT_Y - 30 }, hitStyle]}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponderCapture={() => !doneRef.current}
        onResponderTerminationRequest={() => false}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { minWidth: 240, justifyContent: "center" },
  hit: { position: "absolute", width: 64, height: 60 },
  label: {
    position: "absolute",
    left: 0,
    right: 0,
    textAlign: "center",
    color: "#9aa1aa",
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: 2.2,
    textTransform: "uppercase",
    textShadowColor: "rgba(255,255,255,0.18)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 0,
  },
  labelDone: { color: "#6ee79a" },
});
