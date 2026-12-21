import { useMemo, useState } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, LinearGradient, Points, RadialGradient, RoundedRect, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";
import { useDragScrub } from "./use-drag-scrub";

/**
 * MarqueeMatrix — a dot-matrix LED board. `text` is turned into a 5x7 pixel
 * pattern and scrolls past column by column, one lit LED at a time, on a dark
 * panel where every unlit LED is still faintly visible. Put a finger on the
 * board: the scroll stops and the LEDs around the finger scatter and flicker,
 * with stray ones sparking on. Drag sideways to scroll it yourself.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 * Also copy: use-drag-scrub.ts
 */

export type MarqueeMatrixProps = {
  /** What the board says. A-Z, 0-9 and common punctuation (lowercase is upper-cased). */
  text?: string;
  /** Idle scroll speed in px per second. */
  speed?: number;
  reverse?: boolean;
  /** "amber", "green", "red", "blue", or any #rrggbb colour. */
  color?: "amber" | "green" | "red" | "blue" | (string & {});
  /** Distance between LEDs in px. The board is 7 LEDs tall. */
  pitch?: number;
  /** Blank columns between repeats of the text. */
  gap?: number;
  /** Let a sideways drag scroll it. */
  interactive?: boolean;
  /** Touch to pause (when `interactive` is off, any touch pauses). */
  pauseOnTouch?: boolean;
  style?: StyleProp<ViewStyle>;
};

const PRESETS: Record<string, string> = { amber: "#ffb000", green: "#3dff72", red: "#ff4a36", blue: "#4cc2ff" };

// 5x7 font: 7 rows of 5 pixels per glyph, rows separated by spaces.
const FONT: Record<string, string> = {
  " ": "..... ..... ..... ..... ..... ..... .....",
  A: ".###. #...# #...# ##### #...# #...# #...#",
  B: "####. #...# #...# ####. #...# #...# ####.",
  C: ".#### #.... #.... #.... #.... #.... .####",
  D: "####. #...# #...# #...# #...# #...# ####.",
  E: "##### #.... #.... ####. #.... #.... #####",
  F: "##### #.... #.... ####. #.... #.... #....",
  G: ".#### #.... #.... #.### #...# #...# .###.",
  H: "#...# #...# #...# ##### #...# #...# #...#",
  I: "##### ..#.. ..#.. ..#.. ..#.. ..#.. #####",
  J: "..### ...#. ...#. ...#. ...#. #..#. .##..",
  K: "#...# #..#. #.#.. ##... #.#.. #..#. #...#",
  L: "#.... #.... #.... #.... #.... #.... #####",
  M: "#...# ##.## #.#.# #.#.# #...# #...# #...#",
  N: "#...# ##..# #.#.# #..## #...# #...# #...#",
  O: ".###. #...# #...# #...# #...# #...# .###.",
  P: "####. #...# #...# ####. #.... #.... #....",
  Q: ".###. #...# #...# #...# #.#.# #..#. .##.#",
  R: "####. #...# #...# ####. #.#.. #..#. #...#",
  S: ".#### #.... #.... .###. ....# ....# ####.",
  T: "##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..",
  U: "#...# #...# #...# #...# #...# #...# .###.",
  V: "#...# #...# #...# #...# #...# .#.#. ..#..",
  W: "#...# #...# #...# #.#.# #.#.# ##.## #...#",
  X: "#...# #...# .#.#. ..#.. .#.#. #...# #...#",
  Y: "#...# #...# .#.#. ..#.. ..#.. ..#.. ..#..",
  Z: "##### ....# ...#. ..#.. .#... #.... #####",
  "0": ".###. #...# #..## #.#.# ##..# #...# .###.",
  "1": "..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.",
  "2": ".###. #...# ....# ...#. ..#.. .#... #####",
  "3": "####. ....# ....# .###. ....# ....# ####.",
  "4": "...#. ..##. .#.#. #..#. ##### ...#. ...#.",
  "5": "##### #.... ####. ....# ....# #...# .###.",
  "6": "..##. .#... #.... ####. #...# #...# .###.",
  "7": "##### ....# ...#. ..#.. .#... .#... .#...",
  "8": ".###. #...# #...# .###. #...# #...# .###.",
  "9": ".###. #...# #...# .#### ....# ...#. .##..",
  ".": "..... ..... ..... ..... ..... .##.. .##..",
  ",": "..... ..... ..... ..... .##.. ..#.. .#...",
  "!": "..#.. ..#.. ..#.. ..#.. ..#.. ..... ..#..",
  "?": ".###. #...# ....# ...#. ..#.. ..... ..#..",
  "-": "..... ..... ..... ##### ..... ..... .....",
  "+": "..... ..#.. ..#.. ##### ..#.. ..#.. .....",
  ":": "..... .##.. .##.. ..... .##.. .##.. .....",
  "'": ".##.. ..#.. .#... ..... ..... ..... .....",
  "/": "....# ....# ...#. ..#.. .#... #.... #....",
  "*": "..... #.#.# .###. ##### .###. #.#.# .....",
  "#": ".#.#. .#.#. ##### .#.#. ##### .#.#. .#.#.",
  $: "..#.. .#### #.#.. .###. ..#.# ####. ..#..",
  "%": "##..# ##..# ...#. ..#.. .#... #..## #..##",
  "&": ".##.. #..#. #.#.. .#... #.#.# #..#. .##.#",
  "(": "...#. ..#.. .#... .#... .#... ..#.. ...#.",
  ")": ".#... ..#.. ...#. ...#. ...#. ..#.. .#...",
  "=": "..... ..... ##### ..... ##### ..... .....",
  "@": ".###. #...# #.### #.#.# #.### #.... .####",
  "<": "...#. ..#.. .#... #.... .#... ..#.. ...#.",
  ">": ".#... ..#.. ...#. ....# ...#. ..#.. .#...",
  _: "..... ..... ..... ..... ..... ..... #####",
  '"': ".#.#. .#.#. ..... ..... ..... ..... .....",
  "^": "..#.. .###. ##### ..... ..... ..... .....",
  "~": "..... ..... ..... ..... ##### .###. ..#..",
};

function glyph(ch: string): number[] {
  const rows = (FONT[ch] ?? FONT["?"]).split(" ");
  const cols: number[] = [];
  for (let c = 0; c < 5; c++) {
    let v = 0;
    for (let r = 0; r < 7; r++) if (rows[r]?.[c] === "#") v |= 1 << r;
    cols.push(v);
  }
  return cols;
}

function buildColumns(text: string, gap: number): number[] {
  const cols: number[] = [];
  for (const ch of text.toUpperCase()) {
    cols.push(...glyph(ch), 0);
  }
  for (let i = 0; i < gap; i++) cols.push(0);
  return cols.length ? cols : [0];
}

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function lighten(hex: string, t: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${Math.round(r + (255 - r) * t)},${Math.round(g + (255 - g) * t)},${Math.round(b + (255 - b) * t)})`;
}
function hash(n: number) {
  "worklet";
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

type TouchBits = { locationX?: number; locationY?: number; offsetX?: number; offsetY?: number };
function local(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits;
  return { x: n.locationX ?? n.offsetX ?? 0, y: n.locationY ?? n.offsetY ?? 0 };
}

export function MarqueeMatrix({
  text = "NOW BOARDING  GATE 7  -  ALL ABOARD!",
  speed = 60,
  reverse = false,
  color = "amber",
  pitch = 11,
  gap = 10,
  interactive = true,
  pauseOnTouch = true,
  style,
}: MarqueeMatrixProps) {
  const [W, setW] = useState(0);
  const hex = PRESETS[color] ?? color;
  const cols = useMemo(() => buildColumns(text, gap), [text, gap]);
  const C = cols.length;
  const padV = Math.round(pitch * 1.7);
  const padH = Math.round(pitch * 1.3);
  const H = pitch * 7 + padV * 2;
  const V = Math.max(0, Math.floor((W - padH * 2) / pitch));
  const x0 = (W - V * pitch) / 2 + pitch / 2;
  const y0 = padV + pitch / 2;
  const d = pitch * 0.62;

  const auto = useSharedValue(0);
  const run = useSharedValue(1);
  const clock = useSharedValue(0);
  const touchAmt = useSharedValue(0);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const drag = useDragScrub({ axis: "x", enabled: interactive });

  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    clock.value += dt;
    const paused = pauseOnTouch && drag.touching.value ? 0 : 1;
    run.value += (paused - run.value) * (1 - Math.exp(-dt * 6));
    auto.value += (reverse ? -1 : 1) * speed * run.value * dt;
    touchAmt.value += ((drag.touching.value ? 1 : 0) - touchAmt.value) * (1 - Math.exp(-dt * 9));
  });

  // every LED socket, faintly visible when off
  const grid = useMemo(() => {
    const p: { x: number; y: number }[] = [];
    for (let c = 0; c < V; c++) for (let r = 0; r < 7; r++) p.push(vec(x0 + c * pitch, y0 + r * pitch));
    return p;
  }, [V, x0, y0, pitch]);

  // the lit LEDs for this frame: the text bitmap at the current column shift,
  // with the ones near a finger scattered, dropped out, and strays sparking on
  const lit = useDerivedValue(() => {
    const out: { x: number; y: number }[] = [];
    if (V === 0) return out;
    const shift = Math.floor((auto.value - drag.offset.value) / pitch);
    const amt = touchAmt.value;
    const fx = tx.value;
    const fy = ty.value;
    const R = pitch * 5.5;
    const tick = Math.floor(clock.value * 16);
    for (let c = 0; c < V; c++) {
      const k = (((shift + c) % C) + C) % C;
      const col = cols[k];
      for (let r = 0; r < 7; r++) {
        let x = x0 + c * pitch;
        let y = y0 + r * pitch;
        const on = (col >> r) & 1;
        if (amt > 0.01) {
          const dx = x - fx;
          const dy = y - fy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < R) {
            const f = (1 - dist / R) * amt;
            const h = hash(c * 13.7 + r * 7.3 + tick * 31.1);
            if (on) {
              if (h < f * 0.55) continue; // flickered out
              x += (hash(h * 91 + 1) - 0.5) * pitch * 1.5 * f;
              y += (hash(h * 57 + 3) - 0.5) * pitch * 1.5 * f;
            } else if (h > 1 - f * 0.16) {
              out.push(vec(x, y)); // a stray spark
              continue;
            }
          }
        }
        if (on) out.push(vec(x, y));
      }
    }
    return out;
  });

  const [r, g, b] = hexToRgb(hex);
  const dim = `rgba(${r},${g},${b},0.13)`;
  const core = lighten(hex, 0.7);
  const fingerGlow = useDerivedValue(() => touchAmt.value * 0.3);
  const fingerC = useDerivedValue(() => vec(tx.value, ty.value));
  const fingerR = pitch * 5.5;

  const canvasStyle = StyleSheet.flatten([StyleSheet.absoluteFill]);
  const ready = W > 0 && V > 0;

  return (
    <View
      style={[{ height: H }, style]}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      onTouchStart={(e) => {
        const p = local(e);
        tx.value = p.x;
        ty.value = p.y;
        drag.handlers.onTouchStart?.(e);
        if (!interactive) drag.touching.value = 1;
      }}
      onTouchMove={(e) => {
        const p = local(e);
        tx.value = p.x;
        ty.value = p.y;
        drag.handlers.onTouchMove?.(e);
      }}
      onTouchEnd={() => {
        drag.handlers.onTouchEnd?.();
        if (!interactive) drag.touching.value = 0;
      }}
      onTouchCancel={() => {
        drag.handlers.onTouchCancel?.();
        if (!interactive) drag.touching.value = 0;
      }}
    >
      {ready ? (
        <Canvas pointerEvents="none" style={canvasStyle}>
          {/* housing */}
          <RoundedRect x={0} y={3} width={W} height={H - 3} r={12} color="rgba(0,0,0,0.35)" />
          <RoundedRect x={0} y={0} width={W} height={H - 1} r={12}>
            <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={["#47474d", "#1d1d21", "#0b0b0d"]} positions={[0, 0.2, 1]} />
          </RoundedRect>
          <RoundedRect x={4} y={4} width={W - 8} height={H - 9} r={9}>
            <LinearGradient start={vec(0, 4)} end={vec(0, H)} colors={["#050403", "#0d0b09"]} />
          </RoundedRect>
          <RoundedRect x={4.5} y={4.5} width={W - 9} height={H - 10} r={8.5} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.9)" />
          {/* LED sockets: a dark cup, then the unlit LED */}
          <Points points={grid} mode="points" style="stroke" strokeCap="round" strokeWidth={pitch * 0.86} color="#0a0806" />
          <Points points={grid} mode="points" style="stroke" strokeCap="round" strokeWidth={d} color={dim} />
          {/* lit LEDs: wide halo, soft halo, the LED, its hot centre */}
          <Points points={lit} mode="points" style="stroke" strokeCap="round" strokeWidth={pitch * 2.1} color={hex} opacity={0.1} />
          <Points points={lit} mode="points" style="stroke" strokeCap="round" strokeWidth={pitch * 1.35} color={hex} opacity={0.24} />
          <Points points={lit} mode="points" style="stroke" strokeCap="round" strokeWidth={d} color={hex} />
          <Points points={lit} mode="points" style="stroke" strokeCap="round" strokeWidth={d * 0.42} color={core} />
          {/* warmth under the finger */}
          <Circle cx={tx} cy={ty} r={fingerR} opacity={fingerGlow}>
            <RadialGradient c={fingerC} r={fingerR} colors={[hex, "rgba(0,0,0,0)"]} />
          </Circle>
          {/* glass */}
          <RoundedRect x={4} y={4} width={W - 8} height={(H - 9) * 0.5} r={9}>
            <LinearGradient start={vec(0, 4)} end={vec(0, H * 0.5)} colors={["rgba(255,255,255,0.07)", "rgba(255,255,255,0)"]} />
          </RoundedRect>
          {/* screws */}
          {[
            [9, 9],
            [W - 9, 9],
            [9, H - 10],
            [W - 9, H - 10],
          ].map(([sx, sy], i) => (
            <Circle key={i} cx={sx} cy={sy} r={1.8} color="#6b6b72" />
          ))}
        </Canvas>
      ) : null}
    </View>
  );
}
