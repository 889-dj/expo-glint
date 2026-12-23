import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, LinearGradient, Path, RadialGradient, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import Animated, { runOnJS, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * HoldButtonFuse — press and hold to confirm. The button's border is a fuse:
 * a flame head with sparks crawls around the perimeter while you hold, leaving
 * charred cord behind it. Let go and it is snuffed out in a wisp of smoke and
 * the cord un-burns; make it all the way round and the button pops.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type HoldButtonFuseProps = {
  label?: string;
  doneLabel?: string;
  /** How long to hold, in ms. */
  holdMs?: number;
  onConfirm?: () => void;
  width?: number;
  height?: number;
  /** Colour of the unburnt cord. */
  cordColor?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  /** Set to false to turn haptic feedback off. */
  haptics?: boolean;
};

const PAD = 26;
const NS = 28; // spark pool
const NM = 10; // smoke pool
const KAPPA = 0.5523;

export function HoldButtonFuse({
  label = "Hold to confirm",
  doneLabel = "Boom. Confirmed",
  holdMs = 1800,
  onConfirm,
  width = 250,
  height = 66,
  cordColor = "#cfa96a",
  style,
  textStyle,
  haptics = true,
}: HoldButtonFuseProps) {
  const W = width;
  const H = height;
  const inset = 5;
  const rr = Math.max(4, Math.min(H / 2 - inset, 30));
  const x0 = inset;
  const y0 = inset;
  const x1 = W - inset;
  const y1 = H - inset;
  const qa = (Math.PI / 2) * rr;
  const L1 = W / 2 - inset - rr;
  const L3 = H - 2 * inset - 2 * rr;
  const Lb = W - 2 * inset - 2 * rr;
  const cA = L1;
  const cB = cA + qa;
  const cC = cB + L3;
  const cD = cC + qa;
  const cE = cD + Lb;
  const cF = cE + qa;
  const cG = cF + L3;
  const cH = cG + qa;
  const P = cH + L1;

  const buzz = useHaptics(haptics);
  const [done, setDone] = useState(false);
  const prog = useSharedValue(0);
  const hold = useSharedValue(0);
  const doneSV = useSharedValue(0);
  const prevHold = useSharedValue(0);
  const burn = useSharedValue(0);
  const press = useSharedValue(0);
  const time = useSharedValue(0);
  const flash = useSharedValue(0);
  const ring = useSharedValue(1);
  const snuff = useSharedValue(0);
  const sparkAcc = useSharedValue(0);
  const smokeAcc = useSharedValue(0);
  const holdSV = useSharedValue(holdMs);
  const sparks = useSharedValue<number[]>(new Array(NS * 6).fill(0));
  const smoke = useSharedValue<number[]>(new Array(NM * 6).fill(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cbs = useRef({ onConfirm });
  cbs.current = { onConfirm };

  useEffect(() => {
    holdSV.value = Math.max(200, holdMs);
  }, [holdMs, holdSV]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const finish = useCallback(() => {
    setDone(true);
    cbs.current.onConfirm?.();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setDone(false);
      doneSV.value = 0;
    }, 1900);
  }, [doneSV]);

  /** Position and tangent at distance d along the cord (clockwise from the top centre). */
  const posAt = (d: number) => {
    "worklet";
    let s = d % P;
    if (s < 0) s += P;
    if (d >= P) s = P - 0.001;
    let cx = 0;
    let cy = 0;
    let a = 0;
    let f = 0;
    if (s < cA) return [W / 2 + s, y0, 1, 0];
    if (s < cB) {
      f = (s - cA) / qa;
      cx = x1 - rr;
      cy = y0 + rr;
      a = -Math.PI / 2 + f * (Math.PI / 2);
    } else if (s < cC) return [x1, y0 + rr + (s - cB), 0, 1];
    else if (s < cD) {
      f = (s - cC) / qa;
      cx = x1 - rr;
      cy = y1 - rr;
      a = f * (Math.PI / 2);
    } else if (s < cE) return [x1 - rr - (s - cD), y1, -1, 0];
    else if (s < cF) {
      f = (s - cE) / qa;
      cx = x0 + rr;
      cy = y1 - rr;
      a = Math.PI / 2 + f * (Math.PI / 2);
    } else if (s < cG) return [x0, y1 - rr - (s - cF), 0, -1];
    else if (s < cH) {
      f = (s - cG) / qa;
      cx = x0 + rr;
      cy = y0 + rr;
      a = Math.PI + f * (Math.PI / 2);
    } else return [x0 + rr + (s - cH), y0, 1, 0];
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, -Math.sin(a), Math.cos(a)];
  };

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (dt <= 0) return;
    time.value += dt;
    const live = hold.value === 1 && doneSV.value === 0;
    burn.value = live ? Math.min(1, burn.value + dt * 8) : Math.max(0, burn.value - dt * 5);
    const pt = hold.value === 1 || doneSV.value === 1 ? 1 : 0;
    press.value += (pt - press.value) * (1 - Math.exp(-dt * 18));
    let p = prog.value;
    let fin = false;
    if (doneSV.value === 0) {
      if (hold.value === 1) {
        p = Math.min(1, p + (dt * 1000) / holdSV.value);
        if (p >= 1) fin = true;
      } else if (p > 0) {
        p = Math.max(0, p - dt * 1.5);
      }
    }
    if (prevHold.value === 1 && hold.value === 0 && doneSV.value === 0 && p > 0.01) snuff.value = 0.8;
    // haptics: halfway round, and the flame being snuffed out
    if (hold.value === 1 && prog.value < 0.5 && p >= 0.5) runOnJS(buzz)("tick");
    if (prevHold.value === 1 && hold.value === 0 && doneSV.value === 0 && p > 0.15) runOnJS(buzz)("light");
    prevHold.value = hold.value;
    prog.value = p;
    if (flash.value > 0) flash.value = Math.max(0, flash.value - dt * 2.6);
    if (ring.value < 1) ring.value = Math.min(1, ring.value + dt * 1.5);

    const hd = posAt(p * P);
    let sAcc = sparkAcc.value;
    let mAcc = smokeAcc.value;
    if (live) sAcc += dt * 55;
    if (snuff.value > 0) {
      snuff.value = Math.max(0, snuff.value - dt);
      mAcc += dt * 16;
    }
    let burst = false;
    if (fin) {
      burst = true;
      runOnJS(buzz)("heavy");
      doneSV.value = 1;
      flash.value = 1;
      ring.value = 0;
    }
    sparks.modify((a) => {
      "worklet";
      const spawn = (x: number, y: number, ang: number, sp: number, life: number) => {
        let k = -1;
        for (let i = 0; i < NS; i++) {
          if (a[i * 6 + 4] <= 0) {
            k = i;
            break;
          }
        }
        if (k < 0) k = Math.floor(Math.random() * NS);
        a[k * 6] = x;
        a[k * 6 + 1] = y;
        a[k * 6 + 2] = Math.cos(ang) * sp;
        a[k * 6 + 3] = Math.sin(ang) * sp - 40;
        a[k * 6 + 4] = life;
        a[k * 6 + 5] = life;
      };
      for (let i = 0; i < NS; i++) {
        const o = i * 6;
        if (a[o + 4] > 0) {
          a[o + 4] -= dt;
          a[o + 3] += 260 * dt;
          a[o] += a[o + 2] * dt;
          a[o + 1] += a[o + 3] * dt;
          a[o + 2] *= 1 - dt * 1.2;
        }
      }
      while (sAcc >= 1) {
        sAcc -= 1;
        spawn(hd[0], hd[1], Math.random() * Math.PI * 2, 30 + Math.random() * 120, 0.3 + Math.random() * 0.5);
      }
      if (burst) {
        for (let k = 0; k < 24; k++) {
          const q = posAt(Math.random() * P);
          spawn(q[0], q[1], Math.atan2(q[1] - H / 2, q[0] - W / 2) + (Math.random() - 0.5) * 0.9, 90 + Math.random() * 190, 0.5 + Math.random() * 0.5);
        }
      }
      return a;
    });
    smoke.modify((m) => {
      "worklet";
      for (let i = 0; i < NM; i++) {
        const o = i * 6;
        if (m[o + 3] < m[o + 4]) {
          m[o + 3] += dt;
          m[o] += m[o + 2] * dt;
          m[o + 1] -= (26 + 14 * (i % 3)) * dt;
        }
      }
      while (mAcc >= 1) {
        mAcc -= 1;
        let k = 0;
        let best = -1;
        for (let i = 0; i < NM; i++) {
          const age = m[i * 6 + 3] / (m[i * 6 + 4] || 1);
          if (m[i * 6 + 4] === 0 || age >= 1) {
            k = i;
            best = 2;
            break;
          }
          if (age > best) {
            best = age;
            k = i;
          }
        }
        m[k * 6] = hd[0] + (Math.random() - 0.5) * 3;
        m[k * 6 + 1] = hd[1] - 2;
        m[k * 6 + 2] = (Math.random() - 0.5) * 14;
        m[k * 6 + 3] = 0;
        m[k * 6 + 4] = 0.9 + Math.random() * 0.5;
      }
      return m;
    });
    sparkAcc.value = sAcc % 1;
    smokeAcc.value = mAcc % 1;
    if (fin) runOnJS(finish)();
  });

  // ---- touch ----------------------------------------------------------------
  const down = useCallback(() => {
    if (doneSV.value === 1) return;
    hold.value = 1;
  }, [doneSV, hold]);
  const up = useCallback(() => {
    hold.value = 0;
  }, [hold]);

  // ---- geometry ---------------------------------------------------------------
  const paths = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    b.moveTo(W / 2, y0);
    b.lineTo(x1 - rr, y0);
    b.cubicTo(x1 - rr + rr * KAPPA, y0, x1, y0 + rr - rr * KAPPA, x1, y0 + rr);
    b.lineTo(x1, y1 - rr);
    b.cubicTo(x1, y1 - rr + rr * KAPPA, x1 - rr + rr * KAPPA, y1, x1 - rr, y1);
    b.lineTo(x0 + rr, y1);
    b.cubicTo(x0 + rr - rr * KAPPA, y1, x0, y1 - rr + rr * KAPPA, x0, y1 - rr);
    b.lineTo(x0, y0 + rr);
    b.cubicTo(x0, y0 + rr - rr * KAPPA, x0 + rr - rr * KAPPA, y0, x0 + rr, y0);
    b.lineTo(W / 2, y0);
    const fuse = b.build();
    const flame = Skia.PathBuilder.Make();
    flame.moveTo(0, -17);
    flame.cubicTo(5, -9, 7, -3, 0, 4);
    flame.cubicTo(-7, -3, -5, -9, 0, -17);
    const core = Skia.PathBuilder.Make();
    core.moveTo(0, -9);
    core.cubicTo(3, -4, 4, -1, 0, 3);
    core.cubicTo(-4, -1, -3, -4, 0, -9);
    return { fuse, flame: flame.build(), core: core.build() };
  }, [W, H, rr, x0, y0, x1, y1]);

  const head = useDerivedValue(() => posAt(prog.value * P));
  const headTf = useDerivedValue(() => {
    const h = head.value;
    const fl = Math.sin(time.value * 31) * 0.5 + Math.sin(time.value * 17.3) * 0.5;
    return [{ translateX: h[0] }, { translateY: h[1] - 3 }, { rotate: fl * 0.16 }, { scaleX: 0.55 + 0.45 * burn.value }, { scaleY: (0.55 + 0.45 * burn.value) * (1 + 0.14 * fl) }];
  });
  const emberTf = useDerivedValue(() => [{ translateX: head.value[0] }, { translateY: head.value[1] }, { scale: 0.9 + 0.1 * Math.sin(time.value * 9) }]);
  const glowOp = useDerivedValue(() => (prog.value > 0.002 ? 0.28 + 0.72 * burn.value : 0) * (doneSV.value === 1 ? 0 : 1));
  const flameOp = useDerivedValue(() => burn.value);
  const trimBurnStart = useDerivedValue(() => 0);
  const trimBurnEnd = useDerivedValue(() => prog.value);
  const trimLeftStart = useDerivedValue(() => prog.value);
  const trimHotA = useDerivedValue(() => Math.max(0, prog.value - 0.03));
  const trimHotB = useDerivedValue(() => Math.max(0, prog.value - 0.085));
  const trimHotBEnd = useDerivedValue(() => Math.max(0, prog.value - 0.025));
  const hotOp = useDerivedValue(() => (prog.value > 0.01 ? (0.55 + 0.45 * Math.sin(time.value * 23)) * (0.35 + 0.65 * burn.value) : 0) * (doneSV.value === 1 ? 0 : 1));
  const hotOp2 = useDerivedValue(() => 0.55 * (0.4 + 0.6 * burn.value) * (prog.value > 0.04 ? 1 : 0) * (doneSV.value === 1 ? 0 : 1));
  const flashOp = useDerivedValue(() => flash.value);
  const ringTf = useDerivedValue(() => [{ translateX: W / 2 }, { translateY: H / 2 }, { scale: 1 + ring.value * 0.22 }]);
  const ringOp = useDerivedValue(() => (1 - ring.value) * (ring.value < 1 ? 1 : 0));
  const bodyStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.018 * press.value + 0.03 * flash.value }] }));
  const labelStyle = useAnimatedStyle(() => ({ opacity: 0.78 + 0.22 * (1 - burn.value * 0.4) }));

  const flat = StyleSheet.flatten([{ width: W + PAD * 2, height: H + PAD * 2, margin: -PAD }, style]) as ViewStyle;

  return (
    <View style={flat} pointerEvents="box-none">
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Group transform={[{ translateX: PAD }, { translateY: PAD }]}>
          {/* warm light the burning head throws on the button */}
          <Group transform={emberTf} opacity={glowOp}>
            <Circle c={vec(0, 0)} r={38}>
              <RadialGradient c={vec(0, 0)} r={38} colors={["rgba(255,150,50,0.55)", "rgba(255,90,20,0.14)", "rgba(255,90,20,0)"]} />
            </Circle>
          </Group>
          <RoundedRect x={0} y={0} width={W} height={H} r={Math.min(H / 2, rr + inset)}>
            <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={["#2a2320", "#171211", "#100c0b"]} />
          </RoundedRect>
          <RoundedRect x={1} y={1} width={W - 2} height={H - 2} r={Math.min(H / 2, rr + inset)} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.07)" />

          {/* groove, then the cord that has not burnt yet */}
          <Path path={paths.fuse} style="stroke" strokeWidth={8} color="rgba(0,0,0,0.55)" />
          <Path path={paths.fuse} style="stroke" strokeWidth={4.6} strokeCap="round" color={cordColor} start={trimLeftStart} end={1}>
            <LinearGradient start={vec(0, 0)} end={vec(W, H)} colors={["#f0d9a4", cordColor, "#8a6b3a"]} />
          </Path>
          <Path path={paths.fuse} style="stroke" strokeWidth={1.1} strokeCap="round" color="rgba(255,255,255,0.35)" start={trimLeftStart} end={1} />
          {/* charred cord behind the flame */}
          <Path path={paths.fuse} style="stroke" strokeWidth={4.6} strokeCap="round" color="#2b2420" start={trimBurnStart} end={trimBurnEnd} />
          <Path path={paths.fuse} style="stroke" strokeWidth={1.2} strokeCap="round" color="rgba(255,255,255,0.1)" start={trimBurnStart} end={trimBurnEnd} />
          {/* glowing coals just behind the head */}
          <Path path={paths.fuse} style="stroke" strokeWidth={4.6} strokeCap="round" color="#a3260b" start={trimHotB} end={trimHotBEnd} opacity={hotOp2} />
          <Path path={paths.fuse} style="stroke" strokeWidth={4.8} strokeCap="round" color="#ff9230" start={trimHotA} end={trimBurnEnd} opacity={hotOp} />

          {/* ember with a flame on top */}
          <Group transform={emberTf} opacity={glowOp}>
            <Circle c={vec(0, 0)} r={9}>
              <RadialGradient c={vec(0, 0)} r={9} colors={["#fff3c4", "#ffb23d", "rgba(255,90,20,0)"]} />
            </Circle>
          </Group>
          <Group transform={headTf} opacity={flameOp}>
            <Path path={paths.flame} color="#ff7a1c">
              <LinearGradient start={vec(0, -17)} end={vec(0, 4)} colors={["rgba(255,210,90,0.9)", "#ff7a1c", "#d9360b"]} />
            </Path>
            <Path path={paths.core} color="#fff1b8" />
          </Group>

          {/* sparks and smoke */}
          {Array.from({ length: NS }, (_, i) => (
            <Spark key={`s${i}`} i={i} buf={sparks} />
          ))}
          {Array.from({ length: NM }, (_, i) => (
            <Smoke key={`m${i}`} i={i} buf={smoke} />
          ))}

          {/* the pop */}
          <RoundedRect x={0} y={0} width={W} height={H} r={Math.min(H / 2, rr + inset)} color="#fff6d6" opacity={flashOp} />
          <Group transform={ringTf} opacity={ringOp}>
            <RoundedRect x={-W / 2} y={-H / 2} width={W} height={H} r={Math.min(H / 2, rr + inset)} style="stroke" strokeWidth={2.5} color="#ffb23d" />
          </Group>
        </Group>
      </Canvas>

      <Animated.View
        style={[{ position: "absolute", left: PAD, top: PAD, width: W, height: H, alignItems: "center", justifyContent: "center" }, bodyStyle]}
        onTouchStart={(_: GestureResponderEvent) => down()}
        onTouchEnd={up}
        onTouchCancel={up}
        accessibilityRole="button"
      >
        <Animated.Text numberOfLines={1} style={[styles.text, { color: done ? "#ffe2a3" : "#f5efe6" }, textStyle, labelStyle]} pointerEvents="none">
          {done ? doneLabel : label}
        </Animated.Text>
      </Animated.View>
    </View>
  );
}

function Spark({ i, buf }: { i: number; buf: { value: number[] } }) {
  const c = useDerivedValue(() => vec(buf.value[i * 6], buf.value[i * 6 + 1]));
  const op = useDerivedValue(() => {
    const l = buf.value[i * 6 + 4];
    return l > 0 ? Math.min(1, (l / (buf.value[i * 6 + 5] || 1)) * 1.6) : 0;
  });
  return <Circle c={c} r={1.7} color="#ffcf6b" opacity={op} />;
}

function Smoke({ i, buf }: { i: number; buf: { value: number[] } }) {
  const tf = useDerivedValue(() => {
    const age = buf.value[i * 6 + 3] / (buf.value[i * 6 + 4] || 1);
    return [{ translateX: buf.value[i * 6] }, { translateY: buf.value[i * 6 + 1] }, { scale: 0.4 + Math.min(1, age) * 1.6 }];
  });
  const op = useDerivedValue(() => {
    const age = buf.value[i * 6 + 3] / (buf.value[i * 6 + 4] || 1);
    return buf.value[i * 6 + 4] > 0 && age < 1 ? 0.4 * (1 - age) * Math.min(1, age * 8) : 0;
  });
  return (
    <Group transform={tf} opacity={op}>
      <Circle c={vec(0, 0)} r={7}>
        <RadialGradient c={vec(0, 0)} r={7} colors={["rgba(190,190,196,0.9)", "rgba(150,150,158,0)"]} />
      </Circle>
    </Group>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 16, fontWeight: "700", letterSpacing: 0.3 },
});
