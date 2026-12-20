import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Circle,
  ColorMatrix,
  Group,
  LinearGradient,
  Paint,
  Path,
  RadialGradient,
  RoundedRect,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";

/**
 * LavaLamp — a glass lamp with brass cap and base and glowing wax inside.
 * The wax is a metaball field (blurred circles pushed through an alpha
 * threshold), so blobs bulge toward each other, merge into one mass and pinch
 * apart again. Each blob has its own temperature: it heats at the bottom,
 * rises, cools at the top and sinks. Tap the brass base to switch the heat:
 * cold wax slumps into a puddle, hot wax climbs. Tilt the phone (expo-sensors,
 * loaded lazily in a try/catch) or drag a finger through the glass to stir it.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-sensors (optional, guarded)
 */

export type LavaLampProps = {
  /** Main wax colour. */
  color?: string;
  /** Second wax colour (blobs alternate between the two). */
  secondColor?: string;
  /** Lamp height in px (width follows). */
  height?: number;
  /** Controlled heat. Leave undefined for an uncontrolled lamp that starts on. */
  heated?: boolean;
  /** Called with the new heat state when the base is tapped. */
  onToggle?: (heated: boolean) => void;
  style?: StyleProp<ViewStyle>;
};

const N = 9; // blobs
const STRIDE = 6; // x, y, vx, vy, r, temp
// alpha threshold: soft edge around the blurred field
const GOO = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 22, -9.5];
const PAD = 46;

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & {
    locationX?: number;
    locationY?: number;
    touches?: TouchBits[];
    changedTouches?: TouchBits[];
  };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return {
    px: n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0,
    py: n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0,
    lx: n.locationX ?? 0,
    ly: n.locationY ?? 0,
  };
}

function Blob({ i, out, color }: { i: number; out: SharedValue<number[]>; color: string }) {
  const cx = useDerivedValue(() => out.value[i * 3] ?? -999);
  const cy = useDerivedValue(() => out.value[i * 3 + 1] ?? -999);
  const r = useDerivedValue(() => out.value[i * 3 + 2] ?? 0);
  return <Circle cx={cx} cy={cy} r={r} color={color} />;
}

export function LavaLamp({
  color = "#ff4d2e",
  secondColor = "#ffb020",
  height = 380,
  heated,
  onToggle,
  style,
}: LavaLampProps) {
  const [inner, setInner] = useState(true);
  const isHot = heated ?? inner;
  const Lw = height * 0.44;
  const W = Lw + PAD * 2;
  const H = height + PAD * 2;
  const cx = W / 2;
  const capH = height * 0.09;
  const baseH = height * 0.2;
  const top = PAD;
  const gt = top + capH * 0.85; // glass top
  const gb = top + height - baseH * 0.88; // glass bottom
  const baseTop = top + height - baseH;
  const tw = Lw * 0.2;
  const bw = Lw * 0.4;

  const target = useSharedValue(isHot ? 1 : 0);
  const heat = useSharedValue(isHot ? 1 : 0);
  const press = useSharedValue(0);
  const tilt = useSharedValue(0);
  const impX = useSharedValue(0);
  const impY = useSharedValue(0);
  const fx = useSharedValue(-999); // finger position (stir)
  const fy = useSharedValue(-999);
  const sim = useSharedValue<number[]>([]);
  const out = useSharedValue<number[]>([]);
  const pool = useSharedValue(1);

  useEffect(() => {
    target.value = isHot ? 1 : 0;
  }, [isHot, target]);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    if (dt <= 0) return;
    const t = (info.timestamp ?? 0) / 1000;
    const gh = gb - gt;
    const hwAt = (y: number) => {
      const s = Math.max(0, Math.min(1, (y - gt) / gh));
      return tw + (bw - tw) * Math.pow(s, 0.85);
    };
    // thermal inertia: the lamp takes a few seconds to heat or cool
    const k = target.value > heat.value ? 0.35 : 0.5;
    heat.value += (target.value - heat.value) * Math.min(1, dt * k);
    const hv = heat.value;
    const ix = impX.value;
    const iy = impY.value;
    impX.value = 0;
    impY.value = 0;
    const tl = tilt.value;
    const fX = fx.value;
    const fY = fy.value;
    const baseR = Lw * 0.15;
    const o: number[] = new Array(N * 3);
    sim.modify((s: number[]) => {
      "worklet";
      if (s.length !== N * STRIDE) {
        s.length = 0;
        for (let i = 0; i < N; i++) {
          const f = i / (N - 1);
          const r = baseR * (0.62 + 0.55 * ((i * 37) % 10) / 10);
          s.push(cx + (Math.sin(i * 2.3) * Lw) * 0.18, gb - r - f * gh * 0.8, 0, 0, r, f);
        }
      }
      for (let i = 0; i < N; i++) {
        const b = i * STRIDE;
        let x = s[b];
        let y = s[b + 1];
        let vx = s[b + 2];
        let vy = s[b + 3];
        const r = s[b + 4];
        let T = s[b + 5];
        const depth = Math.max(0, Math.min(1, (y - gt) / gh)); // 0 top .. 1 bottom
        // temperature: the bulb heats the bottom, the top cools the wax
        const gain = hv * 0.75 * Math.pow(depth, 3);
        const loss = (0.32 + (1 - hv) * 0.22) * (1 - depth * 0.55);
        T += dt * (gain * (1 - T) * 2.2 - loss * T * 0.55);
        T = Math.max(0, Math.min(1, T));
        // buoyancy: warm wax floats, cold wax sinks (stronger when hot)
        const lift = (T - 0.42) * gh * (0.5 + hv * 0.9);
        let ax = tl * Lw * 1.6 + Math.sin(t * 0.7 + i * 1.9) * Lw * 0.1 * (0.3 + hv);
        let ay = -lift;
        // blobs pull gently on neighbours so they find each other and merge
        for (let j = 0; j < N; j++) {
          if (j === i) continue;
          const c = j * STRIDE;
          const dx = s[c] - x;
          const dy = s[c + 1] - y;
          const d = Math.sqrt(dx * dx + dy * dy) + 0.001;
          const reach = (r + s[c + 4]) * 2.6;
          if (d < reach) {
            const f = (1 - d / reach) * Lw * 0.55;
            // attract at distance, soften when overlapped so they do not stack
            const w = d > (r + s[c + 4]) * 0.7 ? f : -f * 0.6;
            ax += (dx / d) * w;
            ay += (dy / d) * w * 0.6;
          }
        }
        // finger stir
        if (fX > -900) {
          const dx = x - fX;
          const dy = y - fY;
          const d2 = dx * dx + dy * dy;
          const rr = Lw * 0.5;
          if (d2 < rr * rr) {
            const w = 1 - Math.sqrt(d2) / rr;
            vx += ix * w * 1.4;
            vy += iy * w * 1.4;
          }
        }
        vx += ax * dt;
        vy += ay * dt;
        // viscosity: cold wax is treacle
        const drag = Math.exp(-dt * (2.0 + (1 - hv) * 3.2));
        vx *= drag;
        vy *= drag;
        x += vx * dt;
        y += vy * dt;
        // glass walls
        const hw = hwAt(y) - r * 0.55;
        const lo = cx - hw;
        const hi = cx + hw;
        if (x < lo) {
          x = lo;
          vx = Math.abs(vx) * 0.3;
        } else if (x > hi) {
          x = hi;
          vx = -Math.abs(vx) * 0.3;
        }
        const yMin = gt + r * 0.9;
        const yMax = gb - r * 0.55;
        if (y < yMin) {
          y = yMin;
          vy = Math.abs(vy) * 0.2;
          T = Math.max(0, T - dt * 0.5);
        } else if (y > yMax) {
          y = yMax;
          vy = -Math.abs(vy) * 0.15;
        }
        s[b] = x;
        s[b + 1] = y;
        s[b + 2] = vx;
        s[b + 3] = vy;
        s[b + 5] = T;
        const breathe = 1 + 0.1 * Math.sin(t * 1.3 + i * 2.1) + Math.min(0.2, Math.abs(vy) / (gh * 3));
        o[i * 3] = x;
        o[i * 3 + 1] = y;
        o[i * 3 + 2] = r * breathe;
      }
      return s;
    });
    out.value = o;
    // the puddle at the bottom grows when the wax has cooled
    pool.value = 0.75 + (1 - hv) * 0.55;
  });

  // tilt
  useEffect(() => {
    let sub: { remove: () => void } | undefined;
    let live = true;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Acc = require("expo-sensors")?.Accelerometer;
      if (Acc) {
        Promise.resolve(Acc.isAvailableAsync())
          .then((ok: boolean) => {
            if (!live || !ok) return;
            Acc.setUpdateInterval(50);
            sub = Acc.addListener(({ x }: { x: number }) => {
              const v = Math.max(-1, Math.min(1, x));
              tilt.value = Math.abs(v) < 0.06 ? 0 : v;
            });
          })
          .catch(() => {});
      }
    } catch {
      // no motion sensor here: dragging still stirs the wax
    }
    return () => {
      live = false;
      try {
        sub?.remove();
      } catch {
        // ignore
      }
      tilt.value = 0;
    };
  }, [tilt]);

  const g = useRef({ px: 0, py: 0, moved: 0, onBase: false });
  const onStart = (e: GestureResponderEvent) => {
    const p = pt(e);
    const d = g.current;
    d.px = p.px;
    d.py = p.py;
    d.moved = 0;
    d.onBase = p.ly > baseTop - 4;
    if (d.onBase) {
      press.value = withSpring(1, { damping: 14, stiffness: 300 });
    } else {
      fx.value = p.lx;
      fy.value = p.ly;
    }
  };
  const onMove = (e: GestureResponderEvent) => {
    const p = pt(e);
    const d = g.current;
    const dx = p.px - d.px;
    const dy = p.py - d.py;
    d.px = p.px;
    d.py = p.py;
    d.moved += Math.abs(dx) + Math.abs(dy);
    if (!d.onBase) {
      fx.value = p.lx;
      fy.value = p.ly;
      impX.value += dx * 6;
      impY.value += dy * 6;
    }
  };
  const onEnd = () => {
    const d = g.current;
    fx.value = -999;
    fy.value = -999;
    if (d.onBase) {
      press.value = withSpring(0, { damping: 9, stiffness: 260 });
      if (d.moved < 12) {
        const next = !isHot;
        if (heated === undefined) setInner(next);
        onToggle?.(next);
      }
    }
    d.onBase = false;
  };

  // ---- static artwork ---------------------------------------------------
  const art = useMemo(() => {
    const hw = (y: number) => {
      const s = Math.max(0, Math.min(1, (y - gt) / (gb - gt)));
      return tw + (bw - tw) * Math.pow(s, 0.85);
    };
    const glass = Skia.PathBuilder.Make();
    const steps = 28;
    // rounded top (a half ellipse) down both sides, rounded bottom corners
    const topR = tw;
    glass.moveTo(cx - tw, gt + topR * 0.5);
    for (let k = 0; k <= 10; k++) {
      const a = Math.PI + (k / 10) * Math.PI;
      glass.lineTo(cx + Math.cos(a) * tw, gt + topR * 0.5 + Math.sin(a) * topR * 0.5);
    }
    for (let k = 1; k <= steps; k++) {
      const y = gt + topR * 0.5 + ((gb - gt - topR * 0.5) * k) / steps;
      glass.lineTo(cx + hw(y), y);
    }
    for (let k = steps; k >= 0; k--) {
      const y = gt + topR * 0.5 + ((gb - gt - topR * 0.5) * k) / steps;
      glass.lineTo(cx - hw(y), y);
    }
    glass.close();

    const cap = Skia.PathBuilder.Make();
    const cw = tw * 1.25;
    cap.moveTo(cx - cw, gt + 2);
    cap.lineTo(cx - cw * 0.55, top + capH * 0.18);
    cap.lineTo(cx - cw * 0.2, top);
    cap.lineTo(cx + cw * 0.2, top);
    cap.lineTo(cx + cw * 0.55, top + capH * 0.18);
    cap.lineTo(cx + cw, gt + 2);
    cap.close();

    const base = Skia.PathBuilder.Make();
    const bt = bw * 1.04;
    const bb = bw * 1.55;
    base.moveTo(cx - bt, baseTop);
    base.lineTo(cx + bt, baseTop);
    base.lineTo(cx + bb * 0.96, baseTop + baseH * 0.62);
    base.lineTo(cx + bb, top + height);
    base.lineTo(cx - bb, top + height);
    base.lineTo(cx - bb * 0.96, baseTop + baseH * 0.62);
    base.close();
    return { glass: glass.build(), cap: cap.build(), base: base.build(), bb, bt };
  }, [cx, gt, gb, tw, bw, top, capH, baseTop, baseH, height]);

  const baseTf = useDerivedValue(() => [{ translateY: press.value * 2.5 }]);
  const glowOp = useDerivedValue(() => 0.12 + heat.value * 0.88);
  const ledOp = useDerivedValue(() => 0.25 + heat.value * 0.75);
  const baseR0 = Lw * 0.15;
  const poolRy = useDerivedValue(() => baseR0 * pool.value);
  const coldDim = useDerivedValue(() => (1 - heat.value) * 0.55);
  const glowR = Lw * 1.35;

  const flat = StyleSheet.flatten([{ width: W, height: H }, style]) as ViewStyle;
  return (
    <View style={flat} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* room glow */}
        <Group opacity={glowOp}>
          <Circle cx={cx} cy={(gt + gb) / 2 + (gb - gt) * 0.1} r={glowR}>
            <RadialGradient
              c={vec(cx, (gt + gb) / 2 + (gb - gt) * 0.1)}
              r={glowR}
              colors={[color + "55", color + "22", color + "00"]}
              positions={[0, 0.55, 1]}
            />
          </Circle>
        </Group>

        {/* glass body */}
        <Path path={art.glass}>
          <LinearGradient
            start={vec(cx - bw, 0)}
            end={vec(cx + bw, 0)}
            colors={["rgba(255,255,255,0.10)", "rgba(255,255,255,0.03)", "rgba(0,0,0,0.25)"]}
          />
        </Path>

        {/* wax, clipped to the glass */}
        <Group clip={art.glass}>
          <Group opacity={glowOp}>
            <Path path={art.glass}>
              <LinearGradient
                start={vec(0, gt)}
                end={vec(0, gb)}
                colors={[secondColor + "22", color + "40"]}
              />
            </Path>
          </Group>
          <Group
            layer={
              <Paint>
                <Blur blur={Lw * 0.075} />
                <ColorMatrix matrix={GOO} />
              </Paint>
            }
          >
            {/* the puddle that the blobs melt out of and back into */}
            <Circle cx={cx - bw * 0.45} cy={gb + baseR0 * 0.15} r={poolRy} color={color} />
            <Circle cx={cx} cy={gb + baseR0 * 0.05} r={poolRy} color={secondColor} />
            <Circle cx={cx + bw * 0.45} cy={gb + baseR0 * 0.15} r={poolRy} color={color} />
            {Array.from({ length: N }, (_, i) => (
              <Blob key={i} i={i} out={out} color={i % 2 ? secondColor : color} />
            ))}
          </Group>
          {/* dim the wax when the lamp is cold */}
          <Group opacity={coldDim}>
            <Path path={art.glass} color="#09090b" />
          </Group>
        </Group>

        {/* glass highlights and rim */}
        <Path path={art.glass} style="stroke" strokeWidth={1.4} color="rgba(255,255,255,0.28)" />
        <RoundedRect
          x={cx - bw * 0.62}
          y={gt + (gb - gt) * 0.12}
          width={Lw * 0.045}
          height={(gb - gt) * 0.62}
          r={Lw * 0.022}
          color="rgba(255,255,255,0.22)"
        />
        <RoundedRect
          x={cx + bw * 0.48}
          y={gt + (gb - gt) * 0.3}
          width={Lw * 0.02}
          height={(gb - gt) * 0.4}
          r={Lw * 0.01}
          color="rgba(255,255,255,0.1)"
        />

        {/* brass cap */}
        <Path path={art.cap}>
          <LinearGradient
            start={vec(cx - tw * 1.25, 0)}
            end={vec(cx + tw * 1.25, 0)}
            colors={["#6b4a16", "#e8c36a", "#a87a28", "#4d3410"]}
            positions={[0, 0.35, 0.7, 1]}
          />
        </Path>
        <Circle cx={cx} cy={top + 1} r={Lw * 0.03} color="#f3d98a" />

        {/* brass base: presses in when tapped */}
        <Group transform={baseTf}>
          <Path path={art.base}>
            <LinearGradient
              start={vec(cx - art.bb, 0)}
              end={vec(cx + art.bb, 0)}
              colors={["#5a3d12", "#e8c36a", "#b88a30", "#7a5518", "#3f2a0c"]}
              positions={[0, 0.28, 0.55, 0.82, 1]}
            />
          </Path>
          <RoundedRect
            x={cx - art.bt * 1.05}
            y={baseTop - 1}
            width={art.bt * 2.1}
            height={baseH * 0.12}
            r={baseH * 0.05}
            color="rgba(255,236,170,0.45)"
          />
          <Group opacity={ledOp}>
            <Circle cx={cx} cy={baseTop + baseH * 0.55} r={baseH * 0.12} color={color + "55"} />
            <Circle cx={cx} cy={baseTop + baseH * 0.55} r={baseH * 0.055} color="#fff1c8" />
          </Group>
        </Group>
      </Canvas>
    </View>
  );
}
