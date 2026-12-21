import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Group, LinearGradient, Path, Points, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";

/**
 * LoadingDotsSand — a compact loader of sand grains. They pour from a narrow
 * gap at the top, fall under gravity and heap into a growing cone on a small
 * ledge. When the cone gets too steep it slumps: the sand liquefies, runs off
 * both sides of the ledge, and the pour starts a new heap.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type LoadingDotsSandProps = {
  /** Intensity: roughly how many grains are in the air at once. */
  count?: number;
  /** Width of the loader in px (height is 7/6 of it). */
  size?: number;
  /** Sand colours (three shades work best); grains vary in size too. */
  colors?: string[];
  /** Colour of the hopper and the ledge. */
  stoneColor?: string;
  style?: StyleProp<ViewStyle>;
};

const NB = 24; // columns in the heap
const FIELDS = 6; // x, y, vx, vy, class, alive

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

const SAND = ["#f0d28f", "#e2b565", "#cf9a4a"];

export function LoadingDotsSand({ count = 26, size = 60, colors = SAND, stoneColor = "#5b5f6e", style }: LoadingDotsSandProps) {
  const s = size / 60;
  const W = size;
  const H = size * (70 / 60);
  const LW = 30 * s;
  const LX = (W - LW) / 2;
  const Ly = H - 9 * s;
  const bw = LW / NB;
  const gapW = 3.4 * s;
  const CAP = Math.round(count * 2 + 40);
  const dh = 0.45 * s;
  const pal = colors.length >= 3 ? colors : [...colors, ...SAND].slice(0, 3);

  const grains = useSharedValue<number[]>(new Array(CAP * FIELDS).fill(0));
  const heap = useSharedValue<number[]>(new Array(NB).fill(0));
  // [spawnAcc, spillAcc, collapsing]
  const misc = useSharedValue<number[]>([0, 0, 0]);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.033);
    if (dt <= 0) return;
    const G = grains.value.slice();
    const Hh = heap.value.slice();
    const M = misc.value.slice();
    const g = 520 * s;

    const spawn = (x: number, y: number, vx: number, vy: number) => {
      for (let k = 0; k < CAP; k++) {
        if (G[k * FIELDS + 5] < 0.5) {
          G[k * FIELDS] = x;
          G[k * FIELDS + 1] = y;
          G[k * FIELDS + 2] = vx;
          G[k * FIELDS + 3] = vy;
          G[k * FIELDS + 4] = Math.floor(Math.random() * 3);
          G[k * FIELDS + 5] = 1;
          return;
        }
      }
    };

    // The pour.
    M[0] += (count / 0.75) * dt * (M[2] > 0.5 ? 0.35 : 1);
    while (M[0] >= 1) {
      M[0] -= 1;
      spawn(W / 2 + (Math.random() - 0.5) * gapW * 0.9, 9 * s, (Math.random() - 0.5) * 7 * s, 25 * s + Math.random() * 20 * s);
    }

    // Grains in flight.
    for (let k = 0; k < CAP; k++) {
      const o = k * FIELDS;
      if (G[o + 5] < 0.5) continue;
      G[o + 3] += g * dt;
      G[o] += G[o + 2] * dt;
      G[o + 1] += G[o + 3] * dt;
      const x = G[o];
      const y = G[o + 1];
      if (y > H + 6 * s || x < -6 * s || x > W + 6 * s) {
        G[o + 5] = 0;
        continue;
      }
      if (x >= LX && x <= LX + LW) {
        const b = Math.max(0, Math.min(NB - 1, Math.floor((x - LX) / bw)));
        if (y >= Ly - Hh[b] - 0.6 * s) {
          // landed: lands a little to the side if it hit a point
          Hh[b] += dh;
          G[o + 5] = 0;
        }
      }
    }

    // The heap relaxes toward its angle of repose, or runs when it slumps.
    let peak = 0;
    for (let b = 0; b < NB; b++) if (Hh[b] > peak) peak = Hh[b];
    if (M[2] < 0.5 && peak > 8.2 * s) M[2] = 1;
    if (M[2] > 0.5 && peak < 0.5 * s) M[2] = 0;
    const slumping = M[2] > 0.5;
    const maxd = (slumping ? 0.12 : 0.85) * s;
    const rate = slumping ? 0.4 : 0.5;
    for (let sweep = 0; sweep < 3; sweep++) {
      for (let b = 0; b < NB - 1; b++) {
        const d = Hh[b] - Hh[b + 1];
        if (d > maxd) {
          const m = (d - maxd) * rate;
          Hh[b] -= m;
          Hh[b + 1] += m;
        } else if (d < -maxd) {
          const m = (-d - maxd) * rate;
          Hh[b] += m;
          Hh[b + 1] -= m;
        }
      }
    }
    // Edges: what sits past the lip goes over.
    const keep = slumping ? 0 : 0.5 * s;
    for (let side = 0; side < 2; side++) {
      const b = side === 0 ? 0 : NB - 1;
      if (Hh[b] > keep) {
        const f = (Hh[b] - keep) * (slumping ? 0.5 : 0.35);
        Hh[b] -= f;
        M[1] += f;
        while (M[1] >= dh) {
          M[1] -= dh;
          const dir = side === 0 ? -1 : 1;
          spawn(side === 0 ? LX + 0.3 * s : LX + LW - 0.3 * s, Ly - 1.2 * s, dir * (6 + Math.random() * 26) * s, 0);
        }
      }
    }

    grains.value = G;
    heap.value = Hh;
    misc.value = M;
  });

  const pileFill = useDerivedValue(() => {
    const Hh = heap.value;
    const b = Skia.PathBuilder.Make();
    b.moveTo(LX, Ly + 0.5);
    b.lineTo(LX, Ly - Hh[0] * 0.5);
    for (let i = 0; i < NB; i++) b.lineTo(LX + (i + 0.5) * bw, Ly - Hh[i]);
    b.lineTo(LX + LW, Ly - Hh[NB - 1] * 0.5);
    b.lineTo(LX + LW, Ly + 0.5);
    b.close();
    return b.build();
  });
  const pileTop = useDerivedValue(() => {
    const Hh = heap.value;
    const b = Skia.PathBuilder.Make();
    b.moveTo(LX, Ly - Hh[0] * 0.5);
    for (let i = 0; i < NB; i++) b.lineTo(LX + (i + 0.5) * bw, Ly - Hh[i]);
    b.lineTo(LX + LW, Ly - Hh[NB - 1] * 0.5);
    return b.build();
  });

  const p0 = useDerivedValue(() => {
    const out: { x: number; y: number }[] = [];
    const G = grains.value;
    for (let k = 0; k < CAP; k++) {
      const o = k * FIELDS;
      if (G[o + 5] > 0.5 && G[o + 4] === 0) out.push({ x: G[o], y: G[o + 1] });
    }
    return out;
  });
  const p1 = useDerivedValue(() => {
    const out: { x: number; y: number }[] = [];
    const G = grains.value;
    for (let k = 0; k < CAP; k++) {
      const o = k * FIELDS;
      if (G[o + 5] > 0.5 && G[o + 4] === 1) out.push({ x: G[o], y: G[o + 1] });
    }
    return out;
  });
  const p2 = useDerivedValue(() => {
    const out: { x: number; y: number }[] = [];
    const G = grains.value;
    for (let k = 0; k < CAP; k++) {
      const o = k * FIELDS;
      if (G[o + 5] > 0.5 && G[o + 4] === 2) out.push({ x: G[o], y: G[o + 1] });
    }
    return out;
  });

  const stoneHi = mix(stoneColor, "#ffffff", 0.25);
  const stoneLo = mix(stoneColor, "#000000", 0.3);

  return (
    <View style={[{ width: W, height: H }, style]} accessibilityRole="progressbar">
      <Canvas style={StyleSheet.flatten([StyleSheet.absoluteFill])} pointerEvents="none">
        {/* hopper: two slanted walls leaving a narrow gap */}
        <Path
          path={Skia.PathBuilder.Make()
            .moveTo(7 * s, 2.5 * s)
            .lineTo(W / 2 - gapW / 2, 10 * s)
            .build()}
          style="stroke"
          strokeWidth={3.2 * s}
          strokeCap="round"
          color={stoneColor}
        />
        <Path
          path={Skia.PathBuilder.Make()
            .moveTo(W - 7 * s, 2.5 * s)
            .lineTo(W / 2 + gapW / 2, 10 * s)
            .build()}
          style="stroke"
          strokeWidth={3.2 * s}
          strokeCap="round"
          color={stoneColor}
        />
        <Path
          path={Skia.PathBuilder.Make()
            .moveTo(7 * s, 1.5 * s)
            .lineTo(W / 2 - gapW / 2, 9 * s)
            .moveTo(W - 7 * s, 1.5 * s)
            .lineTo(W / 2 + gapW / 2, 9 * s)
            .build()}
          style="stroke"
          strokeWidth={0.8 * s}
          strokeCap="round"
          color={stoneHi}
        />
        {/* the ledge */}
        <RoundedRect x={LX - 3 * s} y={Ly} width={LW + 6 * s} height={5 * s} r={2 * s}>
          <LinearGradient start={vec(0, Ly)} end={vec(0, Ly + 5 * s)} colors={[stoneHi, stoneColor, stoneLo]} />
        </RoundedRect>
        {/* the heap */}
        <Group>
          <Path path={pileFill}>
            <LinearGradient start={vec(0, Ly - 10 * s)} end={vec(0, Ly)} colors={[pal[0], pal[1], pal[2]]} />
          </Path>
          <Path path={pileTop} style="stroke" strokeWidth={0.9 * s} strokeJoin="round" color={mix(pal[0], "#ffffff", 0.35)} />
        </Group>
        {/* grains in flight */}
        <Points points={p0} mode="points" color={pal[0]} style="stroke" strokeWidth={2.4 * s} strokeCap="round" />
        <Points points={p1} mode="points" color={pal[1]} style="stroke" strokeWidth={3 * s} strokeCap="round" />
        <Points points={p2} mode="points" color={pal[2]} style="stroke" strokeWidth={3.6 * s} strokeCap="round" />
      </Canvas>
    </View>
  );
}
