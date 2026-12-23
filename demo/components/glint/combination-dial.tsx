import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Platform, StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, RadialGradient, RoundedRect, SweepGradient, vec } from "@shopify/react-native-skia";
import { useHaptics } from "./use-haptics";

/**
 * CombinationDial — a safe's combination dial in a steel door. Drag around the
 * dial to spin it: it follows your finger, keeps its momentum when you let go
 * (light friction) and clicks over a detent at every number, kicking the
 * indicator pin. Turn right to A, left to B, right to C and let it rest on each
 * number. Right code: the bolt retracts, the LED goes green and the door swings
 * open. Wrong number or wrong direction: the door shakes and the dial resets.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type CombinationDialProps = {
  /** Numbers to dial in order. Odd steps turn right (clockwise), even steps turn left. */
  code?: number[];
  /** Door width in px; the door is 1.3x as tall. */
  size?: number;
  /** Metal colour of the dial and door. */
  color?: string;
  /** Highest number on the dial (the dial has `maxNumber` notches, 0 to maxNumber - 1). */
  maxNumber?: number;
  /** Called when the full code has been dialled correctly. */
  onUnlock?: () => void;
  /** Called after each correct number, with the number of steps done and the total. */
  onStep?: (step: number, total: number) => void;
  /** Show the number to dial next on the display. */
  showHint?: boolean;
  /** Close and lock again after this many ms. 0 keeps the door open. */
  relockMs?: number;
  /** Detent ticks, plus a knock, success or warning as you enter the code. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

// ---- colour helpers --------------------------------------------------------
function rgbOf(c: string): [number, number, number] {
  let h = c.trim();
  if (h.startsWith("#")) {
    h = h.slice(1);
    if (h.length === 3) h = h.split("").map((x) => x + x).join("");
    if (h.length >= 6) {
      const n = parseInt(h.slice(0, 6), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
  }
  const m = c.match(/\d+(\.\d+)?/g);
  if (m && m.length >= 3) return [Number(m[0]), Number(m[1]), Number(m[2])];
  return [185, 192, 203];
}
function mix(c: string, target: number, amt: number, alpha = 1) {
  const [r, g, b] = rgbOf(c);
  const f = (x: number) => Math.round(x + (target - x) * amt);
  return `rgba(${f(r)},${f(g)},${f(b)},${alpha})`;
}

const ACCENT = "#ff5a36";
const DEG = Math.PI / 180;
const mod = (a: number, n: number) => ((a % n) + n) % n;

// Where the finger is, in the coordinate space measureInWindow reports.
function touchPoint(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as {
    pageX?: number;
    pageY?: number;
    touches?: { pageX?: number; pageY?: number; clientX?: number; clientY?: number }[];
    changedTouches?: { pageX?: number; pageY?: number; clientX?: number; clientY?: number }[];
    clientX?: number;
    clientY?: number;
  };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  if (Platform.OS === "web") {
    return { x: t?.clientX ?? n.clientX ?? n.pageX ?? t?.pageX ?? 0, y: t?.clientY ?? n.clientY ?? n.pageY ?? t?.pageY ?? 0 };
  }
  return { x: n.pageX ?? t?.pageX ?? t?.clientX ?? 0, y: n.pageY ?? t?.pageY ?? t?.clientY ?? 0 };
}

type Phys = {
  theta: number; // raw dial angle in degrees, clockwise positive, unbounded
  omega: number; // deg / s
  mode: "rest" | "drag" | "coast" | "snap" | "tween";
  lastN: number;
  prevPhi: number;
  samples: { t: number; a: number }[];
  dir: 1 | -1;
  moved: number;
  startTheta: number;
  tween: { from: number; to: number; t0: number; dur: number };
  cx: number;
  cy: number;
};

export function CombinationDial({
  code = [12, 28, 7],
  size = 280,
  color = "#b9c0cb",
  maxNumber = 40,
  onUnlock,
  onStep,
  showHint = true,
  relockMs = 3200,
  haptics = true,
  style,
}: CombinationDialProps) {
  const buzz = useHaptics(haptics);
  const S = size;
  const W = S;
  const H = Math.round(S * 1.3);
  const R = S * 0.38;
  const cx = S / 2;
  const cy = S * 0.64;
  const M = Math.round(S * 0.1);
  const max = Math.max(4, Math.round(maxNumber));
  const unit = 360 / max;
  const total = code.length;
  const labelEvery = max <= 20 ? 1 : max <= 50 ? 5 : 10;

  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<"locked" | "open" | "fail">("locked");
  const stepRef = useRef(0);
  const phaseRef = useRef<"locked" | "open" | "fail">("locked");

  // shared values for the UI thread
  const ang = useSharedValue(0);
  const kick = useSharedValue(0);
  const kickDir = useSharedValue(1);
  const shake = useSharedValue(0);
  const bolt = useSharedValue(0);
  const door = useSharedValue(0);
  const led = useSharedValue(0);
  const flash = useSharedValue(0);

  const P = useRef<Phys>({
    theta: 0,
    omega: 0,
    mode: "rest",
    lastN: 0,
    prevPhi: 0,
    samples: [],
    dir: 1,
    moved: 0,
    startTheta: 0,
    tween: { from: 0, to: 0, t0: 0, dur: 1 },
    cx: 0,
    cy: 0,
  });
  const raf = useRef<number | null>(null);
  const lastT = useRef(0);
  const dwell = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const overlay = useRef<ComponentRef<typeof View>>(null);
  const live = useRef<{ frame: (dt: number) => void; commit: () => void }>({ frame: () => {}, commit: () => {} });

  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  };

  // Display angle: the dial lingers in each notch and slips quickly between them.
  const warp = (theta: number) => {
    const x = theta / unit;
    const n = Math.round(x);
    const f = x - n;
    return (n + Math.sign(f) * 0.5 * Math.pow(Math.abs(2 * f), 1.7)) * unit;
  };

  const kickPin = (dir: number, amp: number) => {
    kickDir.value = dir;
    kick.value = withSequence(withTiming(amp, { duration: 16 }), withTiming(0, { duration: 90, easing: Easing.out(Easing.quad) }));
  };

  const setTheta = (theta: number) => {
    const p = P.current;
    p.theta = theta;
    ang.value = warp(theta);
    const n = Math.round(theta / unit);
    if (n !== p.lastN) {
      kickPin(n > p.lastN ? 1 : -1, 1);
      if (p.mode !== "tween") buzz("tick"); // silent while it resets itself
      p.lastN = n;
    }
  };

  const stopLoop = () => {
    if (raf.current != null) cancelAnimationFrame(raf.current);
    raf.current = null;
  };
  const startLoop = () => {
    if (raf.current != null) return;
    lastT.current = Date.now();
    const loop = () => {
      const now = Date.now();
      const dt = Math.min((now - lastT.current) / 1000, 0.032);
      lastT.current = now;
      live.current.frame(dt);
      raf.current = P.current.mode === "rest" || P.current.mode === "drag" ? null : requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
  };

  const clearDwell = () => {
    if (dwell.current) clearTimeout(dwell.current);
    dwell.current = null;
  };

  // ---- the step logic -------------------------------------------------------
  const lock = () => {
    led.value = withTiming(0, { duration: 250 });
    door.value = withTiming(0, { duration: 520, easing: Easing.inOut(Easing.cubic) });
    bolt.value = withDelay(420, withTiming(0, { duration: 260, easing: Easing.in(Easing.cubic) }));
    later(() => {
      phaseRef.current = "locked";
      setPhase("locked");
      stepRef.current = 0;
      setStep(0);
    }, 760);
  };

  const unlock = () => {
    buzz("success");
    phaseRef.current = "open";
    setPhase("open");
    led.value = withTiming(1, { duration: 220 });
    bolt.value = withDelay(140, withTiming(1, { duration: 440, easing: Easing.out(Easing.cubic) }));
    door.value = withDelay(640, withTiming(1, { duration: 760, easing: Easing.out(Easing.cubic) }));
    later(() => onUnlock?.(), 600);
    if (relockMs > 0) later(lock, 640 + 760 + relockMs);
  };

  const fail = () => {
    buzz("warning");
    phaseRef.current = "fail";
    setPhase("fail");
    stepRef.current = 0;
    flash.value = withSequence(
      withTiming(1, { duration: 70 }),
      withTiming(0.25, { duration: 110 }),
      withTiming(1, { duration: 70 }),
      withTiming(0, { duration: 320 }),
    );
    shake.value = withSequence(
      withTiming(-9, { duration: 45 }),
      withTiming(9, { duration: 70 }),
      withTiming(-7, { duration: 70 }),
      withTiming(6, { duration: 65 }),
      withTiming(-3, { duration: 60 }),
      withTiming(0, { duration: 60 }),
    );
    // spin the dial back to zero
    const p = P.current;
    const to = Math.round(p.theta / 360) * 360;
    p.tween = { from: p.theta, to, t0: Date.now() + 220, dur: 650 };
    p.mode = "tween";
    p.omega = 0;
    startLoop();
    later(() => {
      phaseRef.current = "locked";
      setPhase("locked");
      setStep(0);
    }, 900);
  };

  live.current.commit = () => {
    const p = P.current;
    if (phaseRef.current !== "locked") return;
    if (p.moved < unit * 1.5) return; // a tap is not an entry
    const n = mod(Math.round(p.theta / unit), max);
    const i = stepRef.current;
    const wantDir = i % 2 === 0 ? 1 : -1;
    if (n === mod(code[i] ?? 0, max) && p.dir === wantDir) {
      p.moved = 0;
      stepRef.current = i + 1;
      setStep(i + 1);
      kickPin(p.dir, 1.8);
      buzz("medium");
      onStep?.(i + 1, total);
      if (i + 1 >= total) later(unlock, 260);
    } else {
      fail();
    }
  };

  // ---- physics frame --------------------------------------------------------
  live.current.frame = (dt: number) => {
    const p = P.current;
    if (p.mode === "coast") {
      p.omega *= Math.exp(-1.7 * dt);
      const fr = Math.min(Math.abs(p.omega), 30 * dt);
      p.omega -= Math.sign(p.omega) * fr;
      const next = p.theta + p.omega * dt;
      p.moved = Math.max(p.moved, Math.abs(next - p.startTheta));
      setTheta(next);
      if (Math.abs(p.omega) < 45) p.mode = "snap";
    } else if (p.mode === "snap") {
      const target = Math.round(p.theta / unit) * unit;
      const next = p.theta + (target - p.theta) * (1 - Math.exp(-dt * 16));
      if (Math.abs(target - next) < 0.03) {
        setTheta(target);
        p.mode = "rest";
        p.omega = 0;
        clearDwell();
        dwell.current = setTimeout(() => live.current.commit(), 650);
      } else {
        setTheta(next);
      }
    } else if (p.mode === "tween") {
      const k = Math.min(Math.max((Date.now() - p.tween.t0) / p.tween.dur, 0), 1);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      setTheta(p.tween.from + (p.tween.to - p.tween.from) * e);
      if (k >= 1) {
        p.mode = "rest";
        p.lastN = Math.round(p.theta / unit);
      }
    }
  };

  useEffect(
    () => () => {
      stopLoop();
      clearDwell();
      timers.current.forEach(clearTimeout);
      [ang, kick, shake, bolt, door, led, flash].forEach((v) => cancelAnimation(v));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // ---- touch ----------------------------------------------------------------
  const measure = () => {
    overlay.current?.measureInWindow((x, y, w, h) => {
      if (w > 0) {
        P.current.cx = x + w / 2;
        P.current.cy = y + h / 2;
      }
    });
  };
  const phiOf = (pt: { x: number; y: number }) => {
    const p = P.current;
    return { phi: Math.atan2(pt.x - p.cx, -(pt.y - p.cy)) / DEG, dist: Math.hypot(pt.x - p.cx, pt.y - p.cy) };
  };

  const onStart = (e: GestureResponderEvent) => {
    if (phaseRef.current !== "locked") return;
    const p = P.current;
    const ne = e.nativeEvent;
    if (Platform.OS !== "web" && typeof ne.locationX === "number" && Number.isFinite(ne.locationX)) {
      const pt0 = touchPoint(e);
      p.cx = pt0.x - ne.locationX + (R * 2.16) / 2;
      p.cy = pt0.y - ne.locationY + (R * 2.16) / 2;
    }
    measure();
    clearDwell();
    stopLoop();
    p.mode = "drag";
    p.omega = 0;
    p.moved = 0;
    p.startTheta = p.theta;
    p.samples = [{ t: Date.now(), a: p.theta }];
    p.prevPhi = phiOf(touchPoint(e)).phi;
  };
  const onMove = (e: GestureResponderEvent) => {
    const p = P.current;
    if (p.mode !== "drag" || phaseRef.current !== "locked") return;
    const { phi, dist } = phiOf(touchPoint(e));
    if (dist < R * 0.16) return;
    const dphi = mod(phi - p.prevPhi + 540, 360) - 180;
    p.prevPhi = phi;
    if (Math.abs(dphi) > 0.4) p.dir = dphi > 0 ? 1 : -1;
    const next = p.theta + dphi;
    p.moved = Math.max(p.moved, Math.abs(next - p.startTheta));
    setTheta(next);
    const now = Date.now();
    p.samples.push({ t: now, a: next });
    while (p.samples.length > 2 && now - p.samples[0].t > 110) p.samples.shift();
  };
  const onEnd = () => {
    const p = P.current;
    if (p.mode !== "drag") return;
    const now = Date.now();
    const s = p.samples;
    let w = 0;
    if (s.length >= 2 && now - s[s.length - 1].t < 90) {
      const dtm = (s[s.length - 1].t - s[0].t) / 1000;
      if (dtm > 0.01) w = (s[s.length - 1].a - s[0].a) / dtm;
    }
    w = Math.max(-1500, Math.min(1500, w));
    p.omega = w;
    if (Math.abs(w) > 60) p.dir = w > 0 ? 1 : -1;
    p.mode = Math.abs(w) > 45 ? "coast" : "snap";
    startLoop();
  };

  // ---- animated styles -------------------------------------------------------
  const knobStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${ang.value}deg` }] }));
  const pinStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -kick.value * 1.6 }, { rotate: `${-kickDir.value * kick.value * 12}deg` }],
  }));
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));
  const doorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -W / 2 }, { perspective: S * 3.2 }, { rotateY: `${door.value * 26}deg` }, { translateX: W / 2 }],
  }));
  const spillStyle = useAnimatedStyle(() => ({ opacity: door.value }));
  const boltStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -bolt.value * S * 0.4 }] }));
  const ledGreen = useAnimatedStyle(() => ({ opacity: led.value }));
  const ledRed = useAnimatedStyle(() => ({ opacity: (1 - led.value) * (0.5 + 0.5 * flash.value) }));

  // ---- static geometry --------------------------------------------------------
  const geo = useMemo(() => {
    const at = (n: number, r: number) => {
      const a = -n * unit * DEG;
      return { x: R + r * Math.sin(a), y: R - r * Math.cos(a) };
    };
    let minor = "";
    let major = "";
    for (let n = 1; n < max; n++) {
      const isMajor = n % labelEvery === 0;
      const a = at(n, R * 0.9);
      const b = at(n, R * (isMajor ? 0.8 : 0.855));
      const seg = `M${a.x.toFixed(2)} ${a.y.toFixed(2)}L${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
      if (isMajor) major += seg;
      else minor += seg;
    }
    let knurl = "";
    for (let i = 0; i < 96; i++) {
      const a = i * (360 / 96) * DEG;
      const x0 = R + R * 0.955 * Math.sin(a);
      const y0 = R - R * 0.955 * Math.cos(a);
      const x1 = R + R * 0.995 * Math.sin(a);
      const y1 = R - R * 0.995 * Math.cos(a);
      knurl += `M${x0.toFixed(2)} ${y0.toFixed(2)}L${x1.toFixed(2)} ${y1.toFixed(2)}`;
    }
    const z0 = at(0, R * 0.905);
    const zl = at(0, R * 0.8);
    const zero = `M${(z0.x - R * 0.038).toFixed(2)} ${z0.y.toFixed(2)}L${(z0.x + R * 0.038).toFixed(2)} ${z0.y.toFixed(2)}L${zl.x.toFixed(2)} ${zl.y.toFixed(2)}Z`;
    const labels: { n: number; x: number; y: number; deg: number }[] = [];
    for (let n = 0; n < max; n += labelEvery) {
      const q = at(n, R * 0.68);
      labels.push({ n, x: q.x, y: q.y, deg: -n * unit });
    }
    return { minor, major, knurl, zero, labels };
  }, [R, max, unit, labelEvery]);

  // ---- palette -----------------------------------------------------------------
  const plateTop = mix(color, 0, 0.5);
  const plateMid = mix(color, 0, 0.62);
  const plateBot = mix(color, 0, 0.76);
  const rimDark = mix(color, 0, 0.42);
  const faceTop = mix(color, 255, 0.4);
  const faceBot = mix(color, 0, 0.12);
  const ink = "#1c1e22";
  const fs = R * 0.135;

  const slotY = S * 1.12;
  const slotH = S * 0.075;
  const slotX = S * 0.1;
  const slotW = S * 0.8;
  const boltW = S * 0.4;

  const arrow = step % 2 === 0 ? "↻" : "↺";
  const lcd =
    phase === "open"
      ? "OPEN"
      : phase === "fail"
        ? "ERROR"
        : `${Math.min(step + 1, total)}/${total}  ${arrow}  ${showHint ? String(code[Math.min(step, total - 1)] ?? 0).padStart(2, "0") : "--"}`;

  const sheen: string[] = [];
  const sheenColors = ["rgba(255,255,255,0)", "rgba(255,255,255,0.34)", "rgba(255,255,255,0)", "rgba(255,255,255,0)", "rgba(255,255,255,0.2)", "rgba(255,255,255,0)", "rgba(255,255,255,0)"];
  sheen.push(...sheenColors);

  const canvasStyle = StyleSheet.flatten([{ position: "absolute", left: -M, top: -M, width: W + M * 2, height: H + M * 2 }]);
  const screw = (x: number, y: number, key: string, rot: number) => (
    <Group key={key}>
      <Circle cx={x} cy={y + 0.8} r={S * 0.022} color="rgba(255,255,255,0.18)" />
      <Circle cx={x} cy={y} r={S * 0.021}>
        <LinearGradient start={vec(x, y - S * 0.02)} end={vec(x, y + S * 0.02)} colors={[faceTop, rimDark]} />
      </Circle>
      <Circle cx={x} cy={y} r={S * 0.021} style="stroke" strokeWidth={0.7} color="rgba(0,0,0,0.5)" />
      <Group transform={[{ rotate: rot }]} origin={vec(x, y)}>
        <RoundedRect x={x - S * 0.015} y={y - 0.6} width={S * 0.03} height={1.2} r={0.5} color="rgba(0,0,0,0.65)" />
      </Group>
    </Group>
  );

  return (
    <View style={[{ width: W, height: H }, style]} accessible accessibilityRole="adjustable" accessibilityLabel={`Combination dial, step ${Math.min(step + 1, total)} of ${total}`}>
      <Animated.View style={[{ width: W, height: H }, shakeStyle]}>
        {/* light spilling from inside the vault as the door opens */}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              left: 0,
              top: 0,
              width: W,
              height: H,
              borderRadius: S * 0.07,
              backgroundColor: "#16c060",
              shadowColor: "#22ff88",
              shadowOpacity: 0.9,
              shadowRadius: S * 0.09,
              shadowOffset: { width: 0, height: 0 },
            },
            spillStyle,
          ]}
        />

        <Animated.View style={[{ width: W, height: H }, doorStyle]}>
          {/* door plate, dial well, bolt slot, screws */}
          <Canvas pointerEvents="none" style={canvasStyle}>
            <Group transform={[{ translateX: M }, { translateY: M }]}>
              <RoundedRect x={2} y={S * 0.05} width={W - 4} height={H - 2} r={S * 0.07} color="rgba(0,0,0,0.5)">
                <BlurMask blur={S * 0.05} style="normal" />
              </RoundedRect>
              <RoundedRect x={0} y={0} width={W} height={H} r={S * 0.07}>
                <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={[plateTop, plateMid, plateBot]} positions={[0, 0.4, 1]} />
              </RoundedRect>
              <RoundedRect x={0} y={0} width={W} height={H} r={S * 0.07}>
                <LinearGradient
                  start={vec(0, 0)}
                  end={vec(W, H * 0.6)}
                  colors={["rgba(255,255,255,0.14)", "rgba(255,255,255,0)", "rgba(255,255,255,0.05)"]}
                  positions={[0, 0.5, 1]}
                />
              </RoundedRect>
              <RoundedRect x={0.8} y={0.8} width={W - 1.6} height={H - 1.6} r={S * 0.07 - 0.8} style="stroke" strokeWidth={1.6}>
                <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={["rgba(255,255,255,0.42)", "rgba(255,255,255,0)", "rgba(0,0,0,0.55)"]} positions={[0, 0.5, 1]} />
              </RoundedRect>
              <RoundedRect x={S * 0.026} y={S * 0.026} width={W - S * 0.052} height={H - S * 0.052} r={S * 0.05} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.28)" />

              {/* dial well: shadow above, lit lip below */}
              <Circle cx={cx} cy={cy + S * 0.014} r={R * 1.1} color="rgba(0,0,0,0.5)">
                <BlurMask blur={S * 0.022} style="normal" />
              </Circle>
              <Circle cx={cx} cy={cy} r={R * 1.085}>
                <LinearGradient start={vec(0, cy - R)} end={vec(0, cy + R)} colors={["rgba(0,0,0,0.75)", "rgba(255,255,255,0.28)"]} />
              </Circle>
              <Circle cx={cx} cy={cy} r={R * 1.045} color="#08090b" />
              <Circle cx={cx} cy={cy} r={R * 1.045} style="stroke" strokeWidth={1.2}>
                <LinearGradient start={vec(0, cy - R)} end={vec(0, cy + R)} colors={["rgba(255,255,255,0.12)", "rgba(255,255,255,0.0)"]} />
              </Circle>

              {/* LCD recess + LED well */}
              <RoundedRect x={S * 0.2} y={S * 0.05} width={S * 0.72} height={S * 0.12} r={S * 0.02} color="rgba(255,255,255,0.14)" />
              <Circle cx={S * 0.115} cy={S * 0.111} r={S * 0.034} color="rgba(255,255,255,0.14)" />
              <Circle cx={S * 0.115} cy={S * 0.108} r={S * 0.033} color="#08090b" />

              {/* bolt slot */}
              <RoundedRect x={slotX - 2} y={slotY - 1} width={slotW + 4} height={slotH + 3} r={slotH * 0.5} color="rgba(255,255,255,0.14)" />
              <RoundedRect x={slotX} y={slotY} width={slotW} height={slotH} r={slotH * 0.5}>
                <LinearGradient start={vec(0, slotY)} end={vec(0, slotY + slotH)} colors={["#050506", "#17181b"]} />
              </RoundedRect>

              {screw(S * 0.05, S * 0.05, "s1", 0.4)}
              {screw(W - S * 0.05, S * 0.05, "s2", -0.7)}
              {screw(S * 0.05, H - S * 0.05, "s3", 1.1)}
              {screw(W - S * 0.05, H - S * 0.05, "s4", -0.2)}
            </Group>
          </Canvas>

          {/* status LED */}
          <View pointerEvents="none" style={{ position: "absolute", left: S * 0.115 - S * 0.026, top: S * 0.108 - S * 0.026, width: S * 0.052, height: S * 0.052 }}>
            <Animated.View
              style={[
                styles.fill,
                { borderRadius: S, backgroundColor: "#ff3b30", shadowColor: "#ff3b30", shadowOpacity: 0.95, shadowRadius: S * 0.025, shadowOffset: { width: 0, height: 0 } },
                ledRed,
              ]}
            />
            <Animated.View
              style={[
                styles.fill,
                { borderRadius: S, backgroundColor: "#2dff7a", shadowColor: "#2dff7a", shadowOpacity: 1, shadowRadius: S * 0.04, shadowOffset: { width: 0, height: 0 } },
                ledGreen,
              ]}
            />
            <View style={[styles.fill, { borderRadius: S, borderWidth: 1, borderColor: "rgba(255,255,255,0.25)" }]} />
          </View>

          {/* LCD: step, direction and number, plus a lamp per step */}
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: S * 0.205,
              top: S * 0.055,
              width: S * 0.71,
              height: S * 0.11,
              borderRadius: S * 0.016,
              backgroundColor: "#0a120d",
              borderWidth: 1,
              borderColor: "rgba(0,0,0,0.8)",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: S * 0.03,
            }}
          >
            <Text
              style={{
                fontFamily: "Menlo, Consolas, 'Courier New', monospace",
                fontWeight: "700",
                fontSize: S * 0.052,
                color: phase === "fail" ? "#ff6b5e" : "#7dff9a",
                textShadowColor: phase === "fail" ? "rgba(255,70,50,0.85)" : "rgba(60,255,120,0.8)",
                textShadowRadius: 6,
                textShadowOffset: { width: 0, height: 0 },
              }}
            >
              {lcd}
            </Text>
            <View style={{ flexDirection: "row", gap: S * 0.016 }}>
              {code.map((_, i) => {
                const done = phase === "open" || i < step;
                return (
                  <View
                    key={i}
                    style={{
                      width: S * 0.03,
                      height: S * 0.03,
                      borderRadius: S * 0.015,
                      backgroundColor: done ? "#4dff88" : i === step && phase === "locked" ? "rgba(125,255,154,0.28)" : "rgba(125,255,154,0.08)",
                      borderWidth: 1,
                      borderColor: done || i === step ? "rgba(125,255,154,0.7)" : "rgba(125,255,154,0.2)",
                      shadowColor: "#4dff88",
                      shadowOpacity: done ? 0.9 : 0,
                      shadowRadius: 4,
                      shadowOffset: { width: 0, height: 0 },
                    }}
                  />
                );
              })}
            </View>
          </View>

          {/* the knob: rim, ticks and numbers all turn together */}
          <Animated.View pointerEvents="none" style={[{ position: "absolute", left: cx - R, top: cy - R, width: R * 2, height: R * 2 }, knobStyle]}>
            <Canvas pointerEvents="none" style={StyleSheet.flatten([{ position: "absolute", left: 0, top: 0, width: R * 2, height: R * 2 }])}>
              <Circle cx={R} cy={R} r={R}>
                <LinearGradient start={vec(0, 0)} end={vec(0, R * 2)} colors={[mix(color, 255, 0.1), rimDark]} />
              </Circle>
              <Path path={geo.knurl} style="stroke" strokeWidth={1.3} color="rgba(0,0,0,0.38)" />
              <Circle cx={R} cy={R} r={R * 0.93}>
                <LinearGradient start={vec(0, R * 0.07)} end={vec(0, R * 1.93)} colors={[faceTop, faceBot]} />
              </Circle>
              <Circle cx={R} cy={R} r={R * 0.93} opacity={0.22}>
                <SweepGradient
                  c={vec(R, R)}
                  colors={["#fff", "#000", "#fff", "#000", "#fff", "#000", "#fff", "#000", "#fff", "#000", "#fff", "#000", "#fff"]}
                />
              </Circle>
              <Circle cx={R} cy={R} r={R * 0.93} style="stroke" strokeWidth={1.2} color="rgba(0,0,0,0.45)" />
              <Circle cx={R} cy={R} r={R * 0.94} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.45)" />
              <Path path={geo.minor} style="stroke" strokeWidth={Math.max(1, S * 0.004)} color="rgba(20,22,26,0.62)" />
              <Path path={geo.major} style="stroke" strokeWidth={Math.max(1.6, S * 0.0075)} color="rgba(20,22,26,0.9)" />
              <Path path={geo.zero} color={ACCENT} />
              {/* centre cap with finger dimples */}
              <Circle cx={R} cy={R + R * 0.03} r={R * 0.5} color="rgba(0,0,0,0.4)">
                <BlurMask blur={R * 0.05} style="normal" />
              </Circle>
              <Circle cx={R} cy={R} r={R * 0.5}>
                <LinearGradient start={vec(R * 0.5, R * 0.5)} end={vec(R * 1.5, R * 1.5)} colors={[mix(color, 255, 0.55), mix(color, 0, 0.3)]} />
              </Circle>
              <Circle cx={R} cy={R} r={R * 0.5} style="stroke" strokeWidth={1.2} color="rgba(0,0,0,0.5)" />
              <Circle cx={R} cy={R} r={R * 0.44} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.5)" />
              {[0, 120, 240].map((d) => {
                const a = d * DEG;
                const dx = R + R * 0.27 * Math.sin(a);
                const dy = R - R * 0.27 * Math.cos(a);
                return (
                  <Group key={d}>
                    <Circle cx={dx} cy={dy + 1} r={R * 0.075} color="rgba(255,255,255,0.55)" />
                    <Circle cx={dx} cy={dy} r={R * 0.075}>
                      <LinearGradient start={vec(dx, dy - R * 0.075)} end={vec(dx, dy + R * 0.075)} colors={["rgba(0,0,0,0.6)", "rgba(0,0,0,0.12)"]} />
                    </Circle>
                  </Group>
                );
              })}
              <Circle cx={R} cy={R} r={R * 0.05} color={ink} />
            </Canvas>
            {geo.labels.map((l) => (
              <Text
                key={l.n}
                style={{
                  position: "absolute",
                  left: l.x - 20,
                  top: l.y - fs * 0.7,
                  width: 40,
                  height: fs * 1.4,
                  lineHeight: fs * 1.4,
                  textAlign: "center",
                  fontSize: fs,
                  fontWeight: "800",
                  color: ink,
                  transform: [{ rotate: `${l.deg}deg` }],
                }}
              >
                {l.n}
              </Text>
            ))}
          </Animated.View>

          {/* fixed light on the turning knob: glints and dome shading do not rotate */}
          <Canvas
            pointerEvents="none"
            style={StyleSheet.flatten([{ position: "absolute", left: cx - R, top: cy - R, width: R * 2, height: R * 2 }])}
          >
            <Circle cx={R} cy={R} r={R} opacity={0.9}>
              <RadialGradient c={vec(R * 0.7, R * 0.55)} r={R * 1.5} colors={["rgba(255,255,255,0.18)", "rgba(255,255,255,0)", "rgba(0,0,0,0.3)"]} positions={[0, 0.5, 1]} />
            </Circle>
            <Group transform={[{ rotate: -Math.PI / 4 }]} origin={vec(R, R)}>
              <Circle cx={R} cy={R} r={R}>
                <SweepGradient c={vec(R, R)} colors={sheen} />
              </Circle>
            </Group>
            <Circle cx={R} cy={R} r={R - 0.5} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.3)" />
          </Canvas>

          {/* indicator pin: rides each notch and kicks as it clicks over */}
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: "absolute",
                left: cx - S * 0.03,
                top: cy - R - S * 0.075,
                width: S * 0.06,
                height: S * 0.1,
                alignItems: "center",
                transformOrigin: "50% 0%",
              },
              pinStyle,
            ]}
          >
            <View style={{ width: S * 0.026, height: S * 0.026, borderRadius: S * 0.013, backgroundColor: "#d8dde4", borderWidth: 1, borderColor: "rgba(0,0,0,0.5)" }} />
            <View
              style={{
                width: 0,
                height: 0,
                marginTop: -1,
                borderLeftWidth: S * 0.022,
                borderRightWidth: S * 0.022,
                borderTopWidth: S * 0.075,
                borderLeftColor: "transparent",
                borderRightColor: "transparent",
                borderTopColor: ACCENT,
              }}
            />
          </Animated.View>

          {/* bolt, retracting into the door */}
          <View
            pointerEvents="none"
            style={{ position: "absolute", left: slotX, top: slotY, width: slotW, height: slotH, borderRadius: slotH / 2, overflow: "hidden" }}
          >
            <Animated.View
              style={[
                {
                  position: "absolute",
                  left: slotW - boltW,
                  top: 1,
                  width: boltW,
                  height: slotH - 2,
                  borderRadius: slotH / 2 - 1,
                  backgroundColor: mix(color, 0, 0.08),
                  borderWidth: 1,
                  borderColor: "rgba(0,0,0,0.55)",
                  overflow: "hidden",
                },
                boltStyle,
              ]}
            >
              <View style={{ position: "absolute", left: 0, right: 0, top: 0, height: "45%", backgroundColor: "rgba(255,255,255,0.45)" }} />
              <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "30%", backgroundColor: "rgba(0,0,0,0.22)" }} />
              {[0.18, 0.5, 0.82].map((k) => (
                <View key={k} style={{ position: "absolute", left: boltW * k - 1.5, top: slotH * 0.5 - 2.5, width: 3, height: 3, borderRadius: 1.5, backgroundColor: "rgba(0,0,0,0.5)" }} />
              ))}
            </Animated.View>
          </View>

          {/* touch surface: no children, so locationX is always relative to the dial */}
          <View
            ref={overlay}
            onLayout={() => setTimeout(measure, 60)}
            onTouchStart={onStart}
            onTouchMove={onMove}
            onTouchEnd={onEnd}
            onTouchCancel={onEnd}
            style={{ position: "absolute", left: cx - R * 1.08, top: cy - R * 1.08, width: R * 2.16, height: R * 2.16, borderRadius: R * 1.08 }}
          />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
});
