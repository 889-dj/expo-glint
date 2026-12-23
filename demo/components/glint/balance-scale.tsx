import { useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import {
  BlurMask,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Oval,
  Path,
  RoundedRect,
  rect,
  vec,
} from "@shopify/react-native-skia";
import { useHaptics } from "./use-haptics";

/**
 * BalanceScale — a brass two-pan beam balance. Drag weights from the wooden
 * block onto either pan (or off again); the beam tips toward the heavier side
 * with a slow damped swing while the pans hang level on their chains and the
 * pointer reads against the arc. Balance it and the arc lamp lights up.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type BalanceScaleProps = {
  /** Called with the total grams on each pan whenever they change. */
  onChange?: (left: number, right: number) => void;
  /** Base tone of the brass. */
  brassColor?: string;
  /** Colour of the wooden plinth and weight block. */
  woodColor?: string;
  /** Colour of the lamp that lights when both pans are level and loaded. */
  balancedColor?: string;
  /** Felt when you lift or set down a weight. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const W = 340;
const H = 440;
const CX = W / 2;
const PY = 92; // pivot
const ARM = 120;
const DROP = 134; // beam end to pan surface
const PAN = 48; // pan half width
const MAX_ANGLE = 0.24;
const TRAY_Y = 408; // bottom of the weights resting on the block

type Weight = { g: number; w: number; h: number };
const WEIGHTS: Weight[] = [
  { g: 1, w: 24, h: 26 },
  { g: 2, w: 28, h: 31 },
  { g: 2, w: 28, h: 31 },
  { g: 5, w: 34, h: 38 },
  { g: 5, w: 34, h: 38 },
  { g: 10, w: 42, h: 47 },
];

const HOMES: number[] = (() => {
  const gap = 12;
  const total = WEIGHTS.reduce((s, x) => s + x.w, 0) + gap * (WEIGHTS.length - 1);
  let x = (W - total) / 2;
  return WEIGHTS.map((wt) => {
    const c = x + wt.w / 2;
    x += wt.w + gap;
    return c;
  });
})();

/** where: 0 tray, -1 left pan, 1 right pan. ox/oy are offsets from the pan centre. */
type Slot = { where: number; ox: number; oy: number };
type Layout = { v: number; slots: Slot[] };

function target(i: number, s: Slot, theta: number): [number, number] {
  "worklet";
  if (s.where === 0) return [HOMES[i], TRAY_Y];
  const x = CX + s.where * ARM * Math.cos(theta);
  const y = PY + s.where * ARM * Math.sin(theta) + DROP;
  return [x + s.ox, y + s.oy];
}

/** Arrange the weights on each pan in rows, heaviest at the bottom. */
function stack(wheres: number[]): Slot[] {
  const slots: Slot[] = wheres.map((where) => ({ where, ox: 0, oy: 0 }));
  for (const side of [-1, 1]) {
    const ids = wheres
      .map((w, i) => (w === side ? i : -1))
      .filter((i) => i >= 0)
      .sort((a, b) => WEIGHTS[b].g - WEIGHTS[a].g);
    const rows: number[][] = [];
    let used = 0;
    for (const i of ids) {
      if (!rows.length || used + WEIGHTS[i].w > PAN * 2 - 6) {
        rows.push([]);
        used = 0;
      }
      rows[rows.length - 1].push(i);
      used += WEIGHTS[i].w + 1;
    }
    let lift = 0;
    for (const row of rows) {
      const width = row.reduce((s, i) => s + WEIGHTS[i].w + 1, -1);
      let x = -width / 2;
      for (const i of row) {
        slots[i] = { where: side, ox: x + WEIGHTS[i].w / 2, oy: 1 - lift };
        x += WEIGHTS[i].w + 1;
      }
      lift += Math.min(...row.map((i) => WEIGHTS[i].h)) * 0.8;
    }
  }
  return slots;
}

const totals = (wheres: number[]) => {
  let l = 0;
  let r = 0;
  wheres.forEach((w, i) => {
    if (w === -1) l += WEIGHTS[i].g;
    if (w === 1) r += WEIGHTS[i].g;
  });
  return [l, r] as const;
};

function shade(hex: string, amt: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const to = amt > 0 ? 255 : 0;
  const k = Math.abs(amt);
  const f = (c: number) => Math.round(c + (to - c) * k);
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** A hanging chain as a run of little links. */
function chain(x0: number, y0: number, x1: number, y1: number) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const n = Math.max(1, Math.round(len / 6.5));
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  let d = "";
  for (let k = 0; k < n; k++) {
    const a = (k * len) / n;
    const b = a + len / n + 1.5;
    const wide = k % 2 ? 2.2 : 0.5;
    const mx = x0 + ux * ((a + b) / 2);
    const my = y0 + uy * ((a + b) / 2);
    d +=
      `M ${x0 + ux * a} ${y0 + uy * a} Q ${mx - uy * wide * 2} ${my + ux * wide * 2} ${x0 + ux * b} ${y0 + uy * b} ` +
      `Q ${mx + uy * wide * 2} ${my - ux * wide * 2} ${x0 + ux * a} ${y0 + uy * a} `;
  }
  return d;
}

export function BalanceScale({
  onChange,
  brassColor = "#c99a45",
  woodColor = "#5a3620",
  balancedColor = "#4ade80",
  haptics = true,
  style,
}: BalanceScaleProps) {
  const buzz = useHaptics(haptics);
  const wheres = useRef<number[]>(WEIGHTS.map(() => 0));
  const slots = useRef<Slot[]>(stack(wheres.current));
  const touch = useRef({ id: -1, px: 0, py: 0, x: 0, y: 0, gx: 0, gy: 0 });
  const version = useRef(0);

  const layout = useSharedValue<Layout>({ v: 0, slots: slots.current });
  const theta = useSharedValue(0);
  const omega = useSharedValue(0);
  const goal = useSharedValue(0);
  const lamp = useSharedValue(0);
  const seen = useSharedValue(0);
  const drag = useSharedValue({ id: -1, x: 0, y: 0 });
  const err = useSharedValue<number[]>(WEIGHTS.flatMap(() => [0, 0]));
  const pos = useSharedValue<number[]>(WEIGHTS.flatMap((_, i) => [HOMES[i], TRAY_Y]));
  const [readout, setReadout] = useState({ l: 0, r: 0 });
  const last = useRef(readout);

  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.033);
    // damped, under-damped on purpose: a balance takes a few swings to settle
    let th = theta.value;
    let om = omega.value;
    om += (-24 * (th - goal.value) - 1.7 * om) * dt;
    th += om * dt;
    if (Math.abs(th - goal.value) < 0.0004 && Math.abs(om) < 0.002) {
      th = goal.value;
      om = 0;
    }
    omega.value = om;
    if (th !== theta.value) theta.value = th;

    const lay = layout.value;
    const changed = lay.v !== seen.value;
    seen.value = lay.v;
    const d = drag.value;
    const e = err.value.slice();
    const p = pos.value.slice();
    const decay = Math.exp(-13 * dt);
    let moved = false;
    for (let i = 0; i < WEIGHTS.length; i++) {
      const [tx, ty] = target(i, lay.slots[i], th);
      let x: number;
      let y: number;
      if (d.id === i) {
        x = d.x;
        y = d.y;
        e[i * 2] = x - tx;
        e[i * 2 + 1] = y - ty;
      } else {
        if (changed) {
          e[i * 2] = p[i * 2] - tx;
          e[i * 2 + 1] = p[i * 2 + 1] - ty;
        }
        e[i * 2] = Math.abs(e[i * 2]) < 0.2 ? 0 : e[i * 2] * decay;
        e[i * 2 + 1] = Math.abs(e[i * 2 + 1]) < 0.2 ? 0 : e[i * 2 + 1] * decay;
        x = tx + e[i * 2];
        y = ty + e[i * 2 + 1];
      }
      if (x !== p[i * 2] || y !== p[i * 2 + 1]) moved = true;
      p[i * 2] = x;
      p[i * 2 + 1] = y;
    }
    err.value = e;
    if (moved) pos.value = p;
  });

  const commit = (i: number, where: number) => {
    const before = wheres.current[i];
    wheres.current = wheres.current.map((w, k) => (k === i ? where : w));
    slots.current = stack(wheres.current);
    version.current += 1;
    layout.value = { v: version.current, slots: slots.current };
    const [l, r] = totals(wheres.current);
    goal.value = MAX_ANGLE * Math.tanh((r - l) / 6);
    lamp.value = l === r && l > 0 ? 1 : 0;
    // the thud of a weight landing sets the beam swinging
    if (where !== 0) omega.value = omega.value + where * (0.08 + WEIGHTS[i].g * 0.035);
    if (last.current.l !== l || last.current.r !== r) {
      last.current = { l, r };
      setReadout(last.current);
      onChange?.(l, r);
    }
    if (where !== 0) buzz(l === r && before !== where ? "success" : "medium");
    else if (before !== 0) buzz("light");
  };

  const onStart = (e: GestureResponderEvent) => {
    const t = touch.current;
    if (t.id >= 0) return;
    const n = e.nativeEvent;
    let best = -1;
    let bestD = 30;
    let bx = 0;
    let by = 0;
    WEIGHTS.forEach((wt, i) => {
      const [x, y] = target(i, slots.current[i], theta.value);
      const dx = Math.max(Math.abs(n.locationX - x) - wt.w / 2, 0);
      const dy = Math.max(Math.abs(n.locationY - (y - wt.h / 2)) - wt.h / 2, 0);
      const d = Math.hypot(dx, dy) + Math.hypot(n.locationX - x, n.locationY - (y - wt.h / 2)) * 0.05;
      if (d < bestD) {
        bestD = d;
        best = i;
        bx = x;
        by = y;
      }
    });
    if (best < 0) return;
    touch.current = { id: best, px: n.pageX, py: n.pageY, x: bx, y: by, gx: bx, gy: by };
    drag.value = { id: best, x: bx, y: by - 6 };
    buzz("light");
  };

  const onMove = (e: GestureResponderEvent) => {
    const t = touch.current;
    if (t.id < 0) return;
    const wt = WEIGHTS[t.id];
    t.x = Math.min(Math.max(t.gx + e.nativeEvent.pageX - t.px, wt.w / 2), W - wt.w / 2);
    t.y = Math.min(Math.max(t.gy + e.nativeEvent.pageY - t.py, wt.h), H);
    drag.value = { id: t.id, x: t.x, y: t.y - 6 };
  };

  const onEnd = () => {
    const t = touch.current;
    if (t.id < 0) return;
    const i = t.id;
    t.id = -1;
    let where = 0;
    for (const side of [-1, 1]) {
      const px = CX + side * ARM * Math.cos(theta.value);
      const py = PY + side * ARM * Math.sin(theta.value) + DROP;
      if (Math.abs(t.x - px) < PAN + 20 && t.y > py - 130 && t.y < py + 45) where = side;
    }
    commit(i, where);
    drag.value = { id: -1, x: 0, y: 0 };
  };

  const brass = useMemo(
    () => ({
      hi: shade(brassColor, 0.6),
      mid: brassColor,
      lo: shade(brassColor, -0.45),
      deep: shade(brassColor, -0.68),
    }),
    [brassColor],
  );

  const paths = useMemo(() => {
    const ticks: string[] = [];
    for (let k = -4; k <= 4; k++) {
      const a = (k / 4) * MAX_ANGLE;
      const r0 = k === 0 ? 60 : 64;
      ticks.push(`M ${CX + Math.sin(a) * r0} ${PY - Math.cos(a) * r0} L ${CX + Math.sin(a) * 72} ${PY - Math.cos(a) * 72}`);
    }
    return {
      ticks: ticks.join(" "),
      arc: `M ${CX - 72 * Math.sin(0.31)} ${PY - 72 * Math.cos(0.31)} Q ${CX} ${PY - 79} ${CX + 72 * Math.sin(0.31)} ${PY - 72 * Math.cos(0.31)}`,
      needle: `M ${CX - 3.5} ${PY} L ${CX - 0.7} ${PY - 66} L ${CX + 0.7} ${PY - 66} L ${CX + 3.5} ${PY} Z`,
      beam:
        `M ${CX - ARM - 4} ${PY - 3} Q ${CX - 40} ${PY - 6} ${CX} ${PY - 11} Q ${CX + 40} ${PY - 6} ${CX + ARM + 4} ${PY - 3} ` +
        `L ${CX + ARM + 4} ${PY + 3} Q ${CX + 40} ${PY + 6} ${CX} ${PY + 11} Q ${CX - 40} ${PY + 6} ${CX - ARM - 4} ${PY + 3} Z`,
      column:
        `M ${CX - 7} ${PY + 4} L ${CX + 7} ${PY + 4} L ${CX + 6} ${PY + 60} Q ${CX + 15} ${PY + 72} ${CX + 7} ${PY + 84} ` +
        `L ${CX + 11} 312 Q ${CX + 14} 322 ${CX + 34} 327 L ${CX - 34} 327 Q ${CX - 14} 322 ${CX - 11} 312 ` +
        `L ${CX - 7} ${PY + 84} Q ${CX - 15} ${PY + 72} ${CX - 6} ${PY + 60} Z`,
      chains: chain(0, 6, -PAN + 3, DROP) + chain(0, 6, PAN - 3, DROP),
      backChain: chain(0, 6, 0, DROP - 7),
      dish: `M ${-PAN} ${DROP} C ${-PAN + 6} ${DROP + 22} ${PAN - 6} ${DROP + 22} ${PAN} ${DROP} Z`,
    };
  }, []);

  const beamT = useDerivedValue(() => [{ rotate: theta.value }]);
  const leftT = useDerivedValue(() => [
    { translateX: CX - ARM * Math.cos(theta.value) },
    { translateY: PY - ARM * Math.sin(theta.value) },
  ]);
  const rightT = useDerivedValue(() => [
    { translateX: CX + ARM * Math.cos(theta.value) },
    { translateY: PY + ARM * Math.sin(theta.value) },
  ]);
  const lampO = useDerivedValue(() => (Math.abs(theta.value) < 0.025 ? lamp.value : 0));

  const pan = (t: typeof leftT) => (
    <Group transform={t}>
      <Path path={paths.backChain} style="stroke" strokeWidth={1.1} color={brass.deep} />
      {/* inside of the dish */}
      <Oval rect={rect(-PAN, DROP - 9, PAN * 2, 18)}>
        <LinearGradient start={vec(0, DROP - 9)} end={vec(0, DROP + 9)} colors={[brass.deep, brass.mid]} />
      </Oval>
      <Path path={paths.dish}>
        <LinearGradient
          start={vec(-PAN, 0)}
          end={vec(PAN, 0)}
          colors={[brass.deep, brass.hi, brass.mid, brass.deep]}
          positions={[0, 0.3, 0.62, 1]}
        />
      </Path>
      <Oval rect={rect(-PAN, DROP - 9, PAN * 2, 18)} style="stroke" strokeWidth={1.6} color={brass.hi} />
      <Path path={paths.chains} style="stroke" strokeWidth={1.2} color={brass.mid} />
      <Circle cx={0} cy={5} r={4} style="stroke" strokeWidth={2} color={brass.hi} />
    </Group>
  );

  return (
    <View
      style={[{ width: W, height: H }, style]}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Canvas style={{ width: W, height: H }}>
          {/* plinth */}
          <Oval rect={rect(56, 336, W - 112, 18)} color="rgba(0,0,0,0.8)">
            <BlurMask blur={8} style="normal" />
          </Oval>
          <RoundedRect x={72} y={324} width={W - 144} height={24} r={6}>
            <LinearGradient start={vec(0, 324)} end={vec(0, 348)} colors={[shade(woodColor, 0.22), shade(woodColor, -0.5)]} />
          </RoundedRect>
          <RoundedRect x={76} y={325} width={W - 152} height={1.2} r={0.6} color="rgba(255,235,200,0.45)" />

          {/* scale arc and balance lamp */}
          <Path path={paths.arc} style="stroke" strokeWidth={1.5} color={brass.lo} />
          <Path path={paths.ticks} style="stroke" strokeWidth={1.4} color={brass.mid} />
          <Circle cx={CX} cy={9} r={4} color="#26211a" />
          <Group opacity={lampO}>
            <Circle cx={CX} cy={9} r={10} color={balancedColor} opacity={0.7}>
              <BlurMask blur={6} style="normal" />
            </Circle>
            <Circle cx={CX} cy={9} r={4} color={balancedColor} />
          </Group>

          {/* column */}
          <Path path={paths.column}>
            <LinearGradient
              start={vec(CX - 16, 0)}
              end={vec(CX + 16, 0)}
              colors={[brass.deep, brass.hi, brass.mid, brass.deep]}
              positions={[0, 0.33, 0.6, 1]}
            />
          </Path>

          {pan(leftT)}
          {pan(rightT)}

          {/* beam and pointer */}
          <Group transform={beamT} origin={vec(CX, PY)}>
            <Path path={paths.needle}>
              <LinearGradient start={vec(CX - 4, 0)} end={vec(CX + 4, 0)} colors={[brass.hi, brass.lo]} />
            </Path>
            <Path path={paths.beam}>
              <LinearGradient start={vec(0, PY - 10)} end={vec(0, PY + 10)} colors={[brass.hi, brass.mid, brass.deep]} />
            </Path>
            <Circle cx={CX - ARM} cy={PY} r={6} color={brass.lo} />
            <Circle cx={CX - ARM} cy={PY - 1} r={3} color={brass.hi} />
            <Circle cx={CX + ARM} cy={PY} r={6} color={brass.lo} />
            <Circle cx={CX + ARM} cy={PY - 1} r={3} color={brass.hi} />
          </Group>
          <Circle cx={CX} cy={PY} r={10}>
            <LinearGradient start={vec(CX - 8, PY - 8)} end={vec(CX + 8, PY + 8)} colors={[brass.hi, brass.deep]} />
          </Circle>
          <Circle cx={CX} cy={PY} r={3.5} color={brass.deep} />

          {/* weight block */}
          <RoundedRect x={14} y={TRAY_Y + 2} width={W - 28} height={26} r={8} color="rgba(0,0,0,0.75)">
            <BlurMask blur={8} style="normal" />
          </RoundedRect>
          <RoundedRect x={14} y={TRAY_Y - 6} width={W - 28} height={30} r={8}>
            <LinearGradient
              start={vec(0, TRAY_Y - 6)}
              end={vec(0, TRAY_Y + 24)}
              colors={[shade(woodColor, 0.2), woodColor, shade(woodColor, -0.5)]}
              positions={[0, 0.45, 1]}
            />
          </RoundedRect>
          {WEIGHTS.map((wt, i) => (
            <Oval key={i} rect={rect(HOMES[i] - wt.w / 2 - 2, TRAY_Y - 4, wt.w + 4, 8)} color="rgba(0,0,0,0.55)" />
          ))}
        </Canvas>

        {/* gram totals on the plinth */}
        <View style={styles.readout}>
          <Text allowFontScaling={false} style={[styles.total, { color: brass.hi }]}>
            {readout.l} g
          </Text>
          <Text allowFontScaling={false} style={[styles.total, { color: brass.hi }]}>
            {readout.r} g
          </Text>
        </View>

        {WEIGHTS.map((wt, i) => (
          <WeightView key={i} index={i} weight={wt} pos={pos} drag={drag} brass={brass} />
        ))}
      </View>
    </View>
  );
}

type Brass = { hi: string; mid: string; lo: string; deep: string };

function WeightView({
  index,
  weight,
  pos,
  drag,
  brass,
}: {
  index: number;
  weight: Weight;
  pos: SharedValue<number[]>;
  drag: SharedValue<{ id: number; x: number; y: number }>;
  brass: Brass;
}) {
  const { w, h, g } = weight;
  const animated = useAnimatedStyle(() => ({
    zIndex: drag.value.id === index ? 10 : 1,
    transform: [{ translateX: pos.value[index * 2] - w / 2 }, { translateY: pos.value[index * 2 + 1] - h }],
  }));
  const top = h * 0.32; // knob and neck above the body
  return (
    <Animated.View style={[{ position: "absolute", left: 0, top: 0, width: w, height: h }, animated]}>
      <Canvas style={{ width: w, height: h }}>
        <RoundedRect x={w * 0.38} y={top * 0.4} width={w * 0.24} height={top * 0.8} r={1}>
          <LinearGradient start={vec(w * 0.38, 0)} end={vec(w * 0.62, 0)} colors={[brass.hi, brass.lo]} />
        </RoundedRect>
        <Oval rect={rect(w * 0.29, 0, w * 0.42, top * 0.66)}>
          <LinearGradient start={vec(w * 0.3, 0)} end={vec(w * 0.7, top * 0.66)} colors={[brass.hi, brass.mid, brass.deep]} />
        </Oval>
        <RoundedRect x={0} y={top} width={w} height={h - top} r={4}>
          <LinearGradient
            start={vec(0, 0)}
            end={vec(w, 0)}
            colors={[brass.deep, brass.hi, brass.mid, brass.deep]}
            positions={[0, 0.3, 0.6, 1]}
          />
        </RoundedRect>
        <RoundedRect x={1} y={top + 0.5} width={w - 2} height={1.5} r={0.75} color="rgba(255,250,230,0.8)" />
        <RoundedRect x={1} y={h - 3.5} width={w - 2} height={1} r={0.5} color="rgba(40,22,0,0.45)" />
      </Canvas>
      <View style={[StyleSheet.absoluteFill, { top, alignItems: "center", justifyContent: "center" }]}>
        <Text allowFontScaling={false} style={{ color: "#33210a", fontSize: w > 30 ? 12 : 10, fontWeight: "800" }}>
          {g}g
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  readout: {
    position: "absolute",
    left: 88,
    right: 88,
    top: 328,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  total: { fontSize: 12, fontWeight: "800", letterSpacing: 0.5 },
});
