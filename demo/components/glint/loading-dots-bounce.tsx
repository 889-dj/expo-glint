import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, LinearGradient, Oval, Rect, RadialGradient, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue, type SharedValue } from "react-native-reanimated";

/**
 * LoadingDotsBounce — balls that fall in sequence onto a floor line, squash on
 * impact (flatter and wider, volume kept), spring back up and stretch a little
 * as they fly. A soft elliptical shadow on the floor grows and darkens as each
 * ball comes down, and a tiny puff of dust kicks up at every landing.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type LoadingDotsBounceProps = {
  count?: number;
  /** Ball diameter in px. */
  size?: number;
  gap?: number;
  /** One colour for every ball. Omit to use `colors`. */
  color?: string;
  /** Colours cycled over the balls (used when `color` is not set). */
  colors?: string[];
  /** Seconds for one bounce. */
  duration?: number;
  /** How high they bounce, in ball diameters. */
  height?: number;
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
  return `rgb(${Math.round(x[0] + (y[0] - x[0]) * t)},${Math.round(x[1] + (y[1] - x[1]) * t)},${Math.round(x[2] + (y[2] - x[2]) * t)})`;
}
function rgba(hex: string, a: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

const PALETTE = ["#ff6b6b", "#ffd166", "#4ecdc4", "#6c8cff", "#c77dff"];

const AIR = 0.8; // share of the cycle spent in the air; the rest is contact

type BallProps = {
  i: number;
  count: number;
  clock: SharedValue<number>;
  x: number;
  floorY: number;
  r: number;
  hMax: number;
  period: number;
  color: string;
};

function Ball({ i, count, clock, x, floorY, r, hMax, period, color }: BallProps) {
  // 0..1 position in this ball's own cycle, staggered along the row.
  const cyc = (t: number) => {
    "worklet";
    const u = (t / (period * 1000) - (i / count) * 0.62) % 1;
    return u < 0 ? u + 1 : u;
  };
  // 0 on the floor .. 1 at the apex.
  const hf = useDerivedValue(() => {
    const u = cyc(clock.value);
    if (u >= AIR) return 0;
    const a = u / AIR;
    return 4 * a * (1 - a);
  });
  const squash = useDerivedValue(() => {
    const u = cyc(clock.value);
    if (u < AIR) {
      const a = u / AIR;
      return -0.14 * Math.abs(1 - 2 * a); // stretch with speed
    }
    const c = (u - AIR) / (1 - AIR);
    return 0.42 * Math.sin(c * Math.PI) * (1 - 0.25 * c);
  });
  const tf = useDerivedValue(() => {
    const sy = 1 - squash.value;
    const sx = 1 / sy;
    return [{ translateX: x }, { translateY: floorY - hf.value * hMax }, { scaleX: sx }, { scaleY: sy }, { translateY: -r }];
  });
  const shTf = useDerivedValue(() => {
    const k = 1 - 0.55 * hf.value;
    return [{ translateX: x }, { translateY: floorY + r * 0.1 }, { scaleX: k }, { scaleY: 1 }];
  });
  const shOp = useDerivedValue(() => 0.55 * (1 - 0.8 * hf.value));

  // Dust: kicks out of the landing spot in the beat after impact.
  const dust = useDerivedValue(() => {
    const u = cyc(clock.value);
    const tau = u >= AIR ? (u - AIR) / 0.3 : (u + (1 - AIR)) / 0.3;
    return Math.max(0, Math.min(1, tau));
  });
  const dustOp = useDerivedValue(() => (dust.value >= 1 ? 0 : 0.4 * (1 - dust.value) * Math.min(1, dust.value * 8)));
  const dustL = useDerivedValue(() => [{ translateX: x - r * (0.9 + 1.4 * dust.value) }, { translateY: floorY - r * (0.15 + 0.55 * dust.value) }]);
  const dustR = useDerivedValue(() => [{ translateX: x + r * (0.9 + 1.4 * dust.value) }, { translateY: floorY - r * (0.15 + 0.55 * dust.value) }]);
  const dustS = useDerivedValue(() => [{ scale: 0.5 + 0.9 * dust.value }]);

  const light = mix(color, "#ffffff", 0.55);
  const deep = mix(color, "#000000", 0.35);
  return (
    <>
      <Group transform={shTf} opacity={shOp}>
        <Oval x={-r * 1.1} y={-r * 0.22} width={r * 2.2} height={r * 0.44} color="#000000" />
      </Group>
      <Group opacity={dustOp}>
        <Group transform={dustL}>
          <Group transform={dustS}>
            <Circle cx={0} cy={0} r={r * 0.28} color="#d8d8e2" />
          </Group>
        </Group>
        <Group transform={dustR}>
          <Group transform={dustS}>
            <Circle cx={0} cy={0} r={r * 0.24} color="#d8d8e2" />
          </Group>
        </Group>
      </Group>
      <Group transform={tf}>
        <Circle cx={0} cy={0} r={r}>
          <RadialGradient c={vec(-r * 0.3, -r * 0.35)} r={r * 1.5} colors={[light, color, deep]} positions={[0, 0.5, 1]} />
        </Circle>
        <Oval x={-r * 0.6} y={-r * 0.68} width={r * 0.55} height={r * 0.32} color={rgba("#ffffff", 0.7)} />
      </Group>
    </>
  );
}

export function LoadingDotsBounce({
  count = 3,
  size = 18,
  gap = 14,
  color,
  colors = PALETTE,
  duration = 1.1,
  height = 2.2,
  style,
}: LoadingDotsBounceProps) {
  const clock = useClock();
  const r = size / 2;
  const hMax = size * height;
  const pad = r * 2.2;
  const W = count * size + (count - 1) * gap + pad * 2;
  const H = hMax + size + r * 1.2;
  const floorY = hMax + size + r * 0.4;
  const pal = colors.length > 0 ? colors : PALETTE;

  return (
    <View style={[{ width: W, height: H }, style]} accessibilityRole="progressbar">
      <Canvas style={StyleSheet.flatten([StyleSheet.absoluteFill])} pointerEvents="none">
        <Rect x={pad * 0.3} y={floorY} width={W - pad * 0.6} height={1.5}>
          <LinearGradient start={vec(0, 0)} end={vec(W, 0)} colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.35)", "rgba(255,255,255,0)"]} />
        </Rect>
        {Array.from({ length: count }, (_, i) => (
          <Ball
            key={i}
            i={i}
            count={count}
            clock={clock}
            x={pad + r + i * (size + gap)}
            floorY={floorY}
            r={r}
            hMax={hMax}
            period={duration}
            color={color ?? pal[i % pal.length]}
          />
        ))}
      </Canvas>
    </View>
  );
}
