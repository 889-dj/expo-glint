import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, LinearGradient, Path, RadialGradient, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import Animated, { runOnJS, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * HoldButtonGauge — press and hold to confirm. A brass-and-chrome pressure
 * gauge: hold and the needle climbs the dial, trembling as it nears the red
 * zone while the whole thing rattles and vents steam. At the top the glass
 * blows out and the needle snaps; let go early and it drops back with weight.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type HoldButtonGaugeProps = {
  label?: string;
  doneLabel?: string;
  /** How long to hold, in ms. */
  holdMs?: number;
  onConfirm?: () => void;
  /** Diameter of the dial in px. */
  size?: number;
  /** Needle colour. */
  needleColor?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  /** Set to false to turn haptic feedback off. */
  haptics?: boolean;
};

const PAD = 34;
const NG = 18; // glass fragments
const NV = 12; // steam puffs
const A0 = (135 * Math.PI) / 180;
const SWEEP = (270 * Math.PI) / 180;

export function HoldButtonGauge({
  label = "Hold to build pressure",
  doneLabel = "Burst!",
  holdMs = 2200,
  onConfirm,
  size = 220,
  needleColor = "#dc2626",
  style,
  textStyle,
  haptics = true,
}: HoldButtonGaugeProps) {
  const R = size / 2;
  const T = PAD + R; // dial centre in canvas coords
  const buzz = useHaptics(haptics);
  const [done, setDone] = useState(false);
  const thud = useSharedValue(0); // 1 while a released needle still has a knock to give
  const prog = useSharedValue(0);
  const needle = useSharedValue(0);
  const vel = useSharedValue(0);
  const jit = useSharedValue(0);
  const hold = useSharedValue(0);
  const doneSV = useSharedValue(0);
  const press = useSharedValue(0);
  const flash = useSharedValue(0);
  const ring = useSharedValue(1);
  const crack = useSharedValue(0);
  const time = useSharedValue(0);
  const sx = useSharedValue(0);
  const sy = useSharedValue(0);
  const sr = useSharedValue(0);
  const steamAcc = useSharedValue(0);
  const holdSV = useSharedValue(holdMs);
  const glass = useSharedValue<number[]>(new Array(NG * 6).fill(0));
  const steam = useSharedValue<number[]>(new Array(NV * 6).fill(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cbs = useRef({ onConfirm });
  cbs.current = { onConfirm };

  useEffect(() => {
    holdSV.value = Math.max(300, holdMs);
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
    }, 2300);
  }, [doneSV]);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (dt <= 0) return;
    time.value += dt;
    const live = hold.value === 1 && doneSV.value === 0;
    press.value += ((hold.value === 1 ? 1 : 0) - press.value) * (1 - Math.exp(-dt * 16));

    let p = prog.value;
    let fin = false;
    if (doneSV.value === 0) {
      if (live) {
        p = Math.min(1, p + (dt * 1000) / holdSV.value);
        if (p >= 1) fin = true;
      } else if (p > 0) {
        p = Math.max(0, p - dt * 2.2);
      }
    }
    prog.value = p;

    // needle: a heavy spring chasing the pressure (stiff and damped while climbing,
    // loose and underdamped when it falls, so it swings back and bounces on the pin)
    if (doneSV.value === 0) {
      const climbing = live;
      if (climbing) thud.value = 1;
      const before = needle.value;
      const k = climbing ? 150 : 34;
      const c = climbing ? 24 : 4.2;
      let n = needle.value;
      let v = vel.value;
      const steps = 3;
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        v += (k * (p - n) - c * v) * h;
        n += v * h;
        if (n < 0) {
          // the dropped needle hits the pin
          if (thud.value === 1 && !climbing && v < -0.8) {
            thud.value = 0;
            runOnJS(buzz)("light");
          }
          n = 0;
          v = -v * 0.38;
        }
      }
      needle.value = n;
      vel.value = v;
      // into the red zone
      if (climbing && before < 0.75 && n >= 0.75) runOnJS(buzz)("tick");
    }
    const hi = Math.max(0, (needle.value - 0.72) / 0.28);
    jit.value = doneSV.value === 1 ? (Math.random() - 0.5) * 0.004 : (Math.random() - 0.5) * 0.034 * hi * (live ? 1 : 0.3);

    // shake: the whole gauge rattles harder the closer it gets
    const amp = doneSV.value === 1 ? 0 : live ? 0.2 + 2.6 * Math.max(0, (p - 0.45) / 0.55) ** 1.5 : 0;
    sx.value = (Math.random() - 0.5) * 2 * amp;
    sy.value = (Math.random() - 0.5) * 2 * amp;
    sr.value = (Math.random() - 0.5) * 2 * amp * 0.0035;

    if (flash.value > 0) flash.value = Math.max(0, flash.value - dt * 3.2);
    if (ring.value < 1) ring.value = Math.min(1, ring.value + dt * 1.8);
    crack.value += ((doneSV.value === 1 ? 1 : 0) - crack.value) * (1 - Math.exp(-dt * (doneSV.value === 1 ? 40 : 6)));

    let acc = steamAcc.value;
    if (doneSV.value === 0 && p > 0.3) acc += dt * (4 + 22 * Math.max(0, (p - 0.3) / 0.7));
    let burst = false;
    if (fin) {
      burst = true;
      thud.value = 0; // the automatic reset stays quiet
      runOnJS(buzz)("heavy");
      doneSV.value = 1;
      flash.value = 1;
      ring.value = 0;
      needle.value = 1.06;
      vel.value = 0;
    }
    steam.modify((m) => {
      "worklet";
      const put = (x: number, y: number, vx: number, vy: number, dur: number) => {
        let k = 0;
        let best = -1;
        for (let i = 0; i < NV; i++) {
          const age = m[i * 6 + 4] > 0 ? m[i * 6 + 3] / m[i * 6 + 4] : 2;
          if (age > best) {
            best = age;
            k = i;
          }
        }
        m[k * 6] = x;
        m[k * 6 + 1] = y;
        m[k * 6 + 2] = vx;
        m[k * 6 + 5] = vy;
        m[k * 6 + 3] = 0;
        m[k * 6 + 4] = dur;
      };
      for (let i = 0; i < NV; i++) {
        const o = i * 6;
        if (m[o + 3] < m[o + 4]) {
          m[o + 3] += dt;
          m[o] += m[o + 2] * dt;
          m[o + 1] += m[o + 5] * dt;
          m[o + 2] *= 1 - dt * 0.8;
        }
      }
      while (acc >= 1) {
        acc -= 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        put(T + side * R * 0.56, PAD - R * 0.02, side * (14 + Math.random() * 26), -(40 + Math.random() * 40), 0.9 + Math.random() * 0.6);
      }
      if (burst) {
        for (let k = 0; k < 6; k++) put(T + (Math.random() - 0.5) * R, T - R * 0.3 + Math.random() * R * 0.4, (Math.random() - 0.5) * 120, -(30 + Math.random() * 70), 0.9 + Math.random() * 0.6);
      }
      return m;
    });
    glass.modify((a) => {
      "worklet";
      for (let i = 0; i < NG; i++) {
        const o = i * 6;
        if (a[o + 4] > 0) {
          a[o + 4] -= dt;
          a[o + 3] += 620 * dt;
          a[o] += a[o + 2] * dt;
          a[o + 1] += a[o + 3] * dt;
        }
      }
      if (burst) {
        for (let k = 0; k < NG; k++) {
          const ang = Math.random() * Math.PI * 2;
          const sp = 90 + Math.random() * 260;
          const rad = Math.random() * R * 0.7;
          a[k * 6] = T + Math.cos(ang) * rad;
          a[k * 6 + 1] = T + Math.sin(ang) * rad;
          a[k * 6 + 2] = Math.cos(ang) * sp;
          a[k * 6 + 3] = Math.sin(ang) * sp - 160;
          a[k * 6 + 4] = 0.7 + Math.random() * 0.5;
          a[k * 6 + 5] = 1.2;
        }
      }
      return a;
    });
    steamAcc.value = acc % 1;
    if (fin) runOnJS(finish)();
  });

  const down = useCallback(() => {
    if (doneSV.value === 1) return;
    hold.value = 1;
  }, [doneSV, hold]);
  const up = useCallback(() => {
    hold.value = 0;
  }, [hold]);

  // ---- static artwork ---------------------------------------------------------
  const art = useMemo(() => {
    const rOut = R * 0.8;
    const ang = (f: number) => A0 + SWEEP * f;
    const minor = Skia.PathBuilder.Make();
    const major = Skia.PathBuilder.Make();
    const redMinor = Skia.PathBuilder.Make();
    const redMajor = Skia.PathBuilder.Make();
    for (let i = 0; i <= 50; i++) {
      const f = i / 50;
      const isMajor = i % 10 === 0;
      const a = ang(f);
      const r1 = rOut;
      const r2 = rOut - R * (isMajor ? 0.13 : i % 5 === 0 ? 0.085 : 0.055);
      const b = f >= 0.75 ? (isMajor ? redMajor : redMinor) : isMajor ? major : minor;
      b.moveTo(T + Math.cos(a) * r1, T + Math.sin(a) * r1);
      b.lineTo(T + Math.cos(a) * r2, T + Math.sin(a) * r2);
    }
    const bandR = R * 0.835;
    const arc = (f0: number, f1: number) => {
      const b = Skia.PathBuilder.Make();
      b.addArc({ x: T - bandR, y: T - bandR, width: bandR * 2, height: bandR * 2 }, (ang(f0) * 180) / Math.PI, ((ang(f1) - ang(f0)) * 180) / Math.PI);
      return b.build();
    };
    // needle drawn pointing along +x from the pivot
    const nd = Skia.PathBuilder.Make();
    nd.moveTo(R * 0.7, 0);
    nd.lineTo(R * 0.04, -R * 0.04);
    nd.lineTo(-R * 0.2, -R * 0.028);
    nd.lineTo(-R * 0.2, R * 0.028);
    nd.lineTo(R * 0.04, R * 0.04);
    nd.close();
    // cracks radiating from an impact near the upper right
    const cx = T + R * 0.22;
    const cy = T - R * 0.3;
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const ck = Skia.PathBuilder.Make();
    const pts: [number, number][][] = [];
    for (let i = 0; i < 9; i++) {
      let a = (i / 9) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
      let x = cx;
      let y = cy;
      const line: [number, number][] = [[x, y]];
      ck.moveTo(x, y);
      const len = R * (0.4 + rnd() * 0.55);
      for (let s = 0; s < 6; s++) {
        a += (rnd() - 0.5) * 0.6;
        x += Math.cos(a) * (len / 6);
        y += Math.sin(a) * (len / 6);
        ck.lineTo(x, y);
        line.push([x, y]);
      }
      pts.push(line);
    }
    for (let r = 2; r <= 4; r += 2) {
      for (let i = 0; i < 9; i++) {
        if (rnd() < 0.3) continue;
        const a = pts[i][r];
        const b = pts[(i + 1) % 9][r];
        ck.moveTo(a[0], a[1]);
        ck.lineTo((a[0] + b[0]) / 2 + (rnd() - 0.5) * 5, (a[1] + b[1]) / 2 + (rnd() - 0.5) * 5);
        ck.lineTo(b[0], b[1]);
      }
    }
    const faceClip = Skia.PathBuilder.Make();
    faceClip.addCircle(T, T, R * 0.87);
    const hl = Skia.PathBuilder.Make();
    hl.addArc({ x: T - R * 0.78, y: T - R * 0.78, width: R * 1.56, height: R * 1.56 }, 200, 70);
    const nums = [0, 2, 4, 6, 8, 10].map((n, i) => {
      const a = ang(i / 5);
      return { n, x: T + Math.cos(a) * R * 0.55, y: T + Math.sin(a) * R * 0.55 };
    });
    return {
      minor: minor.build(),
      major: major.build(),
      redMinor: redMinor.build(),
      redMajor: redMajor.build(),
      green: arc(0, 0.4),
      amber: arc(0.4, 0.75),
      red: arc(0.75, 1),
      needle: nd.build(),
      cracks: ck.build(),
      highlight: hl.build(),
      faceClip: faceClip.build(),
      nums,
      rOut,
    };
  }, [R, T]);

  const ang = useDerivedValue(() => A0 + SWEEP * (needle.value + jit.value));
  const needleTf = useDerivedValue(() => [{ translateX: T }, { translateY: T }, { rotate: ang.value }]);
  const needleShadowTf = useDerivedValue(() => [{ translateX: T + 2.5 }, { translateY: T + 4 }, { rotate: ang.value }]);
  const hot = useDerivedValue(() => Math.max(0, (needle.value - 0.7) / 0.3) * (doneSV.value === 1 ? 0 : 1) * (0.7 + 0.3 * Math.sin(time.value * 14)));
  const flashOp = useDerivedValue(() => flash.value);
  const crackOp = useDerivedValue(() => crack.value);
  const ringR = useDerivedValue(() => R * (0.5 + ring.value * 0.9));
  const ringOp = useDerivedValue(() => (ring.value < 1 ? (1 - ring.value) * 0.7 : 0));

  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: sx.value }, { translateY: sy.value }, { rotate: `${sr.value}rad` }, { scale: 1 - 0.015 * press.value }],
  }));
  const labelStyle = useAnimatedStyle(() => ({ opacity: 1 - 0.35 * press.value * (1 - doneSV.value) }));

  const flat = StyleSheet.flatten([{ width: size + PAD * 2, height: size + PAD * 2, margin: -PAD }, style]) as ViewStyle;
  const total = size + PAD * 2;
  const fs = Math.max(8, size * 0.05);

  return (
    <View style={flat} pointerEvents="box-none">
      <Animated.View style={[{ position: "absolute", left: 0, top: 0, width: total, height: total }, shakeStyle]} pointerEvents="box-none">
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          {/* steam nozzles */}
          {[-1, 1].map((sd) => (
            <Group key={sd}>
              <RoundedRect x={T + sd * R * 0.56 - 7} y={PAD - R * 0.05} width={14} height={R * 0.12} r={3} color="#8a6a2c">
                <LinearGradient start={vec(T + sd * R * 0.56 - 7, 0)} end={vec(T + sd * R * 0.56 + 7, 0)} colors={["#d9b25a", "#8a6a2c", "#4d3a14"]} />
              </RoundedRect>
            </Group>
          ))}
          {/* drop shadow */}
          <Circle c={vec(T + 3, T + 8)} r={R * 1.02} color="rgba(0,0,0,0.38)" />
          {/* chrome bezel */}
          <Circle c={vec(T, T)} r={R}>
            <LinearGradient start={vec(T - R, T - R)} end={vec(T + R, T + R)} colors={["#fafafa", "#9ca3af", "#e5e7eb", "#52525b", "#d4d4d8"]} positions={[0, 0.3, 0.5, 0.78, 1]} />
          </Circle>
          <Circle c={vec(T, T)} r={R * 0.935}>
            <LinearGradient start={vec(T + R, T + R)} end={vec(T - R, T - R)} colors={["#fafafa", "#8b8f98", "#3f3f46", "#c9ccd2"]} positions={[0, 0.35, 0.7, 1]} />
          </Circle>
          {Array.from({ length: 6 }, (_, i) => {
            const a = (i / 6) * Math.PI * 2 + 0.3;
            return <Circle key={i} c={vec(T + Math.cos(a) * R * 0.965, T + Math.sin(a) * R * 0.965)} r={R * 0.018} color="rgba(40,40,46,0.8)" />;
          })}

          {/* face */}
          <Circle c={vec(T, T)} r={R * 0.88}>
            <RadialGradient c={vec(T - R * 0.15, T - R * 0.2)} r={R * 1.05} colors={["#fffdf6", "#f3ecd8", "#d8cfb6"]} positions={[0, 0.7, 1]} />
          </Circle>
          <Circle c={vec(T, T)} r={R * 0.88} style="stroke" strokeWidth={R * 0.03} color="rgba(60,50,30,0.25)" />
          <Circle c={vec(T, T)} r={R * 0.84} color="#ef4444" opacity={hot}>
            <RadialGradient c={vec(T, T)} r={R * 0.84} colors={["rgba(239,68,68,0)", "rgba(239,68,68,0.0)", "rgba(239,68,68,0.5)"]} positions={[0, 0.55, 1]} />
          </Circle>
          {/* colour bands and ticks */}
          <Path path={art.green} style="stroke" strokeWidth={R * 0.045} color="#4ca36a" opacity={0.85} />
          <Path path={art.amber} style="stroke" strokeWidth={R * 0.045} color="#e9b23a" opacity={0.9} />
          <Path path={art.red} style="stroke" strokeWidth={R * 0.06} color="#d62828" />
          <Path path={art.minor} style="stroke" strokeWidth={1} color="#3a3328" />
          <Path path={art.major} style="stroke" strokeWidth={2.2} strokeCap="round" color="#2a251c" />
          <Path path={art.redMinor} style="stroke" strokeWidth={1} color="#b91c1c" />
          <Path path={art.redMajor} style="stroke" strokeWidth={2.2} strokeCap="round" color="#b91c1c" />

          {/* needle */}
          <Group transform={needleShadowTf} opacity={0.28}>
            <Path path={art.needle} color="#000" />
          </Group>
          <Group transform={needleTf}>
            <Path path={art.needle} color={needleColor}>
              <LinearGradient start={vec(-R * 0.2, -R * 0.04)} end={vec(-R * 0.2, R * 0.04)} colors={["#ff6b5e", needleColor, "#7f1313"]} />
            </Path>
          </Group>
          <Circle c={vec(T + 1, T + 2)} r={R * 0.085} color="rgba(0,0,0,0.3)" />
          <Circle c={vec(T, T)} r={R * 0.075}>
            <RadialGradient c={vec(T - R * 0.025, T - R * 0.03)} r={R * 0.1} colors={["#ffffff", "#9aa0a8", "#3b3f46"]} />
          </Circle>
          <Circle c={vec(T, T)} r={R * 0.025} color="#1d1f23" />

          {/* glass: reflection, then the damage */}
          <Circle c={vec(T, T)} r={R * 0.87} opacity={0.55}>
            <LinearGradient start={vec(T - R * 0.7, T - R * 0.8)} end={vec(T + R * 0.2, T + R * 0.1)} colors={["rgba(255,255,255,0.55)", "rgba(255,255,255,0.08)", "rgba(255,255,255,0)"]} positions={[0, 0.4, 0.55]} />
          </Circle>
          <Path path={art.highlight} style="stroke" strokeWidth={R * 0.035} strokeCap="round" color="rgba(255,255,255,0.65)" />
          <Group opacity={crackOp} clip={art.faceClip}>
            <Path path={art.cracks} style="stroke" strokeWidth={1.8} strokeJoin="round" strokeCap="round" color="rgba(20,20,26,0.55)" />
            <Path path={art.cracks} style="stroke" strokeWidth={0.8} strokeJoin="round" strokeCap="round" color="rgba(255,255,255,0.9)" />
          </Group>

          {/* steam, glass bits, pop */}
          {Array.from({ length: NV }, (_, i) => (
            <Puff key={`v${i}`} i={i} buf={steam} />
          ))}
          {Array.from({ length: NG }, (_, i) => (
            <Bit key={`g${i}`} i={i} buf={glass} />
          ))}
          <Circle c={vec(T, T)} r={ringR} style="stroke" strokeWidth={3} color="#fff4d6" opacity={ringOp} />
          <Circle c={vec(T, T)} r={R * 0.88} color="#fffbe9" opacity={flashOp} />
        </Canvas>
      </Animated.View>

      {/* labels */}
      <View pointerEvents="none" style={{ position: "absolute", left: PAD, top: PAD, width: size, height: size }}>
        {art.nums.map((n) => (
          <Text key={n.n} style={[styles.num, { left: n.x - PAD - 14, top: n.y - PAD - fs * 0.62, width: 28, fontSize: fs * 1.25, lineHeight: fs * 1.25 }]}>
            {n.n}
          </Text>
        ))}
        <Text style={[styles.unit, { top: size * 0.3, fontSize: fs * 0.8 }]}>BAR</Text>
        <Animated.Text
          numberOfLines={2}
          style={[styles.label, { left: size * 0.22, width: size * 0.56, top: size * 0.77, fontSize: fs * 0.85, lineHeight: fs * 1.05 }, done ? styles.labelDone : null, textStyle, labelStyle]}
        >
          {done ? doneLabel : label}
        </Animated.Text>
      </View>

      {/* touch target: the round dial */}
      <View
        style={{ position: "absolute", left: PAD, top: PAD, width: size, height: size, borderRadius: R }}
        onTouchStart={down}
        onTouchEnd={up}
        onTouchCancel={up}
        accessibilityRole="button"
      />
    </View>
  );
}

function Puff({ i, buf }: { i: number; buf: { value: number[] } }) {
  const tf = useDerivedValue(() => {
    const age = buf.value[i * 6 + 3] / (buf.value[i * 6 + 4] || 1);
    return [{ translateX: buf.value[i * 6] }, { translateY: buf.value[i * 6 + 1] }, { scale: 0.45 + Math.min(1, age) * 1.7 }];
  });
  const op = useDerivedValue(() => {
    const age = buf.value[i * 6 + 3] / (buf.value[i * 6 + 4] || 1);
    return buf.value[i * 6 + 4] > 0 && age < 1 ? 0.6 * (1 - age) * Math.min(1, age * 7) : 0;
  });
  return (
    <Group transform={tf} opacity={op}>
      <Circle c={vec(0, 0)} r={11}>
        <RadialGradient c={vec(0, 0)} r={11} colors={["rgba(255,255,255,0.95)", "rgba(235,240,245,0.35)", "rgba(235,240,245,0)"]} positions={[0, 0.55, 1]} />
      </Circle>
    </Group>
  );
}

function Bit({ i, buf }: { i: number; buf: { value: number[] } }) {
  const tf = useDerivedValue(() => [{ translateX: buf.value[i * 6] }, { translateY: buf.value[i * 6 + 1] }, { rotate: buf.value[i * 6 + 3] * 0.02 * (i % 2 ? 1 : -1) * 20 }]);
  const op = useDerivedValue(() => {
    const l = buf.value[i * 6 + 4];
    return l > 0 ? Math.min(1, l * 2) : 0;
  });
  return (
    <Group transform={tf} opacity={op}>
      <Path path={`M 0 -${3 + (i % 3)} L ${3 + (i % 4)} ${2 + (i % 2)} L -${2 + (i % 3)} ${3} Z`} color="rgba(225,240,250,0.85)" />
    </Group>
  );
}

const styles = StyleSheet.create({
  num: { position: "absolute", textAlign: "center", color: "#2a251c", fontWeight: "700" },
  unit: { position: "absolute", left: 0, right: 0, textAlign: "center", color: "#6b6354", fontWeight: "700", letterSpacing: 2 },
  label: { position: "absolute", textAlign: "center", color: "#3a3328", fontWeight: "800", letterSpacing: 0.4, textTransform: "uppercase" },
  labelDone: { color: "#b91c1c" },
});
