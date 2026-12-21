import { useCallback, useEffect, useMemo, useRef, type ComponentRef, type ReactNode } from "react";
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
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
  Rect,
  RoundedRect,
  Skia,
  rect,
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
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * PolaroidDevelop — an instant camera. Tap the shutter: the flash pops, the
 * motor whirrs (the camera buzzes) and a Polaroid slides out of the slot in
 * stuttering steps. It comes out milky and green-white, and over several
 * seconds the picture swims up out of the chemistry to full colour.
 *
 * Grab the photo and pull it right out of the slot, or flick it away (a new
 * shot is ready straight after). Shake the phone, or double-tap, and the
 * picture develops faster, like it does when you wave it about.
 *
 * Put your own picture in the frame with `children` or `source`. The default
 * is a sunset over hills drawn in Skia.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 * Optional: expo-sensors (shake to develop faster)
 */

export type PolaroidDevelopProps = {
  /** Handwritten line at the bottom of the white frame. */
  caption?: string;
  /** Your own picture content. Drawn inside the square image area. */
  children?: ReactNode;
  /** Or an image source for the picture. */
  source?: ImageSourcePropType;
  /** How long a calm photo takes to develop fully, in seconds. */
  developSeconds?: number;
  /** Called once each time a photo has fully developed. */
  onDeveloped?: () => void;
  /** Width of the camera in px. */
  size?: number;
  style?: StyleProp<ViewStyle>;
};

const OVER = 700; // how far above the component the photo may travel before it is clipped
const STEPS = 7;
const STEP_MS = [80, 70, 90, 70, 80, 70, 90];

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return { x: n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0, y: n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0 };
}

const HAND = Platform.select({
  ios: "Noteworthy",
  android: "cursive",
  default: "'Bradley Hand', 'Segoe Print', 'Comic Sans MS', cursive",
});

export function PolaroidDevelop({
  caption = "summer, 6:42pm",
  children,
  source,
  developSeconds = 8,
  onDeveloped,
  size = 240,
  style,
}: PolaroidDevelopProps) {
  const W = Math.max(120, size);
  const camTop = W * 1.0;
  const camH = W * 0.5;
  const Hc = camTop + camH + 10;
  const pw = W * 0.78;
  const ph = pw * 1.2;
  const m = pw * 0.065;
  const iw = pw - m * 2;
  const ih = iw;
  const ox = (W - pw) / 2;
  const clipY = camTop + 4;
  const travel = ph * 0.58;
  const pyRest = clipY - travel;
  const pyOut = clipY - ph - 2;

  // photo state
  const py = useSharedValue(clipY);
  const px = useSharedValue(0);
  const rot = useSharedValue(0);
  const op = useSharedValue(1);
  const dev = useSharedValue(0);
  const present = useSharedValue(0);
  const started = useSharedValue(0);
  const fired = useSharedValue(0);
  // effects
  const boost = useSharedValue(0);
  const wig = useSharedValue(0);
  const tilt = useSharedValue(0);
  const flash = useSharedValue(0);
  const whirr = useSharedValue(0);
  const buzz = useSharedValue(0);
  const shutter = useSharedValue(0);
  const clk = useSharedValue(0);

  const onDevRef = useRef(onDeveloped);
  onDevRef.current = onDeveloped;
  const done = useCallback(() => onDevRef.current?.(), []);

  useFrameCallback((fi) => {
    "worklet";
    const dt = Math.min(0.05, (fi.timeSincePreviousFrame ?? 16) / 1000);
    clk.value += dt;
    const c = clk.value;
    const w = whirr.value;
    buzz.value = w > 0.001 && w < 0.999 ? Math.sin(c * 140) * 0.9 + Math.sin(c * 97) * 0.5 : 0;
    boost.value = Math.max(0, boost.value - dt * 0.45);
    wig.value = Math.max(0, wig.value - dt * 1.0);
    tilt.value = Math.sin(c * 34) * wig.value * 0.09;
    if (present.value > 0.5 && started.value > 0.5 && dev.value < 1) {
      dev.value = Math.min(1, dev.value + (dt / Math.max(0.5, developSeconds)) * (1 + boost.value * 6));
      if (dev.value >= 1 && fired.value < 0.5) {
        fired.value = 1;
        runOnJS(done)();
      }
    }
  });

  // shake to develop faster (guarded: expo-sensors is optional)
  useEffect(() => {
    let sub: { remove: () => void } | null = null;
    let live = true;
    let last = 0;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Acc = require("expo-sensors")?.Accelerometer;
      if (Acc) {
        Promise.resolve(Acc.isAvailableAsync())
          .then((ok: boolean) => {
            if (!live || !ok) return;
            Acc.setUpdateInterval(60);
            sub = Acc.addListener(({ x, y, z }: { x: number; y: number; z: number }) => {
              const d = Math.abs(Math.sqrt(x * x + y * y + z * z) - 1);
              const now = Date.now();
              if (d > 0.55 && now - last > 90) {
                last = now;
                boost.value = Math.min(2, boost.value + 0.5);
                wig.value = 1;
              }
            });
          })
          .catch(() => {});
      }
    } catch {
      // sensors not installed: double-tap still works
    }
    return () => {
      live = false;
      sub?.remove();
    };
  }, [boost, wig]);

  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef({ x: 0, y: 0 });
  const measure = useCallback(() => {
    rootRef.current?.measureInWindow((x, y) => {
      if (Number.isFinite(x) && Number.isFinite(y)) origin.current = { x, y };
    });
  }, []);

  const shoot = useCallback(() => {
    const had = present.value > 0.5;
    const delay = had ? 200 : 0;
    cancelAnimation(py);
    cancelAnimation(px);
    cancelAnimation(rot);
    cancelAnimation(op);
    if (had) {
      py.value = withTiming(clipY, { duration: 180, easing: Easing.in(Easing.quad) });
      px.value = withTiming(0, { duration: 180 });
      rot.value = withTiming(0, { duration: 180 });
    } else {
      py.value = clipY;
      px.value = 0;
      rot.value = 0;
    }
    op.value = 1;
    dev.value = 0;
    fired.value = 0;
    started.value = 0;
    present.value = 1;
    shutter.value = withSequence(withTiming(1, { duration: 70 }), withTiming(0, { duration: 260 }));
    flash.value = withDelay(delay + 40, withSequence(withTiming(1, { duration: 50 }), withTiming(0, { duration: 420 })));
    const t0 = delay + 430;
    const steps = [];
    for (let i = 0; i < STEPS; i++) {
      steps.push(
        withTiming(clipY - (travel * (i + 1)) / STEPS, { duration: STEP_MS[i], easing: Easing.inOut(Easing.quad) }),
      );
    }
    steps.push(withTiming(pyRest - 5, { duration: 90 }));
    steps.push(withSpring(pyRest, { damping: 12, stiffness: 170, mass: 0.8 }));
    py.value = withDelay(t0, withSequence(...(steps as [number, ...number[]])));
    whirr.value = withDelay(t0, withSequence(withTiming(1, { duration: 590, easing: Easing.linear }), withTiming(0, { duration: 1 })));
    started.value = withDelay(t0 + 900, withTiming(1, { duration: 1 }));
  }, [clipY, travel, pyRest, py, px, rot, op, dev, fired, started, present, shutter, flash, whirr]);

  const g = useRef({
    mode: 0,
    sx: 0,
    sy: 0,
    startPy: 0,
    startPx: 0,
    lx: 0,
    ly: 0,
    lt: 0,
    vx: 0,
    vy: 0,
    moved: 0,
    t0: 0,
    lastTap: 0,
  });

  const detachOf = (y: number) => Math.max(0, Math.min(1, (clipY - ph * 0.92 - y) / (ph * 0.25)));

  const onStart = (e: GestureResponderEvent) => {
    const p = pt(e);
    const x = p.x - origin.current.x;
    const y = p.y - origin.current.y;
    measure();
    const d = g.current;
    const now = Date.now();
    d.sx = x;
    d.sy = y;
    d.lx = x;
    d.ly = y;
    d.lt = now;
    d.t0 = now;
    d.vx = 0;
    d.vy = 0;
    d.moved = 0;
    d.mode = 0;
    const phx = ox + px.value;
    if (present.value > 0.5 && x >= phx - 6 && x <= phx + pw + 6 && y >= py.value && y <= Math.min(py.value + ph, clipY)) {
      d.mode = 1;
      d.startPy = py.value;
      d.startPx = px.value;
      cancelAnimation(py);
      cancelAnimation(px);
      cancelAnimation(rot);
      cancelAnimation(op);
    } else if (y >= camTop - 12) {
      d.mode = 2;
    }
  };

  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (!d.mode) return;
    const p = pt(e);
    const x = p.x - origin.current.x;
    const y = p.y - origin.current.y;
    d.moved = Math.max(d.moved, Math.abs(x - d.sx) + Math.abs(y - d.sy));
    const now = Date.now();
    const dt = Math.max(1, now - d.lt);
    d.vx = d.vx * 0.55 + ((x - d.lx) / dt) * 0.45;
    d.vy = d.vy * 0.55 + ((y - d.ly) / dt) * 0.45;
    d.lx = x;
    d.ly = y;
    d.lt = now;
    if (d.mode === 1 && d.moved > 6) {
      const ny = Math.max(clipY - ph - 420, Math.min(clipY, d.startPy + (y - d.sy)));
      const det = detachOf(ny);
      py.value = ny;
      px.value = (d.startPx + (x - d.sx)) * det;
      rot.value = Math.max(-0.4, Math.min(0.4, (x - d.sx) * 0.0016 * det));
    }
  };

  const onEnd = () => {
    const d = g.current;
    const mode = d.mode;
    d.mode = 0;
    if (!mode) return;
    const now = Date.now();
    const isTap = d.moved < 10 && now - d.t0 < 400;
    if (isTap) {
      if (now - d.lastTap < 340) {
        d.lastTap = 0;
        if (present.value > 0.5) {
          boost.value = Math.min(2, boost.value + 1.2);
          wig.value = 1;
        }
        return;
      }
      d.lastTap = now;
      if (mode === 2 && (present.value < 0.5 || dev.value >= 1)) shoot();
      else if (mode === 2) shutter.value = withSequence(withTiming(1, { duration: 60 }), withTiming(0, { duration: 160 }));
      if (mode === 1) {
        // a tap on a half-ejected photo nudges it out a bit more
        if (py.value > pyOut + ph * 0.5) py.value = withSpring(Math.max(pyOut, py.value - ph * 0.12), { damping: 14, stiffness: 140 });
      }
      return;
    }
    if (mode !== 1) return;
    const out = clipY - py.value;
    const det = detachOf(py.value);
    const sp = Math.hypot(d.vx, d.vy);
    const flick = det > 0.25 && (d.vy < -0.8 || sp > 1.15);
    if (flick) {
      const fx = d.vx * 420;
      const fy = Math.min(-120, d.vy * 420);
      const dir = d.vx >= 0 ? 1 : -1;
      py.value = withTiming(py.value + fy - 160, { duration: 520, easing: Easing.out(Easing.cubic) });
      px.value = withTiming(px.value + fx, { duration: 520, easing: Easing.out(Easing.cubic) });
      rot.value = withTiming(rot.value + dir * 0.8, { duration: 520 });
      op.value = withTiming(0, { duration: 520, easing: Easing.in(Easing.quad) }, (fin) => {
        "worklet";
        if (fin) {
          present.value = 0;
          py.value = clipY;
          px.value = 0;
          rot.value = 0;
          op.value = 1;
          dev.value = 0;
          started.value = 0;
        }
      });
      return;
    }
    if (out > ph * 0.7) {
      py.value = withSpring(pyOut, { damping: 13, stiffness: 120 });
      px.value = withSpring(0, { damping: 14, stiffness: 110 });
      rot.value = withSpring(0, { damping: 14, stiffness: 110 });
    } else {
      py.value = withSpring(pyRest, { damping: 14, stiffness: 150 });
      px.value = withSpring(0);
      rot.value = withSpring(0);
    }
  };

  // ---- photo content ----
  const ix = m;
  const iy = m;
  const scene = useMemo(() => {
    const hill = (base: number, a1: number, f1: number, p1: number, a2: number, f2: number, p2: number) => {
      const b = Skia.PathBuilder.Make();
      const n = 28;
      for (let i = 0; i <= n; i++) {
        const x = (iw * i) / n;
        const u = x / iw;
        const y = base + a1 * Math.sin(u * f1 + p1) + a2 * Math.sin(u * f2 + p2);
        if (i === 0) b.moveTo(x, y);
        else b.lineTo(x, y);
      }
      b.lineTo(iw, ih);
      b.lineTo(0, ih);
      b.close();
      return b.build();
    };
    const pines = Skia.PathBuilder.Make();
    const tree = (x: number, y: number, h: number) => {
      pines.moveTo(x, y - h);
      pines.lineTo(x + h * 0.22, y - h * 0.3);
      pines.lineTo(x + h * 0.1, y - h * 0.3);
      pines.lineTo(x + h * 0.3, y);
      pines.lineTo(x - h * 0.3, y);
      pines.lineTo(x - h * 0.1, y - h * 0.3);
      pines.lineTo(x - h * 0.22, y - h * 0.3);
      pines.close();
    };
    tree(iw * 0.8, ih * 0.84, ih * 0.16);
    tree(iw * 0.88, ih * 0.86, ih * 0.12);
    tree(iw * 0.73, ih * 0.88, ih * 0.1);
    const birds = Skia.PathBuilder.Make();
    const bird = (x: number, y: number, s: number) => {
      birds.moveTo(x - s, y - s * 0.4);
      birds.quadTo(x - s * 0.5, y - s * 0.5, x, y);
      birds.quadTo(x + s * 0.5, y - s * 0.5, x + s, y - s * 0.4);
    };
    bird(iw * 0.26, ih * 0.22, iw * 0.03);
    bird(iw * 0.34, ih * 0.27, iw * 0.022);
    bird(iw * 0.2, ih * 0.3, iw * 0.018);
    const stars: { x: number; y: number }[] = [];
    let s = 91;
    for (let i = 0; i < 16; i++) {
      s = (s * 16807) % 2147483647;
      const a = s / 2147483647;
      s = (s * 16807) % 2147483647;
      const b2 = s / 2147483647;
      stars.push({ x: a * iw, y: b2 * ih * 0.25 });
    }
    return {
      far: hill(ih * 0.6, ih * 0.035, 9, 0.4, ih * 0.02, 21, 1.1),
      mid: hill(ih * 0.7, ih * 0.04, 6, 2.0, ih * 0.018, 17, 0.2),
      near: hill(ih * 0.82, ih * 0.045, 4, 4.2, ih * 0.012, 13, 2.2),
      pines: pines.build(),
      birds: birds.build(),
      stars,
    };
  }, [iw, ih]);

  const sunX = iw * 0.62;
  const sunY = ih * 0.54;

  const milk = useDerivedValue(() => Math.pow(1 - dev.value, 1.25) * 0.97);
  const grey = useDerivedValue(() => Math.pow(1 - dev.value, 0.75) * 0.5);
  const greenish = useDerivedValue(() => Math.pow(1 - dev.value, 2) * 0.5);

  const photoStyle = useAnimatedStyle(() => ({
    opacity: op.value,
    transform: [{ translateX: px.value }, { translateY: py.value }, { rotate: `${rot.value + tilt.value}rad` }],
  }));

  // ---- camera ----
  const camY = useDerivedValue(() => [{ translateY: buzz.value * 0.6 }]);
  const flashOp = useDerivedValue(() => flash.value);
  const pulse = useDerivedValue(() => (present.value > 0.5 ? 0 : 0.25 + 0.2 * Math.sin(clk.value * 3.2)));
  const btnR = useDerivedValue(() => Math.max(1, camH * 0.075 - shutter.value * 2));
  const btnColor = useDerivedValue(() => (shutter.value > 0.3 ? "#a81d1d" : "#d63030"));

  const lensX = W * 0.5;
  const lensY = camTop + camH * 0.66;
  const lensR = camH * 0.3;
  const flashX = W * 0.09;
  const flashY = camTop + camH * 0.36;
  const stripe = ["#f2c10d", "#ef7d17", "#d92b3a", "#2c8fd6"];
  const fW = W * 0.2;
  const fH = camH * 0.2;

  const flatStyle = StyleSheet.flatten([{ width: W, height: Hc }, style]);

  return (
    <View
      ref={rootRef}
      style={flatStyle}
      onLayout={measure}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      {/* the photo, clipped at the slot */}
      <View
        pointerEvents="none"
        style={{ position: "absolute", left: 0, top: -OVER, width: W, height: clipY + OVER, overflow: "hidden" }}
      >
        <Animated.View
          style={[
            {
              position: "absolute",
              left: ox,
              top: OVER,
              width: pw,
              height: ph,
              borderRadius: 4,
              backgroundColor: "#f7f4ec",
              shadowColor: "#000",
              shadowOpacity: 0.35,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: 3 },
              elevation: 6,
            },
            photoStyle,
          ]}
        >
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <RoundedRect x={0} y={0} width={pw} height={ph} r={4}>
              <LinearGradient start={vec(0, 0)} end={vec(pw, ph)} colors={["#fdfbf6", "#f1ecde"]} />
            </RoundedRect>
            <Rect x={ix} y={iy} width={iw} height={ih} color="#1b1b1f" />
            {!children && !source ? (
              <Group clip={rect(ix, iy, iw, ih)}>
                <Group transform={[{ translateX: ix }, { translateY: iy }]}>
                  <Rect x={0} y={0} width={iw} height={ih}>
                    <LinearGradient
                      start={vec(0, 0)}
                      end={vec(0, ih * 0.7)}
                      colors={["#262866", "#7a3a8c", "#e2588a", "#ff9650", "#ffd479"]}
                      positions={[0, 0.3, 0.55, 0.8, 1]}
                    />
                  </Rect>
                  {scene.stars.map((st, i) => (
                    <Circle key={i} cx={st.x} cy={st.y} r={0.9} color="rgba(255,255,255,0.55)" />
                  ))}
                  <Circle cx={sunX} cy={sunY} r={iw * 0.42}>
                    <RadialGradient
                      c={vec(sunX, sunY)}
                      r={iw * 0.42}
                      colors={["rgba(255,236,170,0.85)", "rgba(255,160,90,0.35)", "rgba(255,120,80,0)"]}
                      positions={[0, 0.3, 1]}
                    />
                  </Circle>
                  <Circle cx={sunX} cy={sunY} r={iw * 0.085} color="#fff6d2" />
                  <Oval x={iw * 0.04} y={ih * 0.34} width={iw * 0.38} height={ih * 0.045} color="rgba(255,150,170,0.38)" />
                  <Oval x={iw * 0.12} y={ih * 0.39} width={iw * 0.3} height={ih * 0.035} color="rgba(255,190,150,0.3)" />
                  <Oval x={iw * 0.58} y={ih * 0.27} width={iw * 0.34} height={ih * 0.04} color="rgba(255,150,170,0.32)" />
                  <Path path={scene.birds} style="stroke" strokeWidth={1.4} strokeCap="round" color="#2a1840" />
                  <Path path={scene.far} color="#8a4a86" />
                  <Path path={scene.mid} color="#4d2f66" />
                  <Path path={scene.near} color="#231a3e" />
                  <Path path={scene.pines} color="#150f2a" />
                </Group>
              </Group>
            ) : null}
          </Canvas>
          {children || source ? (
            <View
              pointerEvents="none"
              style={{ position: "absolute", left: ix, top: iy, width: iw, height: ih, overflow: "hidden" }}
            >
              {source ? <Image source={source} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
              {children}
            </View>
          ) : null}
          {/* developing chemistry: milky, grey and green layers fade away */}
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <Group clip={rect(ix, iy, iw, ih)}>
              <Rect x={ix} y={iy} width={iw} height={ih} opacity={grey} color="#8e978c" />
              <Rect x={ix} y={iy} width={iw} height={ih} opacity={greenish} color="#9fd6c4" />
              <Rect x={ix} y={iy} width={iw} height={ih} opacity={milk}>
                <LinearGradient start={vec(ix, iy)} end={vec(ix + iw * 0.4, iy + ih)} colors={["#eef5e9", "#d3e4d9", "#c4dccf"]} />
              </Rect>
            </Group>
            <Rect x={ix} y={iy} width={iw} height={ih} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.14)" />
            <RoundedRect x={0} y={0} width={pw} height={ph} r={4}>
              <LinearGradient
                start={vec(0, 0)}
                end={vec(pw, ph * 0.6)}
                colors={["rgba(255,255,255,0.28)", "rgba(255,255,255,0)", "rgba(255,255,255,0.1)"]}
                positions={[0, 0.5, 1]}
              />
            </RoundedRect>
          </Canvas>
          <Text
            pointerEvents="none"
            numberOfLines={1}
            style={{
              position: "absolute",
              left: ix,
              width: iw,
              top: iy + ih + (ph - iy - ih) * 0.2,
              textAlign: "center",
              fontFamily: HAND,
              fontSize: Math.max(10, pw * 0.085),
              color: "rgba(28,34,64,0.82)",
              transform: [{ rotate: "-2deg" }],
            }}
          >
            {caption}
          </Text>
        </Animated.View>
      </View>

      {/* the camera */}
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Oval x={W * 0.04} y={camTop + camH - 6} width={W * 0.92} height={16} color="rgba(0,0,0,0.4)">
          <Blur blur={6} />
        </Oval>
        <Group transform={camY}>
          <RoundedRect x={0} y={camTop} width={W} height={camH * 0.4} r={W * 0.07} color="#3b3b41" />
          <RoundedRect x={0} y={camTop + camH * 0.15} width={W} height={camH * 0.85} r={W * 0.07}>
            <LinearGradient start={vec(0, camTop)} end={vec(0, camTop + camH)} colors={["#f7f4ec", "#e6e1d4", "#c9c2b2"]} positions={[0, 0.5, 1]} />
          </RoundedRect>
          <RoundedRect x={W * 0.1} y={camTop - 1} width={W * 0.8} height={8} r={3} color="#0b0b0d" />
          <Rect x={W * 0.12} y={camTop + 7} width={W * 0.76} height={1} color="rgba(255,255,255,0.18)" />
          {stripe.map((c, i) => (
            <Rect key={c} x={3} y={camTop + camH * 0.26 + i * camH * 0.03} width={W - 6} height={camH * 0.026} color={c} />
          ))}
          {/* flash window */}
          <RoundedRect x={flashX} y={flashY} width={fW} height={fH} r={4} color="#1e1e22" />
          {[0, 1, 2, 3, 4].map((i) => (
            <Rect key={i} x={flashX + 4 + i * (fW - 8) * 0.2} y={flashY + 3} width={(fW - 8) * 0.14} height={fH - 6} color="#d9d5c6" />
          ))}
          <Group opacity={flashOp}>
            <RoundedRect x={flashX} y={flashY} width={fW} height={fH} r={4} color="#ffffff" />
            <Circle cx={flashX + fW / 2} cy={flashY + fH / 2} r={W * 0.5}>
              <RadialGradient c={vec(flashX + fW / 2, flashY + fH / 2)} r={W * 0.5} colors={["rgba(255,255,255,0.95)", "rgba(255,255,255,0)"]} />
            </Circle>
          </Group>
          {/* viewfinder */}
          <RoundedRect x={W * 0.72} y={camTop + camH * 0.36} width={W * 0.17} height={camH * 0.16} r={4} color="#141416" />
          <RoundedRect x={W * 0.735} y={camTop + camH * 0.385} width={W * 0.14} height={camH * 0.11} r={3}>
            <LinearGradient start={vec(W * 0.735, camTop)} end={vec(W * 0.875, camTop + camH)} colors={["#4a5c74", "#1a2230"]} />
          </RoundedRect>
          {/* lens */}
          <Circle cx={lensX} cy={lensY} r={lensR + 5} color="rgba(0,0,0,0.18)" />
          <Circle cx={lensX} cy={lensY} r={lensR}>
            <LinearGradient start={vec(lensX - lensR, lensY - lensR)} end={vec(lensX + lensR, lensY + lensR)} colors={["#8d8d95", "#25252a", "#6d6d75"]} />
          </Circle>
          <Circle cx={lensX} cy={lensY} r={lensR * 0.84} color="#111114" />
          <Circle cx={lensX} cy={lensY} r={lensR * 0.7}>
            <LinearGradient start={vec(lensX, lensY - lensR)} end={vec(lensX, lensY + lensR)} colors={["#3a3a42", "#0b0b0e"]} />
          </Circle>
          <Circle cx={lensX} cy={lensY} r={lensR * 0.55}>
            <RadialGradient
              c={vec(lensX - lensR * 0.15, lensY - lensR * 0.15)}
              r={lensR * 0.6}
              colors={["#3b2a66", "#1a1440", "#07070d"]}
              positions={[0, 0.55, 1]}
            />
          </Circle>
          <Circle cx={lensX} cy={lensY} r={lensR * 0.3} color="rgba(10,10,20,0.9)" />
          <Circle cx={lensX - lensR * 0.26} cy={lensY - lensR * 0.28} r={lensR * 0.13} color="rgba(255,255,255,0.75)" />
          <Circle cx={lensX + lensR * 0.2} cy={lensY + lensR * 0.26} r={lensR * 0.06} color="rgba(120,200,255,0.55)" />
          <Circle cx={lensX + lensR * 0.12} cy={lensY - lensR * 0.34} r={lensR * 0.04} color="rgba(255,140,200,0.5)" />
          {/* shutter button */}
          <Circle cx={W * 0.86} cy={camTop + camH * 0.77} r={camH * 0.1} color="rgba(0,0,0,0.2)" />
          <Circle cx={W * 0.86} cy={camTop + camH * 0.77} r={camH * 0.1} style="stroke" strokeWidth={2} opacity={pulse} color="#ff5050" />
          <Circle cx={W * 0.86} cy={camTop + camH * 0.77} r={btnR} color={btnColor} />
          <Circle cx={W * 0.86 - 2} cy={camTop + camH * 0.77 - 2.5} r={camH * 0.022} color="rgba(255,255,255,0.55)" />
          {/* body shine */}
          <Rect x={W * 0.06} y={camTop + camH * 0.17} width={W * 0.5} height={1.5} color="rgba(255,255,255,0.7)" />
          <Points
            points={[vec(W * 0.045, camTop + camH * 0.9), vec(W * 0.955, camTop + camH * 0.9)]}
            mode="points"
            style="stroke"
            strokeWidth={4}
            strokeCap="round"
            color="rgba(0,0,0,0.25)"
          />
        </Group>
      </Canvas>
    </View>
  );
}
