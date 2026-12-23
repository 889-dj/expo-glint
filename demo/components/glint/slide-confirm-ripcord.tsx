import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, LinearGradient, Path, RadialGradient, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  interpolateColor,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * SlideConfirmRipcord — a housing with a coiled spool and a braided cord that
 * ends in a T-grip. Drag the grip away: the slack cord straightens, thins and
 * tints from orange to red as it comes under tension, and the spool spins.
 * Past about 85% of the pull it snaps free: the cord recoils into the housing
 * with overshoot, the grip swings, the housing pops, flashes and its lamp
 * goes green. Let go early and the cord winds back in smoothly.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type SlideConfirmRipcordProps = {
  label?: string;
  doneLabel?: string;
  onConfirm?: () => void;
  /** Fraction (0..1) of the pull at which the cord snaps free. */
  threshold?: number;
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

const H = 108;
const CY = 54;
const HOUSE_L = 6;
const HOUSE_W = 76;
const EXIT_X = HOUSE_L + HOUSE_W;
const D0 = 64; // grip centre distance from the eyelet at rest
const GRIP_ATTACH = 11; // cord ends this far left of the grip centre
const CORD_LEN = 66;
const SPOOL_X = HOUSE_L + 35;

function sagOf(d: number) {
  "worklet";
  const slack = CORD_LEN - d;
  if (slack <= 0) return 0;
  return Math.min(Math.sqrt((3 * Math.max(d, 10) * slack) / 8) * 0.8, 30);
}

/** Cord geometry: base quad + braid ticks, as SVG path strings. */
function cordPaths(travel: number) {
  "worklet";
  const x0 = EXIT_X - 2;
  const d = Math.max(D0 + travel - GRIP_ATTACH, 6);
  const x1 = x0 + d + 2;
  const h = sagOf(d);
  const cx = (x0 + x1) / 2;
  const cy = CY + 2 * h;
  const base = `M${x0.toFixed(1)} ${CY} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x1.toFixed(1)} ${CY}`;
  const n = Math.max(4, Math.floor(d / 3.4));
  let ticks = "";
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const u = 1 - t;
    const px = u * u * x0 + 2 * u * t * cx + t * t * x1;
    const py = u * u * CY + 2 * u * t * cy + t * t * CY;
    let tx = 2 * u * (cx - x0) + 2 * t * (x1 - cx);
    let ty = 2 * u * (cy - CY) + 2 * t * (CY - cy);
    const l = Math.sqrt(tx * tx + ty * ty) || 1;
    tx /= l;
    ty /= l;
    const nx = -ty;
    const ny = tx;
    const w = 2.1;
    const s = 1.5;
    ticks += `M${(px - nx * w - tx * s).toFixed(1)} ${(py - ny * w - ty * s).toFixed(1)} L${(px + nx * w + tx * s).toFixed(1)} ${(py + ny * w + ty * s).toFixed(1)} `;
  }
  return { base, ticks };
}

export function SlideConfirmRipcord({
  label = "Pull to confirm",
  doneLabel = "Confirmed",
  onConfirm,
  threshold = 0.85,
  style,
  haptics = true,
}: SlideConfirmRipcordProps) {
  const [width, setWidth] = useState(320);
  const buzz = useHaptics(haptics);
  const [done, setDone] = useState(false);
  const taut = useRef(false); // cord has gone into high tension this pull
  const doneRef = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const cb = useRef(onConfirm);
  cb.current = onConfirm;

  const maxPx = Math.max(width - 28 - (EXIT_X + D0), 60);
  const maxSV = useSharedValue(maxPx);
  maxSV.value = maxPx;

  const x = useSharedValue(0); // grip travel from rest, px (negative = overshoot into the housing)
  const flash = useSharedValue(0);
  const pop = useSharedValue(0);
  const led = useSharedValue(0);
  const wobble = useSharedValue(0);
  const startX = useRef(0);

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );

  const snap = () => {
    doneRef.current = true;
    buzz("heavy"); // cord snaps free
    setDone(true);
    cb.current?.();
    x.value = withSpring(0, { damping: 5.5, stiffness: 240, mass: 0.7 });
    wobble.value = 0.7;
    wobble.value = withSpring(0, { damping: 3.5, stiffness: 70, mass: 0.8 });
    flash.value = 1;
    flash.value = withTiming(0, { duration: 900, easing: Easing.out(Easing.cubic) });
    pop.value = withSequence(withTiming(1, { duration: 70 }), withSpring(0, { damping: 5, stiffness: 320 }));
    led.value = withTiming(1, { duration: 120 });
    timers.current.push(
      setTimeout(() => {
        setDone(false);
        led.value = withTiming(0, { duration: 300 });
        doneRef.current = false;
      }, 2000),
    );
  };

  const onStart = (e: GestureResponderEvent) => {
    if (doneRef.current) return;
    cancelAnimation(x);
    const u0 = Math.max(x.value, 0) / maxPx;
    startX.current = pageX(e) - u0 * maxPx;
    taut.current = false;
  };
  const onMove = (e: GestureResponderEvent) => {
    if (doneRef.current) return;
    const u = Math.min(Math.max((pageX(e) - startX.current) / maxPx, 0), 1);
    x.value = (maxPx * (u - 0.2 * u * u)) / 0.8; // rubber-cord resistance
    if (u >= threshold) snap();
    else if (!taut.current && u >= threshold * 0.7) {
      taut.current = true;
      buzz("tick");
    }
  };
  const onEnd = () => {
    if (doneRef.current) return;
    x.value = withSpring(0, { damping: 17, stiffness: 150, mass: 0.9 });
  };

  // ---------- geometry ----------
  const g = useMemo(
    () => ({
      chev: Skia.Path.MakeFromSVGString("M3 -5 L8 0 L3 5 M-3 -5 L2 0 L-3 5")!,
      empty: Skia.Path.MakeFromSVGString("M0 0")!,
    }),
    [],
  );

  const pathBase = useDerivedValue(() => Skia.Path.MakeFromSVGString(cordPaths(Math.max(x.value, 8 - D0 + GRIP_ATTACH)).base) ?? g.empty);
  const pathTicks = useDerivedValue(() => Skia.Path.MakeFromSVGString(cordPaths(Math.max(x.value, 8 - D0 + GRIP_ATTACH)).ticks) ?? g.empty);
  const cordColor = useDerivedValue(() => interpolateColor(Math.min(Math.max(x.value / maxSV.value, 0), 1), [0, 0.6, 1], ["#d97a2a", "#f0552a", "#ff2d2d"]));
  const cordWidth = useDerivedValue(() => 4.6 - 1.5 * Math.min(Math.max(x.value / maxSV.value, 0), 1));
  const cordShadow = useDerivedValue(() => [{ translateX: 1 }, { translateY: 4 }]);
  const tickOpacity = useDerivedValue(() => 0.6 - 0.25 * Math.min(Math.max(x.value / maxSV.value, 0), 1));
  const gripPos = useDerivedValue(() => [{ translateX: EXIT_X + D0 + Math.max(x.value, 22 - D0) }, { translateY: CY }]);
  const gripTilt = useDerivedValue(() => {
    const d = Math.max(D0 + x.value - GRIP_ATTACH, 6);
    return [{ rotate: wobble.value + Math.atan2(sagOf(d) * 0.7, d) * 0.5 }];
  });
  const spoolRot = useDerivedValue(() => [{ rotate: -x.value * 0.07 }]);
  const housePop = useDerivedValue(() => [{ scale: 1 + pop.value * 0.07 }]);
  const flashR = useDerivedValue(() => 6 + (1 - flash.value) * 58);
  const flashOpacity = useDerivedValue(() => flash.value * 0.75);
  const rimOpacity = useDerivedValue(() => flash.value);
  const rays = useDerivedValue(() => {
    const t = 1 - flash.value;
    let s = "M0 0";
    const r0 = 8 + t * 18;
    const r1 = r0 + 10 * (1 - t) + 2;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      s += ` M${(Math.cos(a) * r0).toFixed(1)} ${(Math.sin(a) * r0).toFixed(1)} L${(Math.cos(a) * r1).toFixed(1)} ${(Math.sin(a) * r1).toFixed(1)}`;
    }
    return Skia.Path.MakeFromSVGString(s) ?? g.empty;
  });
  const rayOpacity = useDerivedValue(() => (flash.value > 0.02 ? flash.value : 0));
  const ledGlow = useDerivedValue(() => led.value * 0.6);
  const labelStyle = useAnimatedStyle(() => ({
    opacity: Math.max(1 - (x.value / maxSV.value) * 1.8, 0),
  }));
  const hitStyle = useAnimatedStyle(() => ({ transform: [{ translateX: Math.max(x.value, 22 - D0) }] }));

  const hx = HOUSE_L + HOUSE_W / 2;
  const hy = CY;

  return (
    <View style={[styles.root, { height: H }, style]} onLayout={(e) => setWidth(Math.max(e.nativeEvent.layout.width, 240))}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* faint guide line the cord will travel along */}
        <Path path={`M${EXIT_X + 6} ${CY + 38} H${width - 12}`} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.05)" />

        {/* housing */}
        <Group origin={vec(hx, hy)} transform={housePop}>
          <RoundedRect x={HOUSE_L + 1} y={CY - 36 + 5} width={HOUSE_W} height={72} r={14} color="rgba(0,0,0,0.5)" />
          <RoundedRect x={HOUSE_L} y={CY - 36} width={HOUSE_W} height={72} r={14}>
            <LinearGradient start={vec(0, CY - 36)} end={vec(0, CY + 36)} colors={["#4d535b", "#2a2e34", "#15181c"]} />
          </RoundedRect>
          <RoundedRect x={HOUSE_L + 1} y={CY - 35} width={HOUSE_W - 2} height={70} r={13} style="stroke" strokeWidth={1}>
            <LinearGradient start={vec(0, CY - 36)} end={vec(0, CY + 36)} colors={["rgba(255,255,255,0.45)", "rgba(255,255,255,0)", "rgba(0,0,0,0.5)"]} />
          </RoundedRect>
          {/* hazard stripe along the top */}
          <Group clip={Skia.RRectXY(Skia.XYWHRect(HOUSE_L + 8, CY - 30, HOUSE_W - 16, 6), 3, 3)}>
            <Path path={Array.from({ length: 9 }).map((_, i) => `M${HOUSE_L + 4 + i * 10} ${CY - 24} l6 0 l-6 -6 l-6 0 Z`).join(" ")} color="#e8a21a" />
            <RoundedRect x={HOUSE_L + 8} y={CY - 30} width={HOUSE_W - 16} height={6} r={3} color="rgba(0,0,0,0.0)" />
          </Group>
          {/* spool window */}
          <Circle cx={SPOOL_X} cy={CY + 2} r={25} color="rgba(0,0,0,0.55)" />
          <Circle cx={SPOOL_X} cy={CY + 2} r={24}>
            <LinearGradient start={vec(0, CY - 22)} end={vec(0, CY + 26)} colors={["#08090a", "#1d2024"]} />
          </Circle>
          <Group origin={vec(SPOOL_X, CY + 2)} transform={spoolRot}>
            {[21, 18.5, 16, 13.5].map((r, i) => (
              <Circle key={i} cx={SPOOL_X} cy={CY + 2} r={r} style="stroke" strokeWidth={2.2} color={i % 2 ? "#a8531b" : "#d97a2a"} />
            ))}
            <Circle cx={SPOOL_X} cy={CY + 2} r={10} color="#2a2d33" />
            {[0, 1, 2].map((i) => (
              <Group key={i} origin={vec(SPOOL_X, CY + 2)} transform={[{ rotate: (i * Math.PI * 2) / 3 }]}>
                <RoundedRect x={SPOOL_X - 1.6} y={CY + 2 - 9.5} width={3.2} height={9.5} r={1.6} color="#9aa1aa" />
              </Group>
            ))}
          </Group>
          <Circle cx={SPOOL_X} cy={CY + 2} r={3.6}>
            <RadialGradient c={vec(SPOOL_X - 1, CY + 1)} r={5} colors={["#f2f4f6", "#6d7580"]} />
          </Circle>
          <Circle cx={SPOOL_X} cy={CY + 2} r={24} style="stroke" strokeWidth={1.2}>
            <LinearGradient start={vec(0, CY - 22)} end={vec(0, CY + 26)} colors={["rgba(0,0,0,0.7)", "rgba(255,255,255,0.35)"]} />
          </Circle>
          {/* cord eyelet */}
          <Circle cx={EXIT_X - 3} cy={CY} r={8.5}>
            <LinearGradient start={vec(EXIT_X - 10, CY - 8)} end={vec(EXIT_X + 4, CY + 8)} colors={["#f3d98e", "#a8741c", "#e0b24a"]} />
          </Circle>
          <Circle cx={EXIT_X - 3} cy={CY} r={5.2} color="#0b0b0c" />
          {/* lamp */}
          <Circle cx={HOUSE_L + HOUSE_W - 13} cy={CY + 27} r={3.2} color="#4d1411" />
          <Circle cx={HOUSE_L + HOUSE_W - 13} cy={CY + 27} r={3.2} color="#4ade80" opacity={led} />
          <Circle cx={HOUSE_L + HOUSE_W - 13} cy={CY + 27} r={8} color="#4ade80" opacity={ledGlow} />
          {/* screws */}
          {[
            [HOUSE_L + 8, CY + 27],
            [HOUSE_L + 8, CY - 20],
          ].map(([sx, sy], i) => (
            <Group key={i}>
              <Circle cx={sx} cy={sy} r={3} color="#0d0f11" />
              <Circle cx={sx} cy={sy} r={2.3} color="#7a828b" />
              <Path path={`M${sx - 1.5} ${sy + 0.4} L${sx + 1.5} ${sy - 0.4}`} style="stroke" strokeWidth={0.8} color="#1a1c1f" />
            </Group>
          ))}
          {/* engraved arrows */}
          <Group transform={[{ translateX: HOUSE_L + HOUSE_W - 20 }, { translateY: CY - 14 }]} opacity={0.8}>
            <Path path={g.chev} style="stroke" strokeWidth={1.6} strokeCap="round" strokeJoin="round" color="rgba(0,0,0,0.6)" />
          </Group>
          {/* pop flash rim */}
          <RoundedRect x={HOUSE_L - 1} y={CY - 37} width={HOUSE_W + 2} height={74} r={15} style="stroke" strokeWidth={2.5} color="#ffd27a" opacity={rimOpacity} />
        </Group>

        {/* cord: shadow, dark relief, body, braid */}
        <Group transform={cordShadow} opacity={0.35}>
          <Path path={pathBase} style="stroke" strokeWidth={cordWidth} strokeCap="round" color="#000" />
        </Group>
        <Path path={pathBase} style="stroke" strokeWidth={cordWidth} strokeCap="round" color={cordColor} />
        <Group transform={[{ translateX: 0.9 }]} opacity={0.5}>
          <Path path={pathTicks} style="stroke" strokeWidth={1.2} strokeCap="butt" color="#3a1204" />
        </Group>
        <Path path={pathTicks} style="stroke" strokeWidth={1.1} strokeCap="butt" color="#ffe3b8" opacity={tickOpacity} />

        {/* T-grip */}
        <Group transform={gripPos}>
          <Group origin={vec(-GRIP_ATTACH, 0)} transform={gripTilt}>
            <RoundedRect x={-5} y={-22} width={20} height={50} r={8} color="rgba(0,0,0,0.45)" />
            <RoundedRect x={-8} y={-24} width={16} height={48} r={8}>
              <LinearGradient start={vec(-8, 0)} end={vec(8, 0)} colors={["#7d1a14", "#ff6a4a", "#e23a22", "#8f1d16"]} positions={[0, 0.3, 0.6, 1]} />
            </RoundedRect>
            {Array.from({ length: 7 }).map((_, i) => (
              <Path key={i} path={`M-7 ${-17 + i * 5.6} H7`} style="stroke" strokeWidth={1.1} color="rgba(60,6,2,0.55)" />
            ))}
            <RoundedRect x={-5.4} y={-20} width={2.6} height={40} r={1.3} color="rgba(255,235,220,0.38)" />
            {/* metal clevis joining cord and grip */}
            <Circle cx={-GRIP_ATTACH + 1} cy={0} r={4.2} style="stroke" strokeWidth={2.2}>
              <LinearGradient start={vec(-GRIP_ATTACH - 4, -4)} end={vec(-GRIP_ATTACH + 5, 4)} colors={["#f4f6f8", "#6c747d"]} />
            </Circle>
            <RoundedRect x={-GRIP_ATTACH + 4} y={-2.2} width={GRIP_ATTACH - 4} height={4.4} r={2}>
              <LinearGradient start={vec(0, -2)} end={vec(0, 2)} colors={["#e7eaee", "#7b838c"]} />
            </RoundedRect>
          </Group>
        </Group>

        {/* snap flash at the eyelet */}
        <Circle cx={EXIT_X - 3} cy={CY} r={flashR} opacity={flashOpacity}>
          <RadialGradient c={vec(EXIT_X - 3, CY)} r={64} colors={["rgba(255,235,170,1)", "rgba(255,150,40,0.45)", "rgba(255,120,20,0)"]} />
        </Circle>
        <Group transform={[{ translateX: EXIT_X - 3 }, { translateY: CY }]}>
          <Path path={rays} style="stroke" strokeWidth={2} strokeCap="round" color="#ffd98a" opacity={rayOpacity} />
        </Group>
      </Canvas>

      {!done ? (
  <Animated.Text pointerEvents="none" style={[styles.label, { left: EXIT_X + D0 + 34, right: 10, top: CY - 11 }, labelStyle]} numberOfLines={1}>
          {label}
        </Animated.Text>
      ) : null}
      {done ? (
        <Text pointerEvents="none" style={[styles.label, styles.doneLabel, { left: EXIT_X + D0 + 34, right: 10, top: CY - 11 }]} numberOfLines={1}>
          {doneLabel}
        </Text>
      ) : null}

      <Animated.View
        style={[styles.hit, { left: EXIT_X + D0 - 30, top: CY - 40 }, hitStyle]}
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
  hit: { position: "absolute", width: 64, height: 80 },
  label: { position: "absolute", textAlign: "center", color: "#a1a1aa", fontSize: 15, fontWeight: "600", letterSpacing: 0.3, lineHeight: 22 },
  doneLabel: { color: "#86efac" },
});
