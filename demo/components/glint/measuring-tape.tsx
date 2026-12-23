import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, RadialGradient, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * MeasuringTape — a tape measure that sets a value. Drag the hook (or the
 * blade) to pull the tape out of its case; the number under the red hairline at
 * the mouth is the value, and you feel each step go by. Press the button on the
 * case and the spring reels it back in with a clack.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type MeasuringTapeProps = {
  /** Value with the tape fully retracted. */
  min?: number;
  /** Value with the tape fully pulled out. */
  max?: number;
  /** Smallest change in value. */
  step?: number;
  /** Unit printed next to the readout. */
  unit?: string;
  /** Controlled value. */
  value?: number;
  /** Starting value when uncontrolled. */
  defaultValue?: number;
  /** Called as the value changes while pulling, and with `min` on snap back. */
  onChange?: (value: number) => void;
  /** Colour of the case shell. */
  color?: string;
  /** Colour of the tape blade. */
  tapeColor?: string;
  /** Colour of the retract button and the reading hairline. */
  accentColor?: string;
  /** Ticks while pulling and a clack on snap back. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const W = 348;
const H = 190;
const CASE_X = 6;
const CASE_Y = 24;
const CASE_W = 122;
const CASE_H = 132;
const MOUTH = CASE_X + CASE_W; // where the blade leaves the case
const STUB = 18; // blade showing when fully retracted
const TRAVEL = W - MOUTH - STUB - 12;
const TAPE_Y = 106;
const TAPE_H = 40;
const LEN = TRAVEL + STUB;
const HUB = { x: CASE_X + 46, y: CASE_Y + 76 };

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

function niceStep(raw: number) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

export function MeasuringTape({
  min = 0,
  max = 100,
  step = 1,
  unit = "cm",
  value,
  defaultValue,
  onChange,
  color = "#f2b308",
  tapeColor = "#fde68a",
  accentColor = "#ef4444",
  haptics = true,
  style,
}: MeasuringTapeProps) {
  const buzz = useHaptics(haptics);
  const span = max - min > 0 ? max - min : 1;
  const inc = step > 0 ? step : 1;
  const decimals = Math.min(4, (String(inc).split(".")[1] ?? "").length);

  const quantize = (v: number) => {
    const q = clamp(min + Math.round((v - min) / inc) * inc, min, min + span);
    return Number(q.toFixed(decimals));
  };
  const extOf = (v: number) => (clamp(v - min, 0, span) / span) * TRAVEL;

  const [inner, setInner] = useState(() => quantize(defaultValue ?? min + span * 0.4));
  const [live, setLive] = useState<number | null>(null);
  const [rev, setRev] = useState(0); // bumps after a drag so a controlled value re-asserts itself
  const current = quantize(value ?? inner);
  const shown = live ?? current;

  const ext = useSharedValue(extOf(current)); // px of blade pulled beyond the stub
  const recoil = useSharedValue(0);
  const press = useSharedValue(0);
  const drag = useRef({ active: false, x0: 0, e0: 0, last: current });
  const snapping = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  useEffect(() => {
    if (drag.current.active || snapping.current) return;
    ext.value = withSpring(extOf(current), { damping: 22, stiffness: 220, overshootClamping: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, min, max, rev]);

  const commit = (v: number) => {
    if (value === undefined) setInner(v);
    onChange?.(v);
  };

  const onStart = (e: GestureResponderEvent) => {
    if (timer.current) clearTimeout(timer.current);
    snapping.current = false;
    cancelAnimation(ext);
    drag.current = { active: true, x0: e.nativeEvent.pageX, e0: ext.value, last: quantize(min + (ext.value / TRAVEL) * span) };
    setLive(drag.current.last);
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = drag.current;
    if (!d.active) return;
    const x = clamp(d.e0 + e.nativeEvent.pageX - d.x0, 0, TRAVEL);
    ext.value = x;
    const v = quantize(min + (x / TRAVEL) * span);
    if (v !== d.last) {
      d.last = v;
      buzz(v === min || v === min + span ? "medium" : "tick");
      setLive(v);
      commit(v);
    }
  };
  const onEnd = () => {
    const d = drag.current;
    if (!d.active) return;
    d.active = false;
    setLive(null);
    setRev((r) => r + 1);
  };

  const snapBack = () => {
    const from = ext.value;
    if (from < 0.5 && current === min) return;
    drag.current.active = false;
    setLive(null);
    snapping.current = true;
    const ms = Math.round(120 + (from / TRAVEL) * 240);
    buzz("light");
    ext.value = withTiming(0, { duration: ms, easing: Easing.in(Easing.quad) });
    recoil.value = withDelay(ms, withSequence(withTiming(-6, { duration: 45 }), withSpring(0, { damping: 7, stiffness: 420, mass: 0.6 })));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      snapping.current = false;
      buzz("heavy");
      setRev((r) => r + 1);
    }, ms);
    if (current !== min) commit(Number(min.toFixed(decimals)));
  };

  // ---- blade graduations ----------------------------------------------------
  const marks = useMemo(() => {
    const ppu = TRAVEL / span;
    const major = niceStep(34 / ppu);
    // 2, 20, 200... split into quarters so the small ticks land on whole halves and fives
    const lead = Math.round(major / Math.pow(10, Math.floor(Math.log10(major) + 1e-9)));
    const minor = major / (lead === 2 ? 4 : major * ppu >= 50 ? 10 : 5);
    let small = "";
    let big = "";
    const labels: { v: string; x: number }[] = [];
    // tape coords: the hook is at x = LEN, numbers grow toward the case
    const count = Math.floor(span / minor + 1e-6);
    for (let i = 0; i <= count; i++) {
      const rel = i * minor;
      const x = LEN - STUB - rel * ppu;
      const abs = min + rel;
      const isMajor = Math.abs(abs / major - Math.round(abs / major)) < 1e-6;
      const len = isMajor ? 13 : 7;
      const seg = `M${x.toFixed(2)} 1V${len}M${x.toFixed(2)} ${TAPE_H - 1}V${TAPE_H - len * 0.6}`;
      if (isMajor) {
        big += seg;
        labels.push({ v: String(Number(abs.toFixed(4))), x });
      } else small += seg;
    }
    return { small, big, labels };
  }, [min, span]);

  const paths = useMemo(() => {
    const make = (d: string) => Skia.Path.MakeFromSVGString(d || "M0 0")!;
    const hx = HUB.x;
    const hy = HUB.y;
    let spokes = "";
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      spokes += `M${hx + Math.cos(a) * 12} ${hy + Math.sin(a) * 12}L${hx + Math.cos(a) * 28} ${hy + Math.sin(a) * 28}`;
    }
    let grip = "";
    for (let i = 0; i < 7; i++) grip += `M${CASE_X + 16 + i * 9} ${CASE_Y + CASE_H - 13}l5 8`;
    return { small: make(marks.small), big: make(marks.big), spokes: make(spokes), grip: make(grip) };
  }, [marks]);

  const bladeT = useDerivedValue(() => [{ translateX: MOUTH + STUB + ext.value - LEN }]);
  const hookT = useDerivedValue(() => [{ translateX: MOUTH + STUB + ext.value }]);
  const reelT = useDerivedValue(() => [{ rotate: ext.value / 22 }]);
  const bladeShadowW = useDerivedValue(() => STUB + ext.value);

  const labelStyle = useAnimatedStyle(() => ({ transform: [{ translateX: STUB + ext.value - LEN }] }));
  const caseStyle = useAnimatedStyle(() => ({ transform: [{ translateX: recoil.value }] }));
  const btnStyle = useAnimatedStyle(() => ({ transform: [{ translateY: press.value * 2.5 }, { scale: 1 - press.value * 0.05 }] }));
  const hitStyle = useAnimatedStyle(() => ({ width: ext.value + STUB + 36 }));

  const claim = () => true;
  const deny = () => false;

  return (
    <View
      style={[{ width: W, height: H }, style]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Measuring tape"
      accessibilityValue={{ text: `${shown.toFixed(decimals)} ${unit}` }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => commit(quantize(current + (e.nativeEvent.actionName === "increment" ? inc : -inc)))}
    >
      {/* blade */}
      <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
        <RoundedRect x={MOUTH} y={TAPE_Y + 9} width={bladeShadowW} height={TAPE_H} r={2} color="rgba(0,0,0,0.6)">
          <BlurMask blur={6} style="normal" />
        </RoundedRect>
        <Group clip={{ x: MOUTH, y: 0, width: W - MOUTH, height: H }}>
          <Group transform={bladeT}>
            <RoundedRect x={0} y={TAPE_Y} width={LEN} height={TAPE_H} r={1} color={tapeColor} />
          </Group>
          {/* concave steel: shade along the edges, sheen along the spine */}
          <Group transform={bladeT}>
            <RoundedRect x={0} y={TAPE_Y} width={LEN} height={TAPE_H} r={1}>
              <LinearGradient
                start={vec(0, TAPE_Y)}
                end={vec(0, TAPE_Y + TAPE_H)}
                colors={["rgba(90,60,0,0.45)", "rgba(255,255,255,0.1)", "rgba(255,255,255,0.65)", "rgba(120,80,0,0.08)", "rgba(90,60,0,0.5)"]}
                positions={[0, 0.2, 0.38, 0.7, 1]}
              />
            </RoundedRect>
            <Group transform={[{ translateY: TAPE_Y }]}>
              <Path path={paths.small} style="stroke" strokeWidth={0.8} color="rgba(35,25,0,0.6)" />
              <Path path={paths.big} style="stroke" strokeWidth={1.4} color="#231900" />
            </Group>
          </Group>
        </Group>
      </Canvas>

      {/* numbers printed on the blade */}
      <View pointerEvents="none" style={{ position: "absolute", left: MOUTH, top: TAPE_Y + 13, width: W - MOUTH, height: 16, overflow: "hidden" }}>
        <Animated.View style={[{ width: LEN, height: 16 }, labelStyle]}>
          {marks.labels.map((l) => (
            <Text key={l.v} allowFontScaling={false} style={[styles.mark, { left: l.x - 20 }]}>
              {l.v}
            </Text>
          ))}
        </Animated.View>
      </View>

      {/* metal hook */}
      <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Group transform={hookT}>
          <RoundedRect x={-9} y={TAPE_Y - 1} width={12} height={TAPE_H + 2} r={2}>
            <LinearGradient start={vec(-9, TAPE_Y)} end={vec(3, TAPE_Y)} colors={["#71717a", "#e4e4e7", "#a1a1aa"]} />
          </RoundedRect>
          <RoundedRect x={1} y={TAPE_Y - 4} width={7} height={TAPE_H + 14} r={2}>
            <LinearGradient start={vec(1, 0)} end={vec(8, 0)} colors={["#fafafa", "#a1a1aa", "#52525b"]} />
          </RoundedRect>
          {[TAPE_Y + 9, TAPE_Y + TAPE_H - 9].map((y) => (
            <Group key={y}>
              <Circle cx={-3.5} cy={y} r={2.4} color="#52525b" />
              <Circle cx={-4} cy={y - 0.6} r={1.2} color="#f4f4f5" />
            </Group>
          ))}
        </Group>
      </Canvas>

      {/* case */}
      <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, caseStyle]}>
        <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
          <RoundedRect x={CASE_X + 2} y={CASE_Y + 12} width={CASE_W} height={CASE_H} r={28} color="rgba(0,0,0,0.65)">
            <BlurMask blur={10} style="normal" />
          </RoundedRect>
          {/* rubber bumper, then the shell */}
          <RoundedRect x={CASE_X} y={CASE_Y} width={CASE_W} height={CASE_H} r={28} color="#18181b" />
          <RoundedRect x={CASE_X + 1} y={CASE_Y + 1} width={CASE_W - 2} height={CASE_H - 2} r={27} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.2)" />
          <RoundedRect x={CASE_X + 7} y={CASE_Y + 7} width={CASE_W - 11} height={CASE_H - 24} r={22} color={color} />
          <RoundedRect x={CASE_X + 7} y={CASE_Y + 7} width={CASE_W - 11} height={CASE_H - 24} r={22}>
            <LinearGradient
              start={vec(CASE_X, CASE_Y)}
              end={vec(CASE_X + CASE_W * 0.6, CASE_Y + CASE_H)}
              colors={["rgba(255,255,255,0.45)", "rgba(255,255,255,0)", "rgba(0,0,0,0.35)"]}
              positions={[0, 0.4, 1]}
            />
          </RoundedRect>
          <Path path={paths.grip} style="stroke" strokeWidth={3} strokeCap="round" color="#3f3f46" />
          {/* reel window */}
          <Circle cx={HUB.x} cy={HUB.y} r={34} color="rgba(0,0,0,0.45)" />
          <Circle cx={HUB.x} cy={HUB.y} r={31}>
            <RadialGradient c={vec(HUB.x - 10, HUB.y - 12)} r={46} colors={["#52525b", "#18181b"]} />
          </Circle>
          <Group origin={vec(HUB.x, HUB.y)} transform={reelT}>
            <Path path={paths.spokes} style="stroke" strokeWidth={4} strokeCap="round" color="#a1a1aa" />
          </Group>
          <Circle cx={HUB.x} cy={HUB.y} r={9}>
            <LinearGradient start={vec(HUB.x - 6, HUB.y - 9)} end={vec(HUB.x + 6, HUB.y + 9)} colors={["#fafafa", "#71717a"]} />
          </Circle>
          <Circle cx={HUB.x} cy={HUB.y} r={31} style="stroke" strokeWidth={1.5} color="rgba(255,255,255,0.22)" />
          {/* mouth slot and reading hairline */}
          <RoundedRect x={MOUTH - 7} y={TAPE_Y - 6} width={9} height={TAPE_H + 12} r={3} color="#09090b" />
          <RoundedRect x={MOUTH - 7} y={TAPE_Y - 6} width={3} height={TAPE_H + 12} r={1.5} color="#3f3f46" />
          <RoundedRect x={MOUTH + 1} y={TAPE_Y - 7} width={2} height={TAPE_H + 14} r={1} color={accentColor} />
          {/* readout window */}
          <RoundedRect x={CASE_X + 16} y={CASE_Y + 13} width={CASE_W - 30} height={26} r={6} color="#1a2118" />
          <RoundedRect x={CASE_X + 16} y={CASE_Y + 13} width={CASE_W - 30} height={26} r={6} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.7)" />
        </Canvas>

        <View pointerEvents="none" style={styles.readout}>
          <Text allowFontScaling={false} numberOfLines={1} style={styles.value}>
            {shown.toFixed(decimals)}
            <Text style={styles.unit}> {unit}</Text>
          </Text>
        </View>

        {/* retract button */}
        <Animated.View
          style={[styles.button, btnStyle]}
          accessible
          accessibilityRole="button"
          accessibilityLabel="Retract tape"
          onAccessibilityTap={snapBack}
          onStartShouldSetResponder={claim}
          onResponderTerminationRequest={deny}
          onTouchStart={() => {
            press.value = withTiming(1, { duration: 60 });
            snapBack();
          }}
          onTouchEnd={() => (press.value = withSpring(0, { damping: 12, stiffness: 400 }))}
          onTouchCancel={() => (press.value = withSpring(0))}
        >
          <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Circle cx={19} cy={21} r={17} color="rgba(0,0,0,0.5)">
              <BlurMask blur={2.5} style="normal" />
            </Circle>
            <Circle cx={19} cy={19} r={17} color="#18181b" />
            <Circle cx={19} cy={18} r={14} color={accentColor} />
            <Circle cx={19} cy={18} r={14}>
              <RadialGradient c={vec(14, 12)} r={22} colors={["rgba(255,255,255,0.55)", "rgba(255,255,255,0)", "rgba(0,0,0,0.35)"]} positions={[0, 0.45, 1]} />
            </Circle>
          </Canvas>
        </Animated.View>
      </Animated.View>

      {/* drag target over the blade and hook */}
      <Animated.View
        style={[{ position: "absolute", left: MOUTH + 4, top: TAPE_Y - 18, height: TAPE_H + 40 }, hitStyle]}
        onStartShouldSetResponder={claim}
        onResponderTerminationRequest={deny}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { position: "absolute", top: 0, width: 40, textAlign: "center", fontSize: 11, lineHeight: 15, fontWeight: "800", color: "#231900", fontVariant: ["tabular-nums"] },
  readout: { position: "absolute", left: CASE_X + 16, top: CASE_Y + 13, width: CASE_W - 30, height: 26, alignItems: "center", justifyContent: "center" },
  value: { color: "#bef264", fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"] },
  unit: { color: "#84a345", fontSize: 11, fontWeight: "600" },
  button: { position: "absolute", left: CASE_X + CASE_W - 42, top: CASE_Y + 46, width: 38, height: 40 },
});
