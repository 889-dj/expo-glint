import { type ComponentRef, useCallback, useMemo, useRef } from "react";
import { Platform, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Group, LinearGradient, Path, RadialGradient, Skia, vec } from "@shopify/react-native-skia";
import Animated, { useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";

/**
 * JellyButton — a button made of jelly. The press point dents the skin while
 * the whole body squashes wider and flatter (its volume stays the same), and the
 * side you pressed sinks lower. Let go and every part of the outline springs on
 * its own, with the wobble travelling around the rim: it overshoots into a tall
 * stretch, jiggles and settles. The label is stretched with the body and the
 * glossy highlight bends with the skin.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type JellyButtonProps = {
  /** Called on release when the finger is still on the button. */
  onPress?: () => void;
  label?: string;
  /** Jelly colour. */
  color?: string;
  /** Height of the button in px (the width is about three times that). */
  size?: number;
  /** Colour of the label. */
  labelColor?: string;
  style?: StyleProp<ViewStyle>;
};

const N = 36; // points around the outline
const EXP = 3.1; // superellipse exponent: 2 is an ellipse, higher is boxier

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

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return { x: n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0, y: n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0 };
}

/** Closed Catmull-Rom spline through the points, as a cubic path. */
function closedPath(p: number[]) {
  "worklet";
  const n = p.length / 2;
  const b = Skia.PathBuilder.Make();
  b.moveTo(p[0], p[1]);
  for (let i = 0; i < n; i++) {
    const i0 = ((i - 1 + n) % n) * 2;
    const i1 = i * 2;
    const i2 = ((i + 1) % n) * 2;
    const i3 = ((i + 2) % n) * 2;
    b.cubicTo(
      p[i1] + (p[i2] - p[i0]) / 6,
      p[i1 + 1] + (p[i2 + 1] - p[i0 + 1]) / 6,
      p[i2] - (p[i3] - p[i1]) / 6,
      p[i2 + 1] - (p[i3 + 1] - p[i1 + 1]) / 6,
      p[i2],
      p[i2 + 1],
    );
  }
  b.close();
  return b.build();
}

type Geo = { body: number[]; hl: number[] };

type Dyn = {
  q: number; // squash: + wider and flatter, - taller and thinner
  tl: number; // tilt
  ox: number;
  oy: number;
  r: number[]; // per-point displacement toward the press point
  ppx: number;
  ppy: number;
};

/** Turn the physical state into outline points (canvas coordinates). */
function buildGeo(d: Dyn, bx: number[], by: number[], a: number, b: number, cx: number, cy: number): Geo {
  "worklet";
  const sx = 1 + d.q * 0.62;
  const sy = 1 / sx;
  const body: number[] = [];
  for (let i = 0; i < N; i++) {
    let x = bx[i] * sx;
    let y = by[i] * sy;
    y *= 1 + d.tl * (bx[i] / a);
    const dx = d.ppx - x;
    const dy = d.ppy - y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const rr = Math.min(d.r[i], len * 0.85);
    x += (dx / len) * rr;
    y += (dy / len) * rr;
    body.push(cx + x + d.ox, cy + y + d.oy);
  }
  // Glossy highlight: a lens hugging the upper edge, built from the same skin.
  const hl: number[] = [];
  const lo: number[] = [];
  const j0 = N / 2 + 3;
  const j1 = N - 3;
  const th = b * 0.5 * sy;
  for (let j = j0; j <= j1; j++) {
    const t = (j - j0) / (j1 - j0);
    const x = cx + d.ox + (body[j * 2] - cx - d.ox) * 0.86;
    const y = cy + d.oy + (body[j * 2 + 1] - cy - d.oy) * 0.8;
    hl.push(x, y);
    lo.push(x, y + th * Math.sin(Math.PI * t) * (0.4 + 0.6 * Math.sin(Math.PI * t)));
  }
  for (let k = lo.length / 2 - 2; k >= 1; k--) hl.push(lo[k * 2], lo[k * 2 + 1]);
  return { body, hl };
}

export function JellyButton({
  onPress,
  label = "Squish me",
  color = "#ff4d8d",
  size = 64,
  labelColor = "#ffffff",
  style,
}: JellyButtonProps) {
  const H = size;
  const W = size * 3;
  const a = W / 2;
  const b = H / 2;
  const P = Math.round(size * 0.55);
  const CW = W + P * 2;
  const CH = H + P * 2;
  const cx = CW / 2;
  const cy = CH / 2;

  // Resting outline, normalised to the half sizes a and b.
  const base = useMemo(() => {
    const bx: number[] = [];
    const by: number[] = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      bx.push(a * Math.sign(c) * Math.pow(Math.abs(c), 2 / EXP));
      by.push(b * Math.sign(s) * Math.pow(Math.abs(s), 2 / EXP));
    }
    return { bx, by };
  }, [a, b]);

  const rest: Dyn = useMemo(() => ({ q: 0, tl: 0, ox: 0, oy: 0, r: new Array(N).fill(0), ppx: 0, ppy: 0 }), []);
  const geo = useSharedValue<Geo>(useMemo(() => buildGeo(rest, base.bx, base.by, a, b, cx, cy), [rest, base, a, b, cx, cy]));

  // Dynamic state (written by the frame loop; the touch handlers only set the targets).
  const r = useSharedValue<number[]>(rest.r);
  const v = useSharedValue<number[]>(rest.r);
  const q = useSharedValue(0);
  const qv = useSharedValue(0);
  const tl = useSharedValue(0);
  const tlv = useSharedValue(0);
  const ox = useSharedValue(0);
  const oxv = useSharedValue(0);
  const oy = useSharedValue(0);
  const oyv = useSharedValue(0);
  const ppx = useSharedValue(0);
  const ppy = useSharedValue(0);
  const tx = useSharedValue(0); // finger target, relative to the centre
  const ty = useSharedValue(0);
  const pressed = useSharedValue(0);
  const restDone = useSharedValue(0);
  const amt = useSharedValue(0); // how deep the press is, for the dimple and label

  useFrameCallback((info) => {
    "worklet";
    const dtFull = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (dtFull <= 0) return;
    const down = pressed.value === 1;

    let e = Math.abs(q.value) + Math.abs(qv.value) * 0.05 + Math.abs(tl.value) + Math.abs(tlv.value) * 0.05;
    e += Math.abs(ox.value) + Math.abs(oy.value) + Math.abs(oxv.value) * 0.05 + Math.abs(oyv.value) * 0.05;
    const rr0 = r.value;
    const vv0 = v.value;
    for (let i = 0; i < N; i++) e += Math.abs(rr0[i]) + Math.abs(vv0[i]) * 0.05;
    if (!down && e < 0.004) {
      if (restDone.value === 1) return;
      restDone.value = 1;
      q.value = 0;
      qv.value = 0;
      tl.value = 0;
      tlv.value = 0;
      ox.value = 0;
      oy.value = 0;
      oxv.value = 0;
      oyv.value = 0;
      amt.value = 0;
      const z = new Array(N).fill(0);
      r.value = z;
      v.value = z;
      geo.value = buildGeo({ q: 0, tl: 0, ox: 0, oy: 0, r: z, ppx: ppx.value, ppy: ppy.value }, base.bx, base.by, a, b, cx, cy);
      return;
    }
    restDone.value = 0;

    // The dent follows the finger.
    if (down) {
      const k = Math.min(1, dtFull * 22);
      ppx.value += (tx.value - ppx.value) * k;
      ppy.value += (ty.value - ppy.value) * k;
    }
    const px = ppx.value;
    const py = ppy.value;
    const sigma = b * 1.05;
    const depth = b * 0.5;

    const sub = Math.max(1, Math.ceil(dtFull / 0.006));
    const dt = dtFull / sub;
    let rr = rr0;
    let vv = vv0;
    let qq = q.value;
    let qqv = qv.value;
    let tt = tl.value;
    let ttv = tlv.value;
    let oxx = ox.value;
    let oxxv = oxv.value;
    let oyy = oy.value;
    let oyyv = oyv.value;
    const qt = down ? 0.21 : 0;
    const tlt = down ? -0.2 * Math.max(-1, Math.min(1, px / a)) : 0;
    const oxt = down ? px * 0.07 : 0;
    const oyt = down ? py * 0.05 : 0;
    for (let s = 0; s < sub; s++) {
      const nr: number[] = new Array(N);
      const nv: number[] = new Array(N);
      for (let i = 0; i < N; i++) {
        const dx = base.bx[i] - px;
        const dy = base.by[i] - py;
        const w = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
        const target = down ? depth * w : 0;
        const lft = rr[(i + N - 1) % N];
        const rgt = rr[(i + 1) % N];
        const acc = 230 * (target - rr[i]) - 8.2 * vv[i] + 520 * (lft + rgt - 2 * rr[i]);
        nv[i] = vv[i] + acc * dt;
        nr[i] = rr[i] + nv[i] * dt;
      }
      rr = nr;
      vv = nv;
      qqv += (290 * (qt - qq) - 10 * qqv) * dt;
      qq += qqv * dt;
      ttv += (250 * (tlt - tt) - 8.5 * ttv) * dt;
      tt += ttv * dt;
      oxxv += (240 * (oxt - oxx) - 11 * oxxv) * dt;
      oxx += oxxv * dt;
      oyyv += (240 * (oyt - oyy) - 11 * oyyv) * dt;
      oyy += oyyv * dt;
    }
    r.value = rr;
    v.value = vv;
    q.value = qq;
    qv.value = qqv;
    tl.value = tt;
    tlv.value = ttv;
    ox.value = oxx;
    oxv.value = oxxv;
    oy.value = oyy;
    oyv.value = oyyv;
    amt.value += ((down ? 1 : 0) - amt.value) * Math.min(1, dtFull * 14);
    geo.value = buildGeo({ q: qq, tl: tt, ox: oxx, oy: oyy, r: rr, ppx: px, ppy: py }, base.bx, base.by, a, b, cx, cy);
  });

  const bodyPath = useDerivedValue(() => closedPath(geo.value.body));
  const hlPath = useDerivedValue(() => closedPath(geo.value.hl));
  const shadowTf = useDerivedValue(() => [{ translateY: Math.max(2, 11 - q.value * 28) }, { scaleX: 1 + q.value * 0.3 }]);
  const shadowOp = useDerivedValue(() => 0.42 - Math.min(0.2, Math.max(0, q.value)) * 0.5);
  const dimpleOp = useDerivedValue(() => amt.value);
  const dimpleC = useDerivedValue(() => vec(cx + ppx.value + ox.value, cy + ppy.value + oy.value));
  const hlOp = useDerivedValue(() => 0.95 - Math.min(0.5, Math.max(0, q.value) * 2.2));

  const labelStyle = useAnimatedStyle(() => {
    const sx = 1 + q.value * 0.62;
    return {
      transform: [
        { translateX: ox.value + ppx.value * amt.value * 0.04 },
        { translateY: oy.value },
        { scaleX: sx },
        { scaleY: (1 / sx) * (1 - amt.value * 0.03) },
        { rotate: `${tl.value * -7}deg` },
      ],
    };
  });

  // Touch.
  const root = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef({ x: 0, y: 0 });
  const g = useRef({ active: false });
  const measure = useCallback(() => {
    root.current?.measureInWindow((x, y) => {
      origin.current = { x, y };
    });
  }, []);
  const local = (e: GestureResponderEvent) => {
    const p = pt(e);
    return { x: p.x - origin.current.x - cx, y: p.y - origin.current.y - cy };
  };
  const clampPt = (lx: number, ly: number) => ({
    x: Math.max(-a * 0.92, Math.min(a * 0.92, lx)),
    y: Math.max(-b * 0.9, Math.min(b * 0.9, ly)),
  });
  const onStart = (e: GestureResponderEvent) => {
    measure();
    const l = local(e);
    if (Math.abs(l.x) > a + 10 || Math.abs(l.y) > b + 10) return;
    g.current.active = true;
    const c = clampPt(l.x, l.y);
    if (pressed.value === 0) {
      ppx.value = c.x;
      ppy.value = c.y;
    }
    tx.value = c.x;
    ty.value = c.y;
    pressed.value = 1;
    restDone.value = 0;
    qv.value += 1.6;
  };
  const onMove = (e: GestureResponderEvent) => {
    if (!g.current.active) return;
    const l = local(e);
    if (Math.abs(l.x) > a + 36 || Math.abs(l.y) > b + 36) {
      g.current.active = false;
      pressed.value = 0;
      qv.value -= 1.2;
      return;
    }
    const c = clampPt(l.x, l.y);
    tx.value = c.x;
    ty.value = c.y;
  };
  const onEnd = (e: GestureResponderEvent) => {
    if (!g.current.active) return;
    g.current.active = false;
    pressed.value = 0;
    qv.value -= 2.2; // the pop: it overshoots into a stretch
    const l = local(e);
    if (e.type !== "touchcancel" && Math.abs(l.x) <= a + 10 && Math.abs(l.y) <= b + 10) onPress?.();
  };

  const flat = StyleSheet.flatten([{ width: CW, height: CH }, style]) as ViewStyle;
  const light = mix(color, "#ffffff", 0.34);
  const mid = mix(color, "#ffffff", 0.08);
  const dark = mix(color, "#000000", 0.32);
  const rim = mix(color, "#000000", 0.5);
  const fontFamily = Platform.select({ ios: "Avenir Next", android: "sans-serif-medium", default: "system-ui, sans-serif" });

  return (
    <View
      ref={root}
      style={flat}
      onLayout={measure}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* contact shadow */}
        <Group transform={shadowTf} origin={vec(cx, cy)} opacity={shadowOp}>
          <Path path={bodyPath} color="#000000">
            <Blur blur={size * 0.16} />
          </Path>
        </Group>
        {/* the jelly */}
        <Path path={bodyPath}>
          <LinearGradient start={vec(0, cy - b)} end={vec(0, cy + b)} colors={[light, mid, color, dark]} positions={[0, 0.28, 0.62, 1]} />
        </Path>
        {/* light bleeding through the thick bottom */}
        <Path path={bodyPath}>
          <LinearGradient start={vec(0, cy - b)} end={vec(0, cy + b)} colors={["rgba(255,255,255,0)", "rgba(255,255,255,0)", "rgba(255,255,255,0.28)"]} positions={[0, 0.66, 1]} />
        </Path>
        {/* the dent: the skin goes dark and tight around the finger */}
        <Group clip={bodyPath} opacity={dimpleOp}>
          <Path path={bodyPath}>
            <RadialGradient c={dimpleC} r={size * 0.95} colors={["rgba(0,0,0,0.34)", "rgba(0,0,0,0.12)", "rgba(0,0,0,0)"]} positions={[0, 0.5, 1]} />
          </Path>
        </Group>
        <Path path={bodyPath} style="stroke" strokeWidth={1.6} color={rim} opacity={0.55} />
        {/* gloss */}
        <Group opacity={hlOp}>
          <Path path={hlPath}>
            <LinearGradient start={vec(0, cy - b)} end={vec(0, cy - b * 0.1)} colors={["rgba(255,255,255,0.8)", "rgba(255,255,255,0.08)"]} />
          </Path>
        </Group>
      </Canvas>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, labelStyle]}>
        <Animated.Text
          numberOfLines={1}
          style={{
            color: labelColor,
            fontSize: size * 0.34,
            fontWeight: "800",
            letterSpacing: 0.3,
            fontFamily,
            textShadowColor: "rgba(0,0,0,0.28)",
            textShadowOffset: { width: 0, height: 1.5 },
            textShadowRadius: 3,
          }}
        >
          {label}
        </Animated.Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
});
