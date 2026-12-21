import { useMemo, useState } from "react";
import { StyleSheet, View, type DimensionValue, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, Fill, Group, Points, RadialGradient, RoundedRect, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";

/**
 * ShimmerFlashlight — a loading placeholder that sits in the dark while a soft
 * flashlight beam wanders over it on a lazy Lissajous path, revealing the
 * faint structure of the block (an avatar and a few lines) as it passes, with
 * dust motes drifting in the light. Touch it and the beam follows your finger
 * and burns brighter.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type ShimmerFlashlightProps = {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  /** The dark colour of the block (6-digit hex). */
  baseColor?: string;
  /** Colour of the light (6-digit hex). */
  lightColor?: string;
  /** Beam radius in px. Defaults to a share of the block's size. */
  beamSize?: number;
  /** Number of dust motes floating in the beam. */
  motes?: number;
  /** Seconds for the beam to wander one lap of its path. */
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgba(hex: string, a: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
function mix(a: string, b: string, t: number) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return `rgb(${Math.round(x[0] + (y[0] - x[0]) * t)},${Math.round(x[1] + (y[1] - x[1]) * t)},${Math.round(x[2] + (y[2] - x[2]) * t)})`;
}

type Bar = { x: number; y: number; w: number; h: number; r: number };

function layoutBars(w: number, h: number): { bars: Bar[]; circle: { cx: number; cy: number; r: number } | null } {
  const pad = Math.min(14, h * 0.2);
  if (h >= 70) {
    const d = Math.min(h - pad * 2, 52);
    const r = d / 2;
    const tx = pad + d + 12;
    const tw = Math.max(20, w - tx - pad);
    const lh = Math.max(6, Math.min(10, h * 0.09));
    const gap = lh * 1.1;
    const total = lh * 3 + gap * 2;
    const y0 = Math.max(pad, (h - total) / 2);
    return {
      circle: { cx: pad + r, cy: pad + r, r },
      bars: [
        { x: tx, y: y0, w: tw * 0.9, h: lh, r: lh / 2 },
        { x: tx, y: y0 + lh + gap, w: tw, h: lh, r: lh / 2 },
        { x: tx, y: y0 + (lh + gap) * 2, w: tw * 0.55, h: lh, r: lh / 2 },
      ],
    };
  }
  const lh = Math.max(4, h - pad * 2);
  return { circle: null, bars: [{ x: pad, y: (h - lh) / 2, w: Math.max(10, w - pad * 2), h: lh, r: lh / 2 }] };
}

export function ShimmerFlashlight({
  width = "100%",
  height = 120,
  borderRadius = 14,
  baseColor = "#151823",
  lightColor = "#cfe3ff",
  beamSize,
  motes = 16,
  duration = 14,
  style,
}: ShimmerFlashlightProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });

  const tNow = useSharedValue(0);
  const bx = useSharedValue(0);
  const by = useSharedValue(0);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const touching = useSharedValue(0);
  const bright = useSharedValue(0);
  const bw = box.w;
  const bh = box.h;
  const boxW = useSharedValue(0);
  const boxH = useSharedValue(0);

  const R = beamSize ?? Math.max(48, Math.min(130, Math.max(bw * 0.38, bh * 1.0)));

  const layout = useMemo(() => layoutBars(bw, bh), [bw, bh]);
  const structure = mix(baseColor, "#9db2d8", 0.6);

  const moteSeed = useMemo(
    () => Array.from({ length: motes }, (_, i) => ({
      x: (Math.sin(i * 12.9898) * 43758.5453) % 1,
      y: (Math.sin(i * 78.233) * 12345.6789) % 1,
      a: 0.4 + ((i * 37) % 10) / 10,
      p: i * 1.7,
      v: 0.012 + ((i * 13) % 7) * 0.006,
    })),
    [motes],
  );

  useFrameCallback((info) => {
    "worklet";
    const bw = boxW.value;
    const bh = boxH.value;
    if (bw <= 0) return;
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    tNow.value += dt;
    const t = tNow.value;
    const k = (Math.PI * 2) / duration;
    if (touching.value > 0.5) {
      bx.value += (tx.value - bx.value) * Math.min(1, dt * 14);
      by.value += (ty.value - by.value) * Math.min(1, dt * 14);
    } else {
      // Lazy Lissajous: it eases toward the path rather than snapping to it.
      const px = bw / 2 + bw * 0.42 * Math.sin(t * k * 2 + 0.6);
      const py = bh / 2 + bh * 0.4 * Math.sin(t * k * 3 + 1.9);
      bx.value += (px - bx.value) * Math.min(1, dt * 5);
      by.value += (py - by.value) * Math.min(1, dt * 5);
    }
    bright.value += (touching.value - bright.value) * Math.min(1, dt * 6);
  });

  const center = useDerivedValue(() => vec(bx.value, by.value));
  const radius = useDerivedValue(() => R * (1 + 0.28 * bright.value) * (1 + 0.025 * Math.sin(tNow.value * 2.3)));
  const maskOpacity = useDerivedValue(() => 1 - 0.28 * bright.value);
  const glowOpacity = useDerivedValue(() => 0.5 + 0.5 * bright.value);

  const dust = useDerivedValue(() => {
    const out: { x: number; y: number }[] = [];
    const t = tNow.value;
    const r = radius.value * 0.9;
    const bw = boxW.value;
    const bh = boxH.value;
    for (let i = 0; i < moteSeed.length; i++) {
      const m = moteSeed[i];
      const x0 = ((m.x % 1) + 1) % 1;
      const y0 = ((m.y % 1) + 1) % 1;
      const x = (x0 * bw + Math.sin(t * 0.6 * m.a + m.p) * bw * 0.04 + bw * 10) % bw;
      const y = (((y0 - t * m.v) % 1) + 1) % 1 * bh;
      const dx = x - bx.value;
      const dy = y - by.value;
      const inside = dx * dx + dy * dy < r * r;
      out.push(inside ? { x, y } : { x: -20, y: -20 });
    }
    return out;
  });

  const onMove = (e: GestureResponderEvent) => {
    const n = e.nativeEvent as unknown as { locationX?: number; locationY?: number; touches?: { locationX?: number; locationY?: number; clientX?: number; clientY?: number }[] };
    const t0 = n.touches?.[0];
    tx.value = n.locationX ?? t0?.locationX ?? 0;
    ty.value = n.locationY ?? t0?.locationY ?? 0;
  };
  const onStart = (e: GestureResponderEvent) => {
    onMove(e);
    touching.value = 1;
  };
  const onEnd = () => {
    touching.value = 0;
  };

  return (
    <View
      style={[{ width, height, borderRadius, backgroundColor: baseColor, overflow: "hidden" }, style]}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        boxW.value = w;
        boxH.value = h;
        setBox({ w, h });
      }}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      {bw > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          {/* The structure that is hiding in the dark. */}
          <Group>
            {layout.circle ? <Circle cx={layout.circle.cx} cy={layout.circle.cy} r={layout.circle.r} color={structure} /> : null}
            {layout.bars.map((b, i) => (
              <RoundedRect key={i} x={b.x} y={b.y} width={b.w} height={b.h} r={b.r} color={structure} />
            ))}
          </Group>
          {/* The darkness, with a hole where the beam is. */}
          <Group opacity={maskOpacity}>
            <Fill>
              <RadialGradient
                c={center}
                r={radius}
                colors={[rgba(baseColor, 0), rgba(baseColor, 0.45), rgba(baseColor, 0.9)]}
                positions={[0, 0.55, 1]}
              />
            </Fill>
          </Group>
          {/* The light itself. */}
          <Group opacity={glowOpacity}>
            <Circle c={center} r={radius}>
              <RadialGradient
                c={center}
                r={radius}
                colors={[rgba(lightColor, 0.5), rgba(lightColor, 0.2), rgba(lightColor, 0)]}
                positions={[0, 0.5, 1]}
              />
            </Circle>
          </Group>
          <Points points={dust} mode="points" color={rgba(lightColor, 0.85)} style="stroke" strokeWidth={1.6} strokeCap="round" />
        </Canvas>
      ) : null}
    </View>
  );
}
