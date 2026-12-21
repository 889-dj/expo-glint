import { useCallback, useEffect, useMemo, useRef } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Circle, Group, LinearGradient, Path, Points, RadialGradient, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";

/**
 * ThermometerFill — a glass mercury/alcohol thermometer as a progress meter.
 * A red column rises in the tube with a springy meniscus: it overshoots a
 * touch, then the surface wobbles and settles. The bulb glows warmer the
 * hotter it gets, and near the top heat shimmer puffs drift off the tube.
 * Right at the cold end the glass frosts over with white crystalline speckle.
 *
 * Pass `value` (0..1) to control it. Leave it out and it loops hot and cold
 * by itself. With `interactive`, drag anywhere on it to set the level.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type ThermometerFillProps = {
  /** Level 0..1. Leave out to auto-demo (loops cold to hot). */
  value?: number;
  /** Liquid colour. */
  color?: string;
  /** Called with 0..1 while you drag. */
  onChange?: (value: number) => void;
  /** Drag the bulb / liquid to set the value. */
  interactive?: boolean;
  /** Height of the thermometer in px (it is 0.62x as wide). */
  size?: number;
  style?: StyleProp<ViewStyle>;
};

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const r = (i: number) => (Number.isFinite(x[i] + (y[i] - x[i]) * t) ? Math.round(x[i] + (y[i] - x[i]) * t) : 0);
  return `rgb(${r(0)},${r(1)},${r(2)})`;
}
function seeded(n: number) {
  "worklet";
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return { x: n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0, y: n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0 };
}

const PUFFS = 9;

function Puff({ i, clk, steam, cx, top, s }: { i: number; clk: SharedValue<number>; steam: SharedValue<number>; cx: number; top: number; s: number }) {
  const sp = 0.32 + seeded(i + 3) * 0.22;
  const off = seeded(i + 11);
  const prog = useDerivedValue(() => (clk.value * sp + off) % 1);
  const x = useDerivedValue(() => cx + Math.sin(clk.value * 1.7 + i * 1.9) * (3 + prog.value * 9) * s + (seeded(i + 5) - 0.5) * 6 * s);
  const y = useDerivedValue(() => top - 4 * s - prog.value * 42 * s);
  const r = useDerivedValue(() => Math.max(0.5, (1.8 + prog.value * 4.6) * s));
  const o = useDerivedValue(() => Math.max(0, Math.sin(prog.value * Math.PI) * steam.value * 0.55));
  return <Circle cx={x} cy={y} r={r} color="rgba(255,255,255,1)" opacity={o} />;
}

export function ThermometerFill({ value, color = "#ef4444", onChange, interactive = true, size = 340, style }: ThermometerFillProps) {
  const H = Math.max(120, size);
  const s = H / 320;
  const W = 200 * s;
  const cx = W * 0.62;
  const tw = 22 * s; // tube outer width
  const hw = tw / 2;
  const lw = hw - 3.2 * s; // liquid half width
  const bulbR = 31 * s;
  const bulbCy = H - 24 * s - bulbR;
  const tubeTop = 50 * s;
  const yLo = bulbCy - bulbR - 8 * s; // value 0
  const yHi = tubeTop + 30 * s; // value 1

  const lvl = useSharedValue(0);
  const vel = useSharedValue(0);
  const amp = useSharedValue(0);
  const phase = useSharedValue(0);
  const clk = useSharedValue(0);
  const tgt = useSharedValue(0);
  const drag = useSharedValue(0);
  const dragT = useSharedValue(0);
  const ctrl = useSharedValue(value == null ? -1 : Math.max(0, Math.min(1, value)));
  const hold = useSharedValue(0);

  useEffect(() => {
    ctrl.value = value == null || !Number.isFinite(value) ? -1 : Math.max(0, Math.min(1, value));
  }, [value, ctrl]);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    if (dt <= 0) return;
    clk.value += dt;
    let t = tgt.value;
    if (drag.value > 0.5) {
      t = dragT.value;
      hold.value = 2.5;
    } else if (ctrl.value >= 0) {
      t = ctrl.value;
    } else if (hold.value > 0) {
      hold.value -= dt;
    } else {
      t = Math.max(0, Math.min(1, 0.5 + 0.66 * Math.sin(clk.value * 0.42 - 1.7)));
    }
    tgt.value = t;
    // underdamped spring: a small overshoot, then the surface rings
    vel.value += ((t - lvl.value) * 110 - vel.value * 13.5) * dt;
    lvl.value += vel.value * dt;
    if (!Number.isFinite(lvl.value)) {
      lvl.value = t;
      vel.value = 0;
    }
    amp.value = Math.max(amp.value * Math.exp(-dt * 2.4), Math.min(1.2, Math.abs(vel.value) * 1.4));
    phase.value += dt * (13 + amp.value * 6);
  });

  // ---- touch -------------------------------------------------------------
  const rootRef = useRef<{ measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null>(null);
  const g = useRef({ oy: null as number | null, on: false });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const measure = useCallback(() => {
    rootRef.current?.measureInWindow((_x, y) => {
      g.current.oy = y;
    });
  }, []);
  const setFromTouch = (e: GestureResponderEvent) => {
    const { y } = pt(e);
    const oy = g.current.oy;
    const ly = oy == null ? (e.nativeEvent as unknown as { locationY?: number }).locationY ?? 0 : y - oy;
    const v = Math.max(0, Math.min(1, (yLo - ly) / (yLo - yHi)));
    if (!Number.isFinite(v)) return;
    dragT.value = v;
    onChangeRef.current?.(v);
  };
  const onStart = (e: GestureResponderEvent) => {
    if (!interactive) return;
    measure();
    g.current.on = true;
    drag.value = 1;
    setFromTouch(e);
  };
  const onMove = (e: GestureResponderEvent) => {
    if (!interactive || !g.current.on) return;
    setFromTouch(e);
  };
  const onEnd = () => {
    if (!g.current.on) return;
    g.current.on = false;
    drag.value = 0;
  };

  // ---- static geometry ---------------------------------------------------
  const geo = useMemo(() => {
    const ticks = Skia.PathBuilder.Make();
    const x0 = cx - hw - 4 * s;
    for (let i = 0; i <= 100; i += 5) {
      const y = yLo + (yHi - yLo) * (i / 100);
      const len = i % 20 === 0 ? 14 * s : i % 10 === 0 ? 9 * s : 5.5 * s;
      ticks.moveTo(x0, y);
      ticks.lineTo(x0 - len, y);
    }
    const frostPts: { x: number; y: number }[] = [];
    const crystals = Skia.PathBuilder.Make();
    const area = (n: number) => {
      // random point inside the tube or the bulb
      const a = seeded(n * 3.1);
      const b = seeded(n * 5.7 + 1);
      if (a < 0.55) return { x: cx - lw + b * lw * 2, y: tubeTop + 6 * s + seeded(n * 9.3) * (bulbCy - tubeTop - 6 * s) };
      const ang = b * Math.PI * 2;
      const rr = Math.sqrt(seeded(n * 2.3 + 4)) * (bulbR - 3 * s);
      return { x: cx + Math.cos(ang) * rr, y: bulbCy + Math.sin(ang) * rr };
    };
    for (let i = 0; i < 150; i++) frostPts.push(area(i + 1));
    for (let i = 0; i < 30; i++) {
      const p = area(i + 300);
      const L = (2.4 + seeded(i + 7) * 3) * s;
      const rot = seeded(i + 21) * Math.PI;
      for (let k = 0; k < 3; k++) {
        const a = rot + (k * Math.PI) / 3;
        crystals.moveTo(p.x - Math.cos(a) * L, p.y - Math.sin(a) * L);
        crystals.lineTo(p.x + Math.cos(a) * L, p.y + Math.sin(a) * L);
      }
    }
    const tube = Skia.PathBuilder.Make();
    tube.moveTo(cx - hw, tubeTop + hw);
    tube.lineTo(cx - hw, bulbCy);
    tube.close();
    return { ticks: ticks.build(), frostPts, crystals: crystals.build() };
  }, [cx, hw, s, yLo, yHi, lw, tubeTop, bulbCy, bulbR]);

  const liqDark = mix(color, "#000000", 0.38);
  const liqLight = mix(color, "#ffffff", 0.5);

  // ---- derived drawing ---------------------------------------------------
  const liquid = useDerivedValue(() => {
    const v = Math.max(-0.05, Math.min(1.08, lvl.value));
    const ys = Math.min(bulbCy - 4 * s, Math.max(tubeTop + 5 * s, yLo + (yHi - yLo) * v));
    const a = amp.value * 1.7 * s;
    const sw = Math.sin(phase.value) * a;
    const dip = 1.5 * s + amp.value * 1.4 * s;
    const yl = ys + sw * 0.6;
    const yr = ys - sw * 0.6;
    const yc = ys + dip * 2 + Math.sin(phase.value * 1.3) * a * 0.4;
    const b = Skia.PathBuilder.Make();
    b.moveTo(cx - lw, bulbCy);
    b.lineTo(cx - lw, yl);
    b.quadTo(cx, yc, cx + lw, yr);
    b.lineTo(cx + lw, bulbCy);
    b.close();
    return b.build();
  });
  const marker = useDerivedValue(() => {
    const v = Math.max(-0.05, Math.min(1.08, lvl.value));
    const ys = Math.min(bulbCy - 4 * s, Math.max(tubeTop + 5 * s, yLo + (yHi - yLo) * v));
    const x = cx + hw + 4 * s;
    const b = Skia.PathBuilder.Make();
    b.moveTo(x, ys);
    b.lineTo(x + 9 * s, ys - 4.5 * s);
    b.lineTo(x + 9 * s, ys + 4.5 * s);
    b.close();
    return b.build();
  });
  const heat = useDerivedValue(() => Math.max(0, Math.min(1, lvl.value)));
  const glowO = useDerivedValue(() => Math.max(0, Math.min(1, lvl.value * 1.1)) * 0.9);
  const hotO = useDerivedValue(() => Math.pow(Math.max(0, Math.min(1, lvl.value)), 1.3) * 0.38);
  const frostO = useDerivedValue(() => Math.max(0, Math.min(1, (0.24 - lvl.value) / 0.22)));
  const steam = useDerivedValue(() => Math.max(0, Math.min(1, (lvl.value - 0.7) / 0.22)));

  const nums = [0, 20, 40, 60, 80, 100];
  const numX = cx - hw - 4 * s - 14 * s - 4 * s;

  const flat = StyleSheet.flatten([{ width: W, height: H }, style]) as ViewStyle;
  // heat is read via glowO/hotO; keep the reference alive for readers of the source
  void heat;

  return (
    <View
      ref={rootRef as never}
      style={flat}
      onLayout={measure}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* scale plate */}
        <RoundedRect x={1} y={1} width={Math.max(0, W - 2)} height={Math.max(0, H - 2)} r={18 * s} color="#16161c">
          <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={["#23232b", "#121216"]} />
        </RoundedRect>
        <RoundedRect x={1} y={1} width={Math.max(0, W - 2)} height={Math.max(0, H - 2)} r={18 * s} color="rgba(255,255,255,0.09)" style="stroke" strokeWidth={1} />
        <Path path={geo.ticks} color="rgba(255,255,255,0.55)" style="stroke" strokeWidth={Math.max(0.6, 1 * s)} />

        {/* bulb glow */}
        <Group opacity={glowO}>
          <Circle cx={cx} cy={bulbCy} r={bulbR * 2.3} color="rgba(255,120,40,0.6)">
            <RadialGradient c={vec(cx, bulbCy)} r={bulbR * 2.3} colors={["rgba(255,130,40,0.65)", "rgba(255,90,30,0.18)", "rgba(255,90,30,0)"]} positions={[0, 0.5, 1]} />
          </Circle>
        </Group>

        {/* glass, back */}
        <RoundedRect x={cx - hw} y={tubeTop} width={tw} height={Math.max(0, bulbCy - tubeTop)} r={hw} color="rgba(190,225,255,0.10)" />
        <Circle cx={cx} cy={bulbCy} r={bulbR} color="rgba(190,225,255,0.10)" />

        {/* liquid */}
        <Circle cx={cx} cy={bulbCy} r={Math.max(1, bulbR - 3.2 * s)}>
          <RadialGradient c={vec(cx - bulbR * 0.3, bulbCy - bulbR * 0.3)} r={bulbR * 1.3} colors={[liqLight, color, liqDark]} positions={[0, 0.45, 1]} />
        </Circle>
        <Path path={liquid}>
          <LinearGradient start={vec(cx - lw, 0)} end={vec(cx + lw, 0)} colors={[liqDark, color, liqLight, color, liqDark]} positions={[0, 0.3, 0.42, 0.7, 1]} />
        </Path>
        <Circle cx={cx} cy={bulbCy} r={Math.max(1, bulbR - 3.2 * s)} color="#ffb02e" opacity={hotO} />

        {/* frost */}
        <Group opacity={frostO}>
          <RoundedRect x={cx - hw} y={tubeTop} width={tw} height={Math.max(0, bulbCy - tubeTop)} r={hw} color="rgba(235,248,255,0.2)" />
          <Circle cx={cx} cy={bulbCy} r={bulbR} color="rgba(235,248,255,0.2)" />
          <Points points={geo.frostPts} mode="points" color="rgba(255,255,255,0.9)" style="stroke" strokeWidth={Math.max(1, 1.5 * s)} strokeCap="round" />
          <Path path={geo.crystals} color="rgba(255,255,255,0.85)" style="stroke" strokeWidth={Math.max(0.5, 0.8 * s)} strokeCap="round" />
        </Group>

        {/* glass, front: outline and highlights */}
        <RoundedRect x={cx - hw} y={tubeTop} width={tw} height={Math.max(0, bulbCy - tubeTop)} r={hw} color="rgba(220,240,255,0.55)" style="stroke" strokeWidth={Math.max(0.8, 1.4 * s)} />
        <Circle cx={cx} cy={bulbCy} r={bulbR} color="rgba(220,240,255,0.55)" style="stroke" strokeWidth={Math.max(0.8, 1.6 * s)} />
        <RoundedRect x={cx - hw + 2.6 * s} y={tubeTop + 10 * s} width={2.4 * s} height={Math.max(0, bulbCy - tubeTop - 30 * s)} r={1.2 * s} color="rgba(255,255,255,0.4)" />
        <RoundedRect x={cx + hw - 4.6 * s} y={tubeTop + 22 * s} width={1.4 * s} height={Math.max(0, bulbCy - tubeTop - 70 * s)} r={0.7 * s} color="rgba(255,255,255,0.16)" />
        <Group transform={[{ rotate: -0.7 }]} origin={vec(cx - bulbR * 0.45, bulbCy - bulbR * 0.45)}>
          <RoundedRect x={cx - bulbR * 0.45 - 7 * s} y={bulbCy - bulbR * 0.45 - 3 * s} width={14 * s} height={6 * s} r={3 * s} color="rgba(255,255,255,0.4)" />
        </Group>

        {/* level marker */}
        <Path path={marker} color={color} />

        {/* heat shimmer */}
        <Group>
          <Blur blur={2.4} />
          {Array.from({ length: PUFFS }, (_, i) => (
            <Puff key={i} i={i} clk={clk} steam={steam} cx={cx} top={tubeTop} s={s} />
          ))}
        </Group>
      </Canvas>

      {nums.map((n) => {
        const y = yLo + (yHi - yLo) * (n / 100);
        return (
          <Text
            key={n}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: numX - 30 * s,
              width: 30 * s,
              top: y - 6.5 * s,
              textAlign: "right",
              fontSize: 9.5 * s,
              lineHeight: 13 * s,
              color: "rgba(255,255,255,0.65)",
              fontVariant: ["tabular-nums"],
            }}
          >
            {n}
          </Text>
        );
      })}
      <Text pointerEvents="none" style={{ position: "absolute", left: cx - 18 * s, width: 36 * s, top: 14 * s, textAlign: "center", fontSize: 11 * s, color: "rgba(255,255,255,0.5)" }}>
        {"°C"}
      </Text>
    </View>
  );
}
