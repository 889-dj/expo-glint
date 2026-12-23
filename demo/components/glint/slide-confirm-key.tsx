import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, LinearGradient, Path, RadialGradient, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * SlideConfirmKey — a brass key sits on a dark rail. Drag it toward the
 * padlock on the right. Let go early and it springs back. Push it all the way
 * in and the key seats in the lock, turns a quarter turn (seen edge-on, the
 * bow flattens, the keyhole plug rotates), the shackle springs open with a
 * snap, a shine runs across the body and the lamp goes green.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type SlideConfirmKeyProps = {
  label?: string;
  doneLabel?: string;
  onConfirm?: () => void;
  /** Milliseconds the open lock stays open before it re-arms. 0 keeps it open. */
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

const H = 112;
const AXIS = 78; // y of the key shaft and keyhole
const KEY_X = 12; // key left edge at rest
const KEY_L = 86; // key length
const LOCK_W = 64;
const LOCK_H = 52;
const LOCK_TOP = AXIS - LOCK_H / 2;
const SPRING_BACK = { damping: 13, stiffness: 190, mass: 0.9 };

// key outline, local coords: x along the shaft, y=0 on the shaft axis
const KEY_BODY =
  "M13 -15 A15 15 0 1 0 13 15 A15 15 0 1 0 13 -15 Z" + // bow
  "M26 -3.6 L86 -3.6 L86 9 L80 9 L80 4 L74 4 L74 9 L68 9 L68 5.4 L63 5.4 L63 9 L57 9 L57 3.6 L26 3.6 Z"; // shaft + bit
const KEY_SHAFT_HI = "M30 -2 L84 -2";
const KEY_COLLAR = "M27 -7 L33 -7 L33 7 L27 7 Z";
const SHACKLE = "M14 6 L14 -16 A18 18 0 0 1 50 -16 L50 6";
const KEYHOLE = "M0 -6.4 A3.8 3.8 0 1 0 0.01 -6.4 Z M-2.3 -3 L-3.4 8 L3.4 8 L2.3 -3 Z";
const SPARK = "M0 -9 L1.7 -1.7 L9 0 L1.7 1.7 L0 9 L-1.7 1.7 L-9 0 L-1.7 -1.7 Z";

export function SlideConfirmKey({
  label = "Slide to unlock",
  doneLabel = "Unlocked",
  onConfirm,
  resetAfter = 2200,
  style,
  haptics = true,
}: SlideConfirmKeyProps) {
  const [width, setWidth] = useState(320);
  const buzz = useHaptics(haptics);
  const [done, setDone] = useState(false);
  const armed = useRef(false); // past the point where letting go unlocks
  const doneRef = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const cb = useRef(onConfirm);
  cb.current = onConfirm;

  const k = useSharedValue(0); // key travel in px
  const turn = useSharedValue(0); // 0..1 quarter turn
  const open = useSharedValue(0); // shackle spring
  const shine = useSharedValue(0);
  const lamp = useSharedValue(0);
  const startX = useRef(0);

  const lockL = width - 14 - LOCK_W;
  const holeX = lockL + LOCK_W / 2;
  const max = Math.max(holeX - (KEY_X + KEY_L), 20);
  const maxSV = useSharedValue(max);
  maxSV.value = max;

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );

  const onStart = (e: GestureResponderEvent) => {
    if (doneRef.current) return;
    cancelAnimation(k);
    startX.current = pageX(e) - k.value;
    armed.current = false;
  };
  const onMove = (e: GestureResponderEvent) => {
    if (doneRef.current) return;
    k.value = Math.min(Math.max(pageX(e) - startX.current, 0), max);
    if (!armed.current && k.value >= max * 0.9) {
      armed.current = true;
      buzz("tick");
    } else if (armed.current && k.value < max * 0.85) {
      armed.current = false;
    }
  };
  const onEnd = () => {
    if (doneRef.current) return;
    if (k.value >= max * 0.9) {
      doneRef.current = true;
      k.value = withTiming(max, { duration: 140, easing: Easing.out(Easing.quad) });
      turn.value = withDelay(180, withTiming(1, { duration: 360, easing: Easing.inOut(Easing.cubic) }));
      open.value = withDelay(560, withSpring(1, { damping: 6, stiffness: 300, mass: 0.55 }));
      shine.value = withDelay(600, withTiming(1, { duration: 750, easing: Easing.inOut(Easing.quad) }));
      lamp.value = withDelay(560, withTiming(1, { duration: 160 }));
      timers.current.push(setTimeout(() => buzz("medium"), 140)); // key seats in the lock
      timers.current.push(
        setTimeout(() => {
          buzz("success"); // shackle springs open
          setDone(true);
          cb.current?.();
        }, 580),
      );
      if (resetAfter > 0) {
        timers.current.push(
          setTimeout(() => {
            setDone(false);
            lamp.value = withTiming(0, { duration: 200 });
            shine.value = 0;
            open.value = withTiming(0, { duration: 320, easing: Easing.in(Easing.cubic) });
            turn.value = withDelay(260, withTiming(0, { duration: 300, easing: Easing.inOut(Easing.cubic) }));
            k.value = withDelay(620, withTiming(0, { duration: 520, easing: Easing.out(Easing.cubic) }));
            timers.current.push(
              setTimeout(() => {
                doneRef.current = false;
              }, 1150),
            );
          }, 580 + resetAfter),
        );
      }
    } else {
      k.value = withSpring(0, SPRING_BACK);
    }
  };

  // ---------- static geometry ----------
  const g = useMemo(
    () => ({
      key: Skia.Path.MakeFromSVGString(KEY_BODY)!,
      hi: Skia.Path.MakeFromSVGString(KEY_SHAFT_HI)!,
      collar: Skia.Path.MakeFromSVGString(KEY_COLLAR)!,
      shackle: Skia.Path.MakeFromSVGString(SHACKLE)!,
      hole: Skia.Path.MakeFromSVGString(KEYHOLE)!,
      spark: Skia.Path.MakeFromSVGString(SPARK)!,
      band: Skia.Path.MakeFromSVGString("M0 0 L18 0 L2 60 L-16 60 Z")!,
    }),
    [],
  );
  const bodyClip = useMemo(
    () => Skia.RRectXY(Skia.XYWHRect(lockL, LOCK_TOP, LOCK_W, LOCK_H), 9, 9),
    [lockL],
  );

  // ---------- animated bits ----------
  const keyMove = useDerivedValue(() => [{ translateX: KEY_X + k.value }]);
  const keyTurn = useDerivedValue(() => [{ scaleY: Math.max(0.3, Math.cos(turn.value * Math.PI * 0.5)) }]);
  const keyShadow = useDerivedValue(() => [{ translateX: KEY_X + k.value + 2 }, { translateY: AXIS + 5 }]);
  const plugTurn = useDerivedValue(() => [{ rotate: turn.value * Math.PI * 0.5 }]);
  const shackleLift = useDerivedValue(() => [{ translateY: -open.value * 9 }]);
  const shackleSwing = useDerivedValue(() => [{ rotate: -open.value * 0.32 }]);
  const bandMove = useDerivedValue(() => [{ translateX: lockL - 20 + shine.value * (LOCK_W + 44) }]);
  const bandOpacity = useDerivedValue(() => (shine.value > 0 && shine.value < 1 ? 0.85 : 0));
  const sparkT = useDerivedValue(() => {
    const s = Math.sin(Math.min(Math.max(shine.value, 0), 1) * Math.PI);
    return [{ scale: 0.01 + s * 1.15 }, { rotate: shine.value * 1.2 }];
  });
  const sparkOpacity = useDerivedValue(() => Math.min(Math.sin(Math.min(Math.max(shine.value, 0), 1) * Math.PI) * 1.6, 1));
  const lampGlow = useDerivedValue(() => lamp.value * 0.55);
  const labelStyle = useAnimatedStyle(() => ({
    opacity: Math.max(1 - (k.value / maxSV.value) * 1.7, 0),
    transform: [{ translateX: k.value * 0.15 }],
  }));
  const hitStyle = useAnimatedStyle(() => ({ transform: [{ translateX: k.value }] }));

  return (
    <View style={[styles.root, { height: H }, style]} onLayout={(e) => setWidth(Math.max(e.nativeEvent.layout.width, 240))}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* rail */}
        <RoundedRect x={8} y={AXIS - 14} width={lockL + 12} height={28} r={14}>
          <LinearGradient start={vec(0, AXIS - 14)} end={vec(0, AXIS + 14)} colors={["#4a4030", "#15110a", "#6a5a3c"]} positions={[0, 0.5, 1]} />
        </RoundedRect>
        <RoundedRect x={11} y={AXIS - 11} width={lockL + 9} height={22} r={11}>
          <LinearGradient start={vec(0, AXIS - 11)} end={vec(0, AXIS + 11)} colors={["#050403", "#17120b", "#2b2316"]} />
        </RoundedRect>
        {/* engraved travel ticks */}
        {Array.from({ length: Math.max(0, Math.floor((lockL - KEY_X - KEY_L - 20) / 14)) }).map((_, i) => (
          <Circle key={i} cx={KEY_X + KEY_L + 18 + i * 14} cy={AXIS} r={1.2} color="rgba(214,170,80,0.28)" />
        ))}

        {/* padlock: shadow, shackle (behind), body */}
        <RoundedRect x={lockL + 1} y={LOCK_TOP + 5} width={LOCK_W} height={LOCK_H} r={9} color="rgba(0,0,0,0.55)" />
        <Group transform={shackleLift}>
          <Group origin={vec(lockL + 14, LOCK_TOP)} transform={shackleSwing}>
            <Group transform={[{ translateX: lockL }, { translateY: LOCK_TOP }]}>
              <Path path={g.shackle} style="stroke" strokeWidth={10} strokeCap="round" color="#14171a" />
              <Path path={g.shackle} style="stroke" strokeWidth={7.5} strokeCap="round">
                <LinearGradient start={vec(10, 0)} end={vec(54, 0)} colors={["#59616a", "#f1f4f6", "#9aa2aa", "#4a5159"]} positions={[0, 0.35, 0.7, 1]} />
              </Path>
            </Group>
          </Group>
        </Group>
        <RoundedRect x={lockL} y={LOCK_TOP} width={LOCK_W} height={LOCK_H} r={9}>
          <LinearGradient start={vec(0, LOCK_TOP)} end={vec(0, LOCK_TOP + LOCK_H)} colors={["#a9b2bb", "#6f7882", "#3e454d", "#2b3036"]} positions={[0, 0.3, 0.8, 1]} />
        </RoundedRect>
        <RoundedRect x={lockL + 1} y={LOCK_TOP + 1} width={LOCK_W - 2} height={LOCK_H - 2} r={8} style="stroke" strokeWidth={1}>
          <LinearGradient start={vec(0, LOCK_TOP)} end={vec(0, LOCK_TOP + LOCK_H)} colors={["rgba(255,255,255,0.7)", "rgba(255,255,255,0)", "rgba(0,0,0,0.5)"]} />
        </RoundedRect>
        {/* engraving + rivets */}
        <Path path={`M${lockL + 9} ${LOCK_TOP + LOCK_H - 8} H${lockL + LOCK_W - 9}`} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.55)" />
        <Path path={`M${lockL + 9} ${LOCK_TOP + LOCK_H - 7} H${lockL + LOCK_W - 9}`} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.22)" />
        {[
          [7, 7],
          [LOCK_W - 7, 7],
          [7, LOCK_H - 7],
          [LOCK_W - 7, LOCK_H - 7],
        ].map(([dx, dy], i) => (
          <Group key={i}>
            <Circle cx={lockL + dx} cy={LOCK_TOP + dy} r={2.6} color="rgba(0,0,0,0.5)" />
            <Circle cx={lockL + dx} cy={LOCK_TOP + dy - 0.2} r={2}>
              <RadialGradient c={vec(lockL + dx - 0.6, LOCK_TOP + dy - 0.8)} r={2.6} colors={["#f2f4f6", "#707982"]} />
            </Circle>
          </Group>
        ))}
        {/* lamp */}
        <Circle cx={lockL + LOCK_W / 2} cy={LOCK_TOP + 7} r={2.4} color="#5a1310" />
        <Circle cx={lockL + LOCK_W / 2} cy={LOCK_TOP + 7} r={2.4} color="#4ade80" opacity={lamp} />
        <Circle cx={lockL + LOCK_W / 2} cy={LOCK_TOP + 7} r={6} color="#4ade80" opacity={lampGlow} />

        {/* brass escutcheon + rotating plug */}
        <Circle cx={holeX} cy={AXIS + 2} r={18.5} color="rgba(0,0,0,0.4)" />
        <Circle cx={holeX} cy={AXIS} r={18}>
          <LinearGradient start={vec(holeX - 14, AXIS - 16)} end={vec(holeX + 14, AXIS + 16)} colors={["#f8e3a0", "#d6a640", "#8b5e16", "#d9aa48"]} positions={[0, 0.35, 0.75, 1]} />
        </Circle>
        <Circle cx={holeX} cy={AXIS} r={17.2} style="stroke" strokeWidth={0.8} color="rgba(60,36,6,0.7)" />
        <Circle cx={holeX} cy={AXIS} r={12.6}>
          <LinearGradient start={vec(holeX, AXIS - 12)} end={vec(holeX, AXIS + 12)} colors={["#5d4310", "#d9ae52"]} />
        </Circle>
        <Circle cx={holeX} cy={AXIS} r={11.2}>
          <RadialGradient c={vec(holeX - 2, AXIS - 3)} r={14} colors={["#3a2f1c", "#0c0a06"]} />
        </Circle>
        <Group origin={vec(holeX, AXIS)} transform={plugTurn}>
          <Group transform={[{ translateX: holeX }, { translateY: AXIS - 1 }]}>
            <Path path={g.hole} color="#000" />
          </Group>
        </Group>

        {/* shine across the body */}
        <Group clip={bodyClip}>
          <Group transform={bandMove} opacity={bandOpacity}>
            <Path path={g.band}>
              <LinearGradient start={vec(-16, 0)} end={vec(18, 0)} colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.85)", "rgba(255,255,255,0)"]} />
            </Path>
          </Group>
        </Group>

        {/* the key: shadow, then brass */}
        <Group transform={keyShadow} opacity={0.5}>
          <Group origin={vec(0, 0)} transform={keyTurn}>
            <Path path={g.key} color="#000" />
          </Group>
        </Group>
        <Group transform={[{ translateY: AXIS }]}>
          <Group transform={keyMove}>
            <Group origin={vec(0, 0)} transform={keyTurn}>
              <Path path={g.key} style="stroke" strokeWidth={1.4} strokeJoin="round" color="#4a300a" />
              <Path path={g.key} fillType="evenOdd">
                <LinearGradient start={vec(0, -15)} end={vec(0, 15)} colors={["#fff0b8", "#e0b146", "#a8741c", "#dba93f", "#8a5b12"]} positions={[0, 0.28, 0.55, 0.78, 1]} />
              </Path>
              <Path path={g.hi} style="stroke" strokeWidth={1.2} strokeCap="round" color="rgba(255,250,215,0.85)" />
              <Path path={g.collar}>
                <LinearGradient start={vec(0, -7)} end={vec(0, 7)} colors={["#ffe9a0", "#b9842a", "#7d520f"]} />
              </Path>
              {/* bow: engraved ring + eye */}
              <Circle cx={13} cy={0} r={11.2} style="stroke" strokeWidth={0.9} color="rgba(94,60,8,0.65)" />
              <Circle cx={13} cy={0.7} r={11.2} style="stroke" strokeWidth={0.7} color="rgba(255,244,200,0.45)" />
              <Circle cx={13} cy={0} r={4.6} color="#120d06" />
              <Circle cx={13} cy={0} r={4.6} style="stroke" strokeWidth={1} color="#f4d47c" />
              <Circle cx={8.5} cy={-7} r={1.6} color="rgba(255,255,255,0.75)" />
            </Group>
          </Group>
        </Group>

        {/* sparkle by the shackle */}
        <Group transform={[{ translateX: lockL + 46 }, { translateY: LOCK_TOP - 26 }]}>
          <Group transform={sparkT} opacity={sparkOpacity}>
            <Path path={g.spark} color="#fff7d0" />
          </Group>
        </Group>
      </Canvas>

      <Animated.Text pointerEvents="none" style={[styles.label, { left: KEY_X + KEY_L + 6, right: LOCK_W + 28, top: AXIS - 11 }, labelStyle]} numberOfLines={1}>
        {label}
      </Animated.Text>
      {done ? (
        <Text pointerEvents="none" style={[styles.label, styles.doneLabel, { left: 20, right: LOCK_W + 28, top: AXIS - 11 }]} numberOfLines={1}>
          {doneLabel}
        </Text>
      ) : null}

      <Animated.View
        style={[styles.hit, { left: KEY_X - 4, top: AXIS - 26, width: KEY_L + 8 }, hitStyle]}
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
  hit: { position: "absolute", height: 52 },
  label: { position: "absolute", textAlign: "center", color: "#a8946a", fontSize: 15, fontWeight: "600", letterSpacing: 0.3, lineHeight: 22 },
  doneLabel: { color: "#f6dc92" },
});
