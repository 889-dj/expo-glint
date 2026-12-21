import { memo, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Group, LinearGradient, Points, Rect, RoundedRect, vec } from "@shopify/react-native-skia";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
} from "react-native-reanimated";

/**
 * MarqueeTape — a ticker tape. The content is printed on a strip of paper
 * with sprocket holes punched along both edges, and the whole strip (paper
 * grain, holes and all) runs past. Pinch it with a finger: it stops, the strip
 * lifts off the desk, tilts a little and throws a deeper shadow. Drag and let
 * go to fling it; it keeps its momentum, leans into the motion, then settles
 * back to the base speed. The ends curl away into shadow.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type MarqueeTapeProps = {
  /** Printed on the tape. Children should be dark: the paper is cream. */
  children: React.ReactNode;
  /** Idle scroll speed in px per second. */
  speed?: number;
  /** Space between repeats, in px. */
  gap?: number;
  reverse?: boolean;
  /** Let a sideways drag fling it. */
  interactive?: boolean;
  /** Hold still to pinch (stop) the tape. */
  pauseOnTouch?: boolean;
  /** Paper colour. */
  paper?: string;
  style?: StyleProp<ViewStyle>;
};

const BAND = 17; // height of each perforated edge
const M = 16; // room above and below the strip for the lift and shadow
const HOLE_PITCH = 20;

type TouchBits = { pageX?: number; clientX?: number };
function pageX(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0;
}
function seeded(n: number) {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/** One repeat's paper: grain, fibres, edge guides and the punched holes. */
const Paper = memo(function Paper({ w, h, paper }: { w: number; h: number; paper: string }) {
  const art = useMemo(() => {
    const dark: { x: number; y: number }[] = [];
    const light: { x: number; y: number }[] = [];
    const fibres: { x: number; y: number }[] = [];
    const n = Math.round((w * h) / 70);
    for (let i = 0; i < n; i++) {
      const p = vec(seeded(i * 3.1) * w, seeded(i * 7.7 + 1) * h);
      (i % 3 ? dark : light).push(p);
    }
    for (let i = 0; i < Math.round(w / 9); i++) {
      const x = seeded(i * 5.3 + 9) * w;
      const y = seeded(i * 2.9 + 4) * h;
      const l = 3 + seeded(i * 1.7) * 5;
      fibres.push(vec(x, y), vec(x + l, y + (seeded(i * 8.1) - 0.5) * 2));
    }
    const count = Math.max(1, Math.round(w / HOLE_PITCH));
    const pitch = w / count;
    const top: { x: number; y: number }[] = [];
    const bot: { x: number; y: number }[] = [];
    for (let i = 0; i < count; i++) {
      top.push(vec(pitch * (i + 0.5), BAND / 2));
      bot.push(vec(pitch * (i + 0.5), h - BAND / 2));
    }
    const holes = [...top, ...bot];
    const lit = holes.map((p) => vec(p.x, p.y + 1.6));
    return { dark, light, fibres, holes, lit };
  }, [w, h]);

  return (
    <Canvas pointerEvents="none" style={StyleSheet.flatten([StyleSheet.absoluteFill])}>
      <Rect x={0} y={0} width={w} height={h}>
        <LinearGradient start={vec(0, 0)} end={vec(0, h)} colors={[paper, "#ebdfc1", paper]} />
      </Rect>
      <Points points={art.dark} mode="points" style="stroke" strokeCap="round" strokeWidth={1.1} color="rgba(110,85,45,0.16)" />
      <Points points={art.light} mode="points" style="stroke" strokeCap="round" strokeWidth={1.3} color="rgba(255,255,255,0.45)" />
      <Points points={art.fibres} mode="lines" style="stroke" strokeWidth={0.6} color="rgba(120,95,55,0.12)" />
      {/* faint guides next to the sprocket bands */}
      <Rect x={0} y={BAND} width={w} height={1} color="rgba(120,90,50,0.16)" />
      <Rect x={0} y={h - BAND - 1} width={w} height={1} color="rgba(120,90,50,0.16)" />
      {/* punched holes: torn rim, the dark desk showing through, a lit lower lip */}
      <Points points={art.holes} mode="points" style="stroke" strokeCap="round" strokeWidth={8.2} color="rgba(120,95,55,0.35)" />
      <Points points={art.holes} mode="points" style="stroke" strokeCap="round" strokeWidth={6.6} color="#17120d" />
      <Points points={art.lit} mode="points" style="stroke" strokeCap="round" strokeWidth={2.6} color="rgba(255,244,214,0.14)" />
      <Points points={art.holes} mode="points" style="stroke" strokeCap="round" strokeWidth={3.4} color="#0c0906" />
    </Canvas>
  );
});

export function MarqueeTape({
  children,
  speed = 60,
  gap = 44,
  reverse = false,
  interactive = true,
  pauseOnTouch = true,
  paper = "#f2e8cc",
  style,
}: MarqueeTapeProps) {
  const [width, setWidth] = useState(0);
  const [cell, setCell] = useState({ w: 0, h: 0 }); // one repeat: content + gap, with the edge bands
  const pos = useSharedValue(0);
  const vel = useSharedValue(reverse ? -speed : speed);
  const touching = useSharedValue(0);
  const lift = useSharedValue(0);
  const last = useRef({ x: 0, t: 0 });

  const period = cell.w;
  const base = reverse ? -speed : speed;
  const stripH = cell.h;

  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    const pinched = touching.value === 1 && (pauseOnTouch || interactive);
    lift.value += ((pinched ? 1 : 0) - lift.value) * (1 - Math.exp(-dt * 11));
    if (pinched) {
      // a held-still finger kills the speed; moving fingers write `vel` themselves
      vel.value *= Math.exp(-dt * 14);
    } else {
      // coast, and relax back to the base speed
      vel.value += (base - vel.value) * (1 - Math.exp(-dt * 1.6));
      pos.value += vel.value * dt;
    }
  });

  const track = useAnimatedStyle(() => {
    const wrapped = period > 0 ? ((pos.value % period) + period) % period : 0;
    return { transform: [{ translateX: -wrapped }] };
  });

  const strip = useAnimatedStyle(() => {
    const l = lift.value;
    const lean = Math.max(-1, Math.min(1, vel.value / 1800)) * 1.4;
    return {
      transform: [
        { translateY: -l * 6 },
        { rotateZ: `${-l * 0.45 + lean * 0.12}deg` },
        { skewX: `${lean * (0.6 + l)}deg` },
      ],
    };
  });

  const shadowTf = useDerivedValue(() => [{ translateY: lift.value * 11 }, { scaleX: 1 - lift.value * 0.012 }]);
  const shadowOp = useDerivedValue(() => 0.32 + lift.value * 0.28);

  const onStart = (e: GestureResponderEvent) => {
    touching.value = 1;
    last.current = { x: pageX(e), t: Date.now() };
  };
  const onMove = (e: GestureResponderEvent) => {
    if (!interactive) return;
    const x = pageX(e);
    const t = Date.now();
    const dx = x - last.current.x;
    const dt = Math.max(t - last.current.t, 8);
    pos.value -= dx;
    const v = Math.max(-3200, Math.min(3200, (-dx / dt) * 1000));
    vel.value = vel.value * 0.5 + v * 0.5;
    last.current = { x, t };
  };
  const onEnd = () => {
    touching.value = 0;
  };

  const copies = period > 0 && width > 0 ? Math.ceil(width / period) + 2 : 1;
  const ready = width > 0 && stripH > 0;

  return (
    <View
      style={[{ height: stripH + M * 2, overflow: "hidden" }, style]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      {/* the tape's shadow on the desk */}
      {ready ? (
        <Canvas pointerEvents="none" style={StyleSheet.flatten([StyleSheet.absoluteFill])}>
          <Group transform={shadowTf} opacity={shadowOp}>
            <RoundedRect x={-10} y={M + 4} width={width + 20} height={stripH} r={3} color="#000">
              <Blur blur={5} />
            </RoundedRect>
          </Group>
        </Canvas>
      ) : null}

      <Animated.View
        style={[
          {
            position: "absolute",
            left: 0,
            right: 0,
            top: M,
            height: stripH || undefined,
            overflow: "hidden",
          },
          strip,
        ]}
      >
        <Animated.View style={[{ position: "absolute", left: 0, top: 0, flexDirection: "row" }, track]}>
          {Array.from({ length: copies }, (_, i) => (
            <View
              key={i}
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingHorizontal: gap / 2,
                paddingVertical: BAND,
              }}
              onLayout={
                i === 0
                  ? (e) => setCell({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
                  : undefined
              }
            >
              {cell.w > 0 ? <Paper w={cell.w} h={cell.h} paper={paper} /> : null}
              {children}
            </View>
          ))}
        </Animated.View>

        {/* paper sheen, and the ends curling away into shadow */}
        {ready ? (
          <Canvas pointerEvents="none" style={StyleSheet.flatten([StyleSheet.absoluteFill])}>
            <Rect x={0} y={0} width={width} height={stripH * 0.4}>
              <LinearGradient start={vec(0, 0)} end={vec(0, stripH * 0.4)} colors={["rgba(255,255,255,0.28)", "rgba(255,255,255,0)"]} />
            </Rect>
            <Rect x={0} y={stripH * 0.7} width={width} height={stripH * 0.3}>
              <LinearGradient start={vec(0, stripH * 0.7)} end={vec(0, stripH)} colors={["rgba(60,40,15,0)", "rgba(60,40,15,0.16)"]} />
            </Rect>
            <Rect x={0} y={0} width={90} height={stripH}>
              <LinearGradient start={vec(0, stripH / 2)} end={vec(90, stripH / 2)} colors={["rgba(10,6,2,0.92)", "rgba(10,6,2,0.5)", "rgba(10,6,2,0)"]} positions={[0, 0.3, 1]} />
            </Rect>
            <Rect x={width - 90} y={0} width={90} height={stripH}>
              <LinearGradient start={vec(width, 0)} end={vec(width - 90, 0)} colors={["rgba(10,6,2,0.92)", "rgba(10,6,2,0.5)", "rgba(10,6,2,0)"]} positions={[0, 0.3, 1]} />
            </Rect>
            <Rect x={0} y={0} width={width} height={1} color="rgba(255,255,255,0.55)" />
            <Rect x={0} y={stripH - 1} width={width} height={1} color="rgba(80,55,25,0.35)" />
          </Canvas>
        ) : null}
      </Animated.View>
    </View>
  );
}
