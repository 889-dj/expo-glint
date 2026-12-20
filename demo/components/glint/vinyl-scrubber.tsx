import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Oval,
  Path,
  Points,
  RadialGradient,
  RoundedRect,
  Skia,
  SweepGradient,
  vec,
} from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * VinylScrubber — a turntable. A record with fine concentric grooves and a
 * rotating sheen spins on a platter while the tonearm sits on it and slowly
 * creeps toward the label. Grab the record and turn it: it follows your
 * finger, forward or back, the sheen follows, the platter lets go with the
 * momentum you gave it, and the needle slides across the grooves with the
 * track position. Tap the label to play or pause: the platter spins up and
 * down with real inertia and the arm swings in, lowers, and lifts.
 *
 * The tonearm is draggable too, like on a real deck: pick it up and the music
 * stops and the platter spins down; swing it off to the rest post and it stays
 * parked. Carry it back over the record and let go anywhere across the grooves:
 * the stylus drops there, the platter spins up and the track plays from that
 * spot (outer edge = start, inner grooves = end).
 *
 * Pass a Reanimated `progress` shared value (0..1) to read or drive the
 * position yourself (set `autoAdvance={false}` if your own audio clock drives it).
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type VinylScrubberProps = {
  /** Track position 0..1. Read and written by the component. */
  progress?: SharedValue<number>;
  /** Controlled play state. Leave out to let the label tap toggle it (starts playing). */
  playing?: boolean;
  onPlayingChange?: (playing: boolean) => void;
  title?: string;
  artist?: string;
  /** Called with 0..1 while you drag the record. */
  onScrub?: (progress: number) => void;
  /** Label colour. */
  color?: string;
  /** Height of the turntable in px (it is 1.22x as wide). */
  size?: number;
  /** Track length in seconds (how fast the arm creeps). */
  duration?: number;
  /** Advance the position by itself while playing. */
  autoAdvance?: boolean;
  style?: StyleProp<ViewStyle>;
};

const W0 = 3.49; // 33 1/3 rpm in rad/s
const SCRUB_TURNS = 7; // turning the record this many times drags through the whole track
const SCRUB_GAIN = 1 / (SCRUB_TURNS * Math.PI * 2);

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return { x: n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0, y: n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0 };
}
const clamp01 = (v: number) => {
  "worklet";
  return Math.max(0, Math.min(1, v));
};
/** Arm rotation (about the pivot) that puts the stylus at radius r from the record centre. */
function thetaFor(r: number, dPC: number, La: number, angC: number) {
  "worklet";
  const c = (dPC * dPC + La * La - r * r) / (2 * dPC * La);
  return angC + Math.acos(Math.max(-1, Math.min(1, c)));
}
function wrapPi(a: number) {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}
function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return `rgb(${Math.round(x[0] + (y[0] - x[0]) * t)},${Math.round(x[1] + (y[1] - x[1]) * t)},${Math.round(x[2] + (y[2] - x[2]) * t)})`;
}
function seeded(n: number) {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

export function VinylScrubber({
  progress: progressProp,
  playing,
  onPlayingChange,
  title = "Midnight Drive",
  artist = "The Glints",
  onScrub,
  color = "#e8452c",
  size = 300,
  duration = 60,
  autoAdvance = true,
  style,
}: VinylScrubberProps) {
  const s = size;
  const W = s * 1.22;
  const H = s;
  const Rr = s * 0.4;
  const C = { x: s * 0.52, y: H * 0.54 };
  const Pv = { x: W - s * 0.13, y: H * 0.17 };
  const labelR = Rr * 0.34;
  const armBack = 0.17 * s; // arm overlay reaches this far behind the pivot (counterweight)
  const armBand = Math.max(56, 0.18 * s); // width of the arm's touch band
  const tipD = Math.max(68, 0.23 * s); // diameter of the headshell touch disc
  const lvW = 0.11 * s;
  const lvH = 0.23 * s;
  const lvX = Pv.x - lvW / 2;
  const lvY = Pv.y + 0.15 * s;

  const [internal, setInternal] = useState(true);
  const isPlaying = playing ?? internal;

  const own = useSharedValue(0);
  const prog = progressProp ?? own;
  const ang = useSharedValue(0); // platter angle, rad (clockwise)
  const omega = useSharedValue(0); // platter speed, rad/s
  const touching = useSharedValue(0);
  const lift = useSharedValue(1); // 1 = needle in the air
  const park = useSharedValue(1); // 1 = arm resting off the record
  const dragSV = useSharedValue(0); // 1 while the arm is in the user's hand (or settling after it)
  const dragTh = useSharedValue(0); // arm rotation while dragSV is 1
  const playSV = useSharedValue(isPlaying ? 1 : 0);
  const autoSV = useSharedValue(autoAdvance ? 1 : 0);
  const durSV = useSharedValue(Math.max(1, duration));
  const endedSV = useSharedValue(0);
  const hint = useSharedValue(0); // first-time "lift the arm" affordance
  const pulse = useSharedValue(0);

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const playingProp = useRef(playing);
  playingProp.current = playing;
  const cbs = useRef({ onPlayingChange, onScrub });
  cbs.current = { onPlayingChange, onScrub };

  const setPlay = useCallback((next: boolean) => {
    if (playingProp.current === undefined) setInternal(next);
    cbs.current.onPlayingChange?.(next);
  }, []);
  const finish = useCallback(() => setPlay(false), [setPlay]);

  useEffect(() => {
    playSV.value = isPlaying ? 1 : 0;
    cancelAnimation(lift);
    cancelAnimation(park);
    if (isPlaying) {
      if (prog.value >= 0.999) prog.value = 0;
      endedSV.value = 0;
      if (park.value > 0.01) {
        park.value = withTiming(0, { duration: 950, easing: Easing.inOut(Easing.cubic) });
        lift.value = withDelay(800, withTiming(0, { duration: 300, easing: Easing.out(Easing.quad) }));
      } else {
        lift.value = withTiming(0, { duration: 280, easing: Easing.out(Easing.quad) });
      }
    } else {
      lift.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.quad) });
      // a paused deck has its arm back on the rest post
      park.value = withDelay(350, withTiming(1, { duration: 900, easing: Easing.inOut(Easing.cubic) }));
    }
  }, [isPlaying, playSV, lift, park, prog, endedSV]);
  useEffect(() => {
    // faint pulsing ring on the headshell for ~2s; any touch dismisses it early
    hint.value = withDelay(500, withSequence(withTiming(1, { duration: 300 }), withDelay(1500, withTiming(0, { duration: 400 }))));
    pulse.value = withDelay(500, withRepeat(withTiming(1, { duration: 700, easing: Easing.inOut(Easing.sin) }), 4, true));
    return () => {
      cancelAnimation(hint);
      cancelAnimation(pulse);
    };
  }, [hint, pulse]);
  useEffect(() => {
    autoSV.value = autoAdvance ? 1 : 0;
  }, [autoAdvance, autoSV]);
  useEffect(() => {
    durSV.value = Math.max(1, duration);
  }, [duration, durSV]);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (dt <= 0) return;
    if (touching.value === 1) {
      // The finger sets the angle; a finger that stops stops the platter.
      omega.value *= Math.exp(-dt * 7);
      return;
    }
    const tgt = playSV.value === 1 ? W0 : 0;
    let w = omega.value;
    if (tgt > 0) w += (tgt - w) * (1 - Math.exp(-dt * (w < tgt ? 2.4 : 1.7)));
    else {
      w *= Math.exp(-dt * 1.25);
      if (Math.abs(w) < 0.05) w = 0;
    }
    omega.value = w;
    ang.value += w * dt;
    if (autoSV.value === 1 && w !== 0) {
      const adv = (w / W0) * (dt / durSV.value) * (1 - lift.value);
      if (adv !== 0) {
        const p = Math.max(0, Math.min(1, prog.value + adv));
        prog.value = p;
        if (p >= 1 && playSV.value === 1 && endedSV.value === 0) {
          endedSV.value = 1;
          runOnJS(finish)();
        }
      }
    }
  });

  // ---- touch ------------------------------------------------------------
  // The record (scrub / label tap) is handled by the root view. The tonearm and the
  // cue lever are separate native views stacked ABOVE it, so the OS hit-tests them
  // and the arm always wins when a finger lands on it (no coordinate maths needed).
  const rootRef = useRef<{ measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null>(null);
  const g = useRef({
    ox: null as number | null,
    oy: null as number | null,
    on: false,
    inLabel: false,
    scrub: false,
    moved: 0,
    sx: 0,
    sy: 0,
    prev: 0,
    t: 0,
    // arm gesture
    armTouch: false,
    armLive: false,
    stopped: false,
    th0: 0,
    th: 0,
    rg: 0,
    asx: 0,
    asy: 0,
    amoved: 0,
  });
  const measure = useCallback(() => {
    rootRef.current?.measureInWindow((x, y) => {
      g.current.ox = x;
      g.current.oy = y;
    });
  }, []);
  const hintOn = useRef(true);
  const dismissHint = useCallback(() => {
    if (!hintOn.current) return;
    hintOn.current = false;
    cancelAnimation(hint);
    cancelAnimation(pulse);
    hint.value = withTiming(0, { duration: 200 });
  }, [hint, pulse]);

  const onStart = (e: GestureResponderEvent) => {
    const d = g.current;
    if (d.armTouch) {
      d.on = false;
      return; // the arm overlay owns this touch
    }
    dismissHint();
    const p = pt(e);
    d.sx = p.x;
    d.sy = p.y;
    d.moved = 0;
    d.scrub = false;
    d.on = false;
    if (d.ox !== null && d.oy !== null) {
      const dist = Math.hypot(p.x - d.ox - C.x, p.y - d.oy - C.y);
      d.inLabel = dist <= labelR * 1.15;
      d.on = dist <= Rr * 1.03;
    }
    measure();
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (d.armTouch || !d.on || d.ox === null || d.oy === null) return;
    const p = pt(e);
    const rx = p.x - d.ox - C.x;
    const ry = p.y - d.oy - C.y;
    d.moved = Math.max(d.moved, Math.hypot(p.x - d.sx, p.y - d.sy));
    const a = Math.atan2(ry, rx);
    if (!d.scrub) {
      if (d.moved < 9) return;
      d.scrub = true;
      d.prev = a;
      d.t = Date.now();
      touching.value = 1;
      return;
    }
    if (Math.hypot(rx, ry) < 8) return;
    let da = a - d.prev;
    if (da > Math.PI) da -= Math.PI * 2;
    if (da < -Math.PI) da += Math.PI * 2;
    d.prev = a;
    const now = Date.now();
    const dt = Math.max(0.004, (now - d.t) / 1000);
    d.t = now;
    ang.value += da;
    omega.value = omega.value * 0.55 + Math.max(-70, Math.min(70, da / dt)) * 0.45;
    const next = Math.max(0, Math.min(1, prog.value + da * SCRUB_GAIN));
    prog.value = next;
    if (next < 1) endedSV.value = 0;
    cbs.current.onScrub?.(next);
  };
  const onEnd = () => {
    const d = g.current;
    if (d.armTouch || !d.on) return;
    if (d.scrub) {
      if (Date.now() - d.t > 120) omega.value = 0; // let go while holding still
      touching.value = 0;
    } else if (d.inLabel && d.moved < 9) {
      setPlay(!isPlayingRef.current);
    }
    d.on = false;
    d.scrub = false;
  };

  // lift / lower the arm: the cueing lever and a tap on the arm both land here
  const toggleCue = useCallback(() => {
    if (g.current.armLive) return;
    dismissHint();
    setPlay(!isPlayingRef.current);
  }, [setPlay, dismissHint]);

  // ---- arm overlay: native hit-tested, deltas only -------------------------
  type Ev = GestureResponderEvent;
  const armStart = (e: Ev, bar: boolean) => {
    e.stopPropagation?.();
    const d = g.current;
    const p = pt(e);
    d.armTouch = true;
    d.armLive = false;
    d.asx = p.x;
    d.asy = p.y;
    d.amoved = 0;
    d.th0 = armTh.value;
    d.th = d.th0;
    // distance of the grabbed point from the pivot, along the arm. locationX is in the
    // overlay's own (unrotated) frame; on the headshell disc we simply use the arm length.
    const lx = (e.nativeEvent as unknown as { locationX?: number }).locationX;
    let rg = arm.La;
    if (bar && typeof lx === "number" && Number.isFinite(lx)) rg = lx - armBack;
    d.rg = Math.max(arm.La * 0.4, Math.min(arm.La, rg));
    dismissHint();
  };
  const armMove = (e: Ev) => {
    e.stopPropagation?.();
    const d = g.current;
    if (!d.armTouch) return;
    const p = pt(e);
    const dx = p.x - d.asx;
    const dy = p.y - d.asy;
    d.amoved = Math.max(d.amoved, Math.hypot(dx, dy));
    if (!d.armLive) {
      if (d.amoved < 6) return;
      // pick the arm up: stylus lifts, the music stops, the platter starts to spin down
      d.armLive = true;
      cancelAnimation(dragTh);
      cancelAnimation(lift);
      cancelAnimation(park);
      dragTh.value = d.th0;
      dragSV.value = 1;
      lift.value = withTiming(1, { duration: 160, easing: Easing.out(Easing.quad) });
      d.stopped = isPlayingRef.current;
      if (d.stopped) setPlay(false);
    }
    // grabbed point = where it was on the arm + how far the finger has travelled since
    const gx = Math.cos(d.th0) * d.rg + dx;
    const gy = Math.sin(d.th0) * d.rg + dy;
    d.th = Math.max(arm.thMin, Math.min(arm.thMax, d.th0 + wrapPi(Math.atan2(gy, gx) - d.th0)));
    dragTh.value = d.th;
  };
  const armEnd = (e: Ev, cancelled: boolean) => {
    e.stopPropagation?.();
    const d = g.current;
    const wasLive = d.armLive;
    d.armTouch = false;
    d.armLive = false;
    if (!wasLive) {
      if (!cancelled && d.amoved < 6) toggleCue(); // a tap on the arm lifts / lowers it
      return;
    }
    const tx = Pv.x + Math.cos(d.th) * arm.La - C.x;
    const ty = Pv.y + Math.sin(d.th) * arm.La - C.y;
    const r = Math.hypot(tx, ty);
    if (r <= Rr * 0.99) {
      // lower the needle where it is: position follows the stylus radius
      const rr = Math.max(arm.rIn, Math.min(arm.rOut, r));
      const p = (arm.rOut - rr) / (arm.rOut - arm.rIn);
      prog.value = p;
      endedSV.value = 0;
      park.value = 0;
      dragTh.value = withTiming(thetaFor(rr, arm.dPC, arm.La, arm.angC), { duration: 140, easing: Easing.out(Easing.quad) }, (fin) => {
        "worklet";
        if (fin) dragSV.value = 0;
      });
      lift.value = withTiming(0, { duration: 240, easing: Easing.in(Easing.quad) });
      cbs.current.onScrub?.(p);
      if (d.stopped || !isPlayingRef.current) setPlay(true);
    } else {
      // off the record: settle on the rest post, the record stays stopped
      dragTh.value = withTiming(arm.thMax, { duration: 280, easing: Easing.inOut(Easing.cubic) }, (fin) => {
        "worklet";
        if (fin) {
          park.value = 1;
          dragSV.value = 0;
        }
      });
      if (isPlayingRef.current && !d.stopped) setPlay(false);
    }
    d.stopped = false;
  };
  const armHandlers = (bar: boolean) => ({
    onTouchStart: (e: Ev) => armStart(e, bar),
    onTouchMove: armMove,
    onTouchEnd: (e: Ev) => armEnd(e, false),
    onTouchCancel: (e: Ev) => armEnd(e, true),
  });

  // ---- geometry ---------------------------------------------------------
  const arm = useMemo(() => {
    const dx = C.x - Pv.x;
    const dy = C.y - Pv.y;
    const dPC = Math.hypot(dx, dy);
    return {
      angC: Math.atan2(dy, dx),
      dPC,
      La: dPC * 1.09,
      rOut: Rr * 0.94,
      rIn: Rr * 0.4,
      rPark: Rr * 1.17,
      thMin: thetaFor(Rr * 0.36, dPC, dPC * 1.09, Math.atan2(dy, dx)),
      thMax: thetaFor(Rr * 1.17, dPC, dPC * 1.09, Math.atan2(dy, dx)),
    };
  }, [C.x, C.y, Pv.x, Pv.y, Rr]);

  const armTh = useDerivedValue(() => {
    if (dragSV.value === 1) return dragTh.value;
    const p = clamp01(prog.value);
    const r0 = arm.rOut + (arm.rIn - arm.rOut) * p;
    return thetaFor(r0 + (arm.rPark - r0) * park.value, arm.dPC, arm.La, arm.angC);
  });
  const armTf = useDerivedValue(() => {
    const sway = Math.sin(ang.value) * 0.004 * (1 - lift.value);
    return [{ rotate: armTh.value + sway }];
  });
  // same transform as the drawn arm, applied to the native touch overlays
  const armHitStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${armTh.value}rad` }] }));
  const tipHitStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: Math.cos(armTh.value) * arm.La }, { translateY: Math.sin(armTh.value) * arm.La }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: hint.value * (0.35 + 0.65 * pulse.value),
    transform: [{ scale: 0.85 + 0.3 * pulse.value }],
  }));
  const hintTextStyle = useAnimatedStyle(() => ({ opacity: hint.value }));
  // cueing lever: knob up = arm lifted
  const knobC = useDerivedValue(() => vec(lvW / 2, lvH * 0.5 - lvH * 0.28 * lift.value));
  const chevTf = useDerivedValue(() => [{ scaleY: 1 - 2 * lift.value }]);
  const shadowTf = useDerivedValue(() => [{ translateX: 2 + lift.value * 7 }, { translateY: 3 + lift.value * 10 }]);
  const spinTf = useDerivedValue(() => [{ rotate: ang.value }]);
  const sheenTf = useDerivedValue(() => [{ rotate: ang.value * 1.0 + 0.6 }]);
  const led = useDerivedValue(() => Math.min(1, Math.abs(omega.value) / W0));
  const labelStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${ang.value}rad` }] }));

  const art = useMemo(() => {
    const evens = Skia.PathBuilder.Make();
    const odds = Skia.PathBuilder.Make();
    let i = 0;
    for (let r = Rr * 0.4; r < Rr * 0.965; r += Rr * 0.0125) {
      (i++ % 2 === 0 ? evens : odds).addCircle(C.x, C.y, r);
    }
    const strobe = Skia.PathBuilder.Make();
    for (let k = 0; k < 96; k++) {
      const a = (k / 96) * Math.PI * 2;
      const r1 = Rr * 1.03;
      const r2 = Rr * (k % 4 === 0 ? 1.075 : 1.055);
      strobe.moveTo(C.x + Math.cos(a) * r1, C.y + Math.sin(a) * r1);
      strobe.lineTo(C.x + Math.cos(a) * r2, C.y + Math.sin(a) * r2);
    }
    const scratches = Skia.PathBuilder.Make();
    for (let k = 0; k < 3; k++) {
      const r = Rr * (0.5 + seeded(k + 3) * 0.42);
      scratches.addArc({ x: C.x - r, y: C.y - r, width: r * 2, height: r * 2 }, seeded(k + 9) * 360, 14 + seeded(k + 17) * 26);
    }
    const dust: { x: number; y: number }[] = [];
    for (let k = 0; k < 9; k++) {
      const a = seeded(k + 30) * Math.PI * 2;
      const r = Rr * (0.42 + seeded(k + 50) * 0.54);
      dust.push({ x: C.x + Math.cos(a) * r, y: C.y + Math.sin(a) * r });
    }
    return { evens: evens.build(), odds: odds.build(), strobe: strobe.build(), scratches: scratches.build(), dust };
  }, [C.x, C.y, Rr]);

  const [lr, lg, lb] = hexToRgb(color);
  const lum = (0.299 * lr + 0.587 * lg + 0.114 * lb) / 255;
  const ink = lum > 0.62 ? "#1a1412" : "#fff7ee";
  const flat = StyleSheet.flatten([{ width: W, height: H }, style]) as ViewStyle;
  const La = arm.La;
  const u = s / 300;

  const armShapes = (shadow: boolean) => {
    const f = (c: string) => (shadow ? "#000000" : c);
    const hx = Pv.x + La;
    return (
      <>
        {/* counterweight */}
        <RoundedRect x={Pv.x - 0.155 * s} y={Pv.y - 0.027 * s} width={0.085 * s} height={0.054 * s} r={0.012 * s} color={f("#2a2c2f")}>
          {!shadow ? <LinearGradient start={vec(0, Pv.y - 0.027 * s)} end={vec(0, Pv.y + 0.027 * s)} colors={["#6a6e74", "#2a2c2f", "#17181a"]} /> : null}
        </RoundedRect>
        {!shadow ? <RoundedRect x={Pv.x - 0.118 * s} y={Pv.y - 0.027 * s} width={0.004 * s} height={0.054 * s} r={0} color="rgba(255,255,255,0.18)" /> : null}
        {/* rear stub and tube */}
        <RoundedRect x={Pv.x - 0.07 * s} y={Pv.y - 0.005 * s} width={0.05 * s} height={0.01 * s} r={0.004 * s} color={f("#9aa0a7")} />
        <RoundedRect x={Pv.x - 0.03 * s} y={Pv.y - 0.0075 * s} width={La - 0.04 * s} height={0.015 * s} r={0.0075 * s} color={f("#cfd3d8")}>
          {!shadow ? <LinearGradient start={vec(0, Pv.y - 0.0075 * s)} end={vec(0, Pv.y + 0.0075 * s)} colors={["#f4f6f8", "#9aa0a7", "#565b61"]} /> : null}
        </RoundedRect>
        {/* headshell, angled a little */}
        <Group transform={[{ rotate: 0.2 }]} origin={vec(hx, Pv.y)}>
          <RoundedRect x={hx - 0.078 * s} y={Pv.y - 0.014 * s} width={0.09 * s} height={0.028 * s} r={0.007 * s} color={f("#1c1d1f")}>
            {!shadow ? <LinearGradient start={vec(0, Pv.y - 0.014 * s)} end={vec(0, Pv.y + 0.014 * s)} colors={["#4a4d52", "#1c1d1f", "#0e0e0f"]} /> : null}
          </RoundedRect>
          <RoundedRect x={hx - 0.03 * s} y={Pv.y - 0.01 * s} width={0.04 * s} height={0.02 * s} r={0.004 * s} color={f(color)} />
          {!shadow ? <Circle c={vec(hx, Pv.y)} r={0.0045 * s} color="#ffd9d2" /> : null}
          <Path path={`M ${hx - 0.074 * s} ${Pv.y - 0.012 * s} L ${hx - 0.098 * s} ${Pv.y - 0.03 * s}`} style="stroke" strokeWidth={0.006 * s} strokeCap="round" color={f("#9aa0a7")} />
        </Group>
      </>
    );
  };

  return (
    <View ref={(n) => { rootRef.current = n as unknown as typeof rootRef.current; }} style={flat} onLayout={measure} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* plinth */}
        <RoundedRect x={0} y={0} width={W} height={H} r={0.06 * s}>
          <LinearGradient start={vec(0, 0)} end={vec(W, H)} colors={["#2d2a28", "#1b1918", "#100f0e"]} />
        </RoundedRect>
        <RoundedRect x={1} y={1} width={W - 2} height={H - 2} r={0.06 * s} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.1)" />
        <RoundedRect x={0.02 * s} y={H - 0.035 * s} width={W - 0.04 * s} height={0.012 * s} r={0.006 * s} color="rgba(0,0,0,0.5)" />

        {/* platter */}
        <Circle c={vec(C.x, C.y)} r={Rr * 1.1} color="rgba(0,0,0,0.6)">
          <Blur blur={5} />
        </Circle>
        <Circle c={vec(C.x, C.y)} r={Rr * 1.085}>
          <RadialGradient c={vec(C.x, C.y)} r={Rr * 1.09} colors={["#1c1d1f", "#5b5f65", "#8e9399", "#2a2c2f"]} positions={[0.8, 0.93, 0.97, 1]} />
        </Circle>
        <Group transform={spinTf} origin={vec(C.x, C.y)}>
          <Path path={art.strobe} style="stroke" strokeWidth={0.9 * u} color="rgba(255,255,255,0.55)" />
        </Group>

        {/* record */}
        <Circle c={vec(C.x + 2 * u, C.y + 4 * u)} r={Rr} color="rgba(0,0,0,0.55)">
          <Blur blur={4} />
        </Circle>
        <Circle c={vec(C.x, C.y)} r={Rr}>
          <RadialGradient c={vec(C.x, C.y)} r={Rr} colors={["#1a1a1c", "#0e0e0f", "#161617", "#080808"]} positions={[0.3, 0.55, 0.9, 1]} />
        </Circle>
        <Path path={art.evens} style="stroke" strokeWidth={0.5 * u} color="rgba(255,255,255,0.07)" />
        <Path path={art.odds} style="stroke" strokeWidth={0.5 * u} color="rgba(255,255,255,0.035)" />
        {[0.58, 0.74, 0.86].map((f) => (
          <Group key={f}>
            <Circle c={vec(C.x, C.y)} r={Rr * f} style="stroke" strokeWidth={2.2 * u} color="rgba(0,0,0,0.75)" />
            <Circle c={vec(C.x, C.y)} r={Rr * f + 1.8 * u} style="stroke" strokeWidth={0.6 * u} color="rgba(255,255,255,0.13)" />
          </Group>
        ))}
        <Circle c={vec(C.x, C.y)} r={Rr * 0.985} style="stroke" strokeWidth={1.4 * u} color="rgba(255,255,255,0.1)" />
        <Group transform={spinTf} origin={vec(C.x, C.y)}>
          <Path path={art.scratches} style="stroke" strokeWidth={0.6 * u} strokeCap="round" color="rgba(255,255,255,0.26)" />
          <Points points={art.dust} mode="points" style="stroke" strokeCap="round" strokeWidth={1.2 * u} color="rgba(255,255,255,0.3)" />
        </Group>
        {/* sheen: two wedges of light that ride around with the record */}
        <Group transform={sheenTf} origin={vec(C.x, C.y)}>
          <Circle c={vec(C.x, C.y)} r={Rr}>
            <SweepGradient
              c={vec(C.x, C.y)}
              colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.3)", "rgba(255,255,255,0)", "rgba(255,255,255,0)", "rgba(255,255,255,0.22)", "rgba(255,255,255,0)", "rgba(255,255,255,0)"]}
              positions={[0, 0.07, 0.17, 0.5, 0.57, 0.65, 1]}
            />
          </Circle>
          <Circle c={vec(C.x, C.y)} r={Rr}>
            <SweepGradient
              c={vec(C.x, C.y)}
              colors={["rgba(0,0,0,0)", "rgba(110,170,255,0.16)", "rgba(255,110,200,0.12)", "rgba(0,0,0,0)", "rgba(0,0,0,0)"]}
              positions={[0.04, 0.12, 0.2, 0.28, 1]}
            />
          </Circle>
        </Group>
        <Circle c={vec(C.x - Rr * 0.34, C.y - Rr * 0.4)} r={Rr * 0.7}>
          <RadialGradient c={vec(C.x - Rr * 0.34, C.y - Rr * 0.4)} r={Rr * 0.7} colors={["rgba(255,255,255,0.06)", "rgba(255,255,255,0)"]} />
        </Circle>

        {/* label */}
        <Circle c={vec(C.x, C.y)} r={labelR}>
          <RadialGradient c={vec(C.x - labelR * 0.3, C.y - labelR * 0.3)} r={labelR * 1.4} colors={[mix(color, "#ffffff", 0.18), color, mix(color, "#000000", 0.25)]} />
        </Circle>
        <Circle c={vec(C.x, C.y)} r={labelR * 0.94} style="stroke" strokeWidth={0.8 * u} color={ink} opacity={0.35} />
        <Circle c={vec(C.x, C.y)} r={labelR * 0.2} style="stroke" strokeWidth={0.7 * u} color={ink} opacity={0.3} />
        <Circle c={vec(C.x, C.y)} r={3.4 * u} color="#0a0a0a" />
        <Circle c={vec(C.x, C.y)} r={1.8 * u} color="#c8ccd2" />

        {/* arm rest post */}
        <Circle c={vec(Pv.x + Math.cos(arm.thMax) * arm.La, Pv.y + Math.sin(arm.thMax) * arm.La)} r={0.03 * s} color="rgba(0,0,0,0.45)" />
        <Circle c={vec(Pv.x + Math.cos(arm.thMax) * arm.La, Pv.y + Math.sin(arm.thMax) * arm.La)} r={0.022 * s}>
          <RadialGradient c={vec(Pv.x + Math.cos(arm.thMax) * arm.La - 0.006 * s, Pv.y + Math.sin(arm.thMax) * arm.La - 0.006 * s)} r={0.03 * s} colors={["#8b9097", "#33363a", "#161718"]} />
        </Circle>

        {/* tonearm: shadow first, then the arm */}
        <Group transform={shadowTf} opacity={0.4}>
          <Blur blur={3} />
          <Circle c={vec(Pv.x, Pv.y)} r={0.062 * s} color="#000" />
          <Group transform={armTf} origin={vec(Pv.x, Pv.y)}>{armShapes(true)}</Group>
        </Group>
        <Circle c={vec(Pv.x, Pv.y)} r={0.085 * s} color="#0f0f10" />
        <Circle c={vec(Pv.x, Pv.y)} r={0.085 * s} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.1)" />
        <Group transform={armTf} origin={vec(Pv.x, Pv.y)}>{armShapes(false)}</Group>
        <Circle c={vec(Pv.x, Pv.y)} r={0.062 * s}>
          <RadialGradient c={vec(Pv.x - 0.02 * s, Pv.y - 0.02 * s)} r={0.08 * s} colors={["#eef0f2", "#8b9097", "#33363a"]} />
        </Circle>
        <Circle c={vec(Pv.x, Pv.y)} r={0.024 * s} color="#1b1c1e" />
        <Circle c={vec(Pv.x - 0.006 * s, Pv.y - 0.006 * s)} r={0.008 * s} color="rgba(255,255,255,0.5)" />

        {/* power light and a knob */}
        <Oval x={W - 0.205 * s} y={H - 0.105 * s} width={0.04 * s} height={0.04 * s} color="#3a1410" />
        <Circle c={vec(W - 0.185 * s, H - 0.085 * s)} r={0.05 * s} opacity={led} color="rgba(255,90,60,0.35)">
          <Blur blur={4} />
        </Circle>
        <Circle c={vec(W - 0.185 * s, H - 0.085 * s)} r={0.011 * s} color="#ff5a3c" opacity={led} />
        <Circle c={vec(W - 0.095 * s, H - 0.085 * s)} r={0.034 * s}>
          <RadialGradient c={vec(W - 0.103 * s, H - 0.093 * s)} r={0.05 * s} colors={["#8c9096", "#2c2e31", "#121213"]} />
        </Circle>
        <Circle c={vec(W - 0.095 * s, H - 0.085 * s)} r={0.034 * s} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.15)" />
      </Canvas>

      {/* the label's print turns with the record */}
      <Animated.View
        pointerEvents="none"
        style={[
          { position: "absolute", left: C.x - labelR, top: C.y - labelR, width: labelR * 2, height: labelR * 2, alignItems: "center", justifyContent: "center" },
          labelStyle,
        ]}
      >
        <Text style={{ color: ink, opacity: 0.6, fontSize: Math.max(5, labelR * 0.12), fontWeight: "700", letterSpacing: 1.2, marginBottom: labelR * 0.04 }}>
          SIDE A
        </Text>
        <Text numberOfLines={2} style={{ color: ink, fontSize: Math.max(7, labelR * 0.2), fontWeight: "800", textAlign: "center", width: labelR * 1.45, lineHeight: Math.max(8, labelR * 0.23) }}>
          {title}
        </Text>
        <Text numberOfLines={1} style={{ color: ink, opacity: 0.75, fontSize: Math.max(6, labelR * 0.14), fontWeight: "600", marginTop: labelR * 0.05, width: labelR * 1.4, textAlign: "center" }}>
          {artist}
        </Text>
      </Animated.View>

      {/* ---- native hit-tested touch targets, above everything else ---- */}
      {/* the arm itself: a wide transparent band that rotates with the drawn arm */}
      <Animated.View
        testID="vinyl-arm-hit"
        style={[
          {
            position: "absolute",
            left: Pv.x - armBack,
            top: Pv.y - armBand / 2,
            width: armBack + La + 0.02 * s,
            height: armBand,
            zIndex: 20,
            transformOrigin: [armBack, armBand / 2, 0],
          },
          armHitStyle,
        ]}
        {...armHandlers(true)}
      />
      {/* the headshell: a big disc that follows the stylus */}
      <Animated.View
        testID="vinyl-headshell-hit"
        style={[
          { position: "absolute", left: Pv.x - tipD / 2, top: Pv.y - tipD / 2, width: tipD, height: tipD, borderRadius: tipD / 2, zIndex: 21 },
          tipHitStyle,
        ]}
        {...armHandlers(false)}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              left: tipD * 0.18,
              top: tipD * 0.18,
              width: tipD * 0.64,
              height: tipD * 0.64,
              borderRadius: tipD,
              borderWidth: 2,
              borderColor: color,
              backgroundColor: "rgba(255,255,255,0.06)",
            },
            ringStyle,
          ]}
        />
        <Animated.Text
          pointerEvents="none"
          numberOfLines={1}
          style={[{ position: "absolute", left: tipD / 2 - 45, width: 90, top: tipD * 0.92, textAlign: "center", color: "#ffffff", fontSize: 9, fontWeight: "700", letterSpacing: 0.6 }, hintTextStyle]}
        >
          lift the arm
        </Animated.Text>
      </Animated.View>

      {/* cueing lever */}
      <Pressable
        testID="vinyl-cue-lever"
        accessibilityRole="button"
        accessibilityLabel="Lift or lower the tonearm"
        onPress={toggleCue}
        hitSlop={{ left: Math.ceil(Math.max(0, (52 - lvW) / 2)), right: Math.ceil(Math.max(0, (52 - lvW) / 2)), top: Math.ceil(Math.max(0, (52 - lvH) / 2)), bottom: Math.ceil(Math.max(0, (52 - lvH) / 2)) }}
        style={{ position: "absolute", left: lvX, top: lvY, width: lvW, height: lvH, zIndex: 22 }}
      >
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <RoundedRect x={0} y={0} width={lvW} height={lvH} r={lvW * 0.22} color="rgba(255,255,255,0.05)" />
          <RoundedRect x={lvW * 0.5 - lvW * 0.07} y={lvH * 0.1} width={lvW * 0.14} height={lvH * 0.5} r={lvW * 0.07} color="#050505" />
          <Circle c={knobC} r={lvW * 0.27}>
            <RadialGradient c={vec(lvW * 0.42, lvH * 0.3)} r={lvW * 0.5} colors={["#eef0f2", "#8b9097", "#33363a"]} />
          </Circle>
          <Group transform={chevTf} origin={vec(lvW / 2, lvH * 0.78)}>
            <Path
              path={`M ${lvW * 0.28} ${lvH * 0.81} L ${lvW * 0.5} ${lvH * 0.74} L ${lvW * 0.72} ${lvH * 0.81}`}
              style="stroke"
              strokeWidth={1.8}
              strokeCap="round"
              strokeJoin="round"
              color="rgba(255,255,255,0.75)"
            />
          </Group>
          <Circle c={vec(lvW / 2, lvH * 0.94)} r={0.9} color={color} />
        </Canvas>
      </Pressable>
    </View>
  );
}
