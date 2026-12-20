import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

/**
 * SplitFlapBoard — an airport departures board. Every character is a hinged
 * split-flap cell: the top flap falls forward in perspective, the bottom flap
 * lands and clacks, with a dark split line and little axle pins. Change the
 * text and each cell flips through the character set in order (A, B, C ...),
 * left to right and row by row, until it reaches its letter. Falling flaps
 * darken as they turn away from the light and cast a shadow on the lower half.
 * With no `text` it cycles a few destinations when you tap the board.
 *
 * Dependencies: react-native-reanimated
 */

export type SplitFlapBoardProps = {
  /** Text to show. A string is one row; an array is one string per row. Omit to cycle destinations on tap. */
  text?: string | string[];
  /** Texts to cycle through on tap (each a string or rows). Used when `text` is omitted. */
  cycle?: (string | string[])[];
  /** Number of rows. Defaults to the number of rows in the text. */
  rows?: number;
  /** Number of columns. Defaults to the longest row. */
  cols?: number;
  cellWidth?: number;
  cellHeight?: number;
  /** Character colour. */
  color?: string;
  /** Flap colour. */
  flapColor?: string;
  /** Characters a cell flips through, in order. Include a space. */
  charset?: string;
  /** Delay between one cell starting and the next, in ms. */
  stagger?: number;
  /** Time of a single flap, in ms. */
  flipMs?: number;
  /** Start blank and flip the text in on mount. */
  animateOnMount?: boolean;
  /** Fires once every cell has come to rest. */
  onSettled?: () => void;
  style?: StyleProp<ViewStyle>;
};

const DEFAULT_CHARSET = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const DEFAULT_CYCLE: string[][] = [
  ["LONDON  0945", "TOKYO   1120", "NEW YORK 1305"],
  ["PARIS   1010", "DUBAI   1215", "SYDNEY  1440"],
  ["BERLIN  0830", "LISBON  1055", "OSLO    1150"],
];
const DEFAULT_COLS = 13;
const GAP = 3;
const PAD = 12;

// ---- colour helpers --------------------------------------------------------
function rgbOf(c: string): [number, number, number] {
  let h = c.trim();
  if (h.startsWith("#")) {
    h = h.slice(1);
    if (h.length === 3) h = h.split("").map((x) => x + x).join("");
    if (h.length >= 6) {
      const n = parseInt(h.slice(0, 6), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
  }
  const m = c.match(/\d+(\.\d+)?/g);
  if (m && m.length >= 3) return [Number(m[0]), Number(m[1]), Number(m[2])];
  return [28, 28, 31];
}
function mix(c: string, target: number, amt: number) {
  const [r, g, b] = rgbOf(c);
  const f = (x: number) => Math.round(x + (target - x) * amt);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

const toRows = (t: string | string[]) => (Array.isArray(t) ? t : [t]);
const clamp01 = (v: number) => {
  "worklet";
  return Math.min(Math.max(v, 0), 1);
};

// ---- one half of a character -----------------------------------------------
type HalfProps = {
  ch: string;
  w: number;
  h: number; // full cell height
  bottom?: boolean;
  bg: string;
  color: string;
  fontSize: number;
  radius: number;
};

const Half = memo(function Half({ ch, w, h, bottom, bg, color, fontSize, radius }: HalfProps) {
  return (
    <View
      style={{
        width: w,
        height: h / 2,
        overflow: "hidden",
        backgroundColor: bg,
        borderTopLeftRadius: bottom ? 0 : radius,
        borderTopRightRadius: bottom ? 0 : radius,
        borderBottomLeftRadius: bottom ? radius : 0,
        borderBottomRightRadius: bottom ? radius : 0,
      }}
    >
      <Text
        numberOfLines={1}
        style={{
          width: w,
          height: h,
          marginTop: bottom ? -h / 2 : 0,
          lineHeight: h,
          fontSize,
          color,
          textAlign: "center",
          fontWeight: "700",
          fontFamily: "Menlo, Consolas, 'Courier New', monospace",
          includeFontPadding: false,
          textAlignVertical: "center",
        }}
      >
        {ch}
      </Text>
    </View>
  );
});

// ---- a single split-flap cell ----------------------------------------------
type CellProps = {
  target: string;
  delay: number;
  jitter: number;
  order: string[];
  blank: string;
  startChar: string;
  w: number;
  h: number;
  color: string;
  topBg: string;
  botBg: string;
  stepMs: number;
  onBusy: (busy: boolean) => void;
};

const Cell = memo(function Cell({
  target,
  delay,
  jitter,
  order,
  startChar,
  w,
  h,
  color,
  topBg,
  botBg,
  stepMs,
  onBusy,
}: CellProps) {
  const hh = h / 2;
  const persp = h * 4;
  const radius = Math.max(3, w * 0.12);
  const fontSize = Math.round(h * 0.64);

  // 0 -> 1 across one flap: first half the top flap falls, second half the bottom flap lands.
  const f = useSharedValue(1);
  const [pair, setPair] = useState({ cur: startChar, nxt: startChar });
  const curRef = useRef(startChar);
  const targetRef = useRef(target);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);
  const cfg = useRef({ order, stepMs: stepMs * jitter, onBusy });
  cfg.current = { order, stepMs: stepMs * jitter, onBusy };

  const tick = useCallback(() => {
    const { order: ord, stepMs: ms, onBusy: report } = cfg.current;
    const cur = curRef.current;
    if (cur === targetRef.current) {
      setPair({ cur, nxt: cur });
      busy.current = false;
      timer.current = null;
      report(false);
      return;
    }
    const idx = ord.indexOf(cur);
    const nxt = ord[(idx + 1) % ord.length];
    setPair({ cur, nxt });
    f.value = 0;
    f.value = withTiming(1, { duration: ms, easing: Easing.linear });
    curRef.current = nxt;
    timer.current = setTimeout(tick, ms);
  }, [f]);

  useEffect(() => {
    targetRef.current = target;
    if (busy.current || curRef.current === target) return;
    busy.current = true;
    cfg.current.onBusy(true);
    timer.current = setTimeout(tick, delay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      cancelAnimation(f);
    },
    [f],
  );

  // Top flap: hinged on the centre line, falls toward you with gravity (ease-in).
  const topFlap = useAnimatedStyle(() => {
    const t = clamp01(f.value * 2);
    return {
      opacity: f.value < 0.5 ? 1 : 0,
      transform: [{ translateY: hh / 2 }, { perspective: persp }, { rotateX: `${-90 * t * t}deg` }, { translateY: -hh / 2 }],
    };
  });
  const topShade = useAnimatedStyle(() => ({ opacity: 0.7 * clamp01(f.value * 2) }));

  // Bottom flap: swings down from folded, lands on the lower half with one tiny rebound.
  const botFlap = useAnimatedStyle(() => {
    const t = clamp01((f.value - 0.5) * 2);
    const land = 0.78;
    const a = t < land ? 90 * (1 - (t / land) * (t / land)) : 5 * Math.sin(((t - land) / (1 - land)) * Math.PI);
    return {
      opacity: f.value >= 0.5 ? 1 : 0,
      transform: [{ translateY: -hh / 2 }, { perspective: persp }, { rotateX: `${a}deg` }, { translateY: hh / 2 }],
    };
  });
  const botShade = useAnimatedStyle(() => {
    const t = clamp01((f.value - 0.5) * 2);
    return { opacity: 0.55 * (1 - Math.min(t / 0.78, 1)) };
  });
  // Shadow the falling top flap throws on the lower half, gone once the new flap lands.
  const lowerShadow = useAnimatedStyle(() => {
    const v = f.value;
    return { opacity: v < 0.5 ? v * 2 * 0.5 : Math.max(0, 0.5 * (1 - (v - 0.5) * 3)) };
  });

  return (
    <View style={{ width: w, height: h }}>
      {/* new character's top half sits behind the falling flap */}
      <View style={styles.abs}>
        <Half ch={pair.nxt} w={w} h={h} bg={topBg} color={color} fontSize={fontSize} radius={radius} />
      </View>
      {/* old character's bottom half stays until the new flap covers it */}
      <View style={[styles.abs, { top: hh }]}>
        <Half ch={pair.cur} w={w} h={h} bottom bg={botBg} color={color} fontSize={fontSize} radius={radius} />
        <Animated.View pointerEvents="none" style={[styles.shade, { borderBottomLeftRadius: radius, borderBottomRightRadius: radius }, lowerShadow]} />
      </View>

      {/* falling top flap: old character, top half */}
      <Animated.View pointerEvents="none" style={[styles.abs, { height: hh }, topFlap]}>
        <Half ch={pair.cur} w={w} h={h} bg={topBg} color={color} fontSize={fontSize} radius={radius} />
        <Animated.View pointerEvents="none" style={[styles.shade, { borderTopLeftRadius: radius, borderTopRightRadius: radius }, topShade]} />
      </Animated.View>
      {/* landing bottom flap: new character, bottom half */}
      <Animated.View pointerEvents="none" style={[styles.abs, { top: hh, height: hh }, botFlap]}>
        <Half ch={pair.nxt} w={w} h={h} bottom bg={botBg} color={color} fontSize={fontSize} radius={radius} />
        <Animated.View pointerEvents="none" style={[styles.shade, { borderBottomLeftRadius: radius, borderBottomRightRadius: radius }, botShade]} />
      </Animated.View>

      {/* gloss on the top edge, then the dark split line, a lit lip under it, and the axle pins */}
      <View pointerEvents="none" style={[styles.gloss, { width: w - radius * 2, left: radius }]} />
      <View pointerEvents="none" style={[styles.split, { top: hh - 1.25 }]} />
      <View pointerEvents="none" style={[styles.lip, { top: hh + 1 }]} />
      <View pointerEvents="none" style={[styles.pin, { left: -1, top: hh - 2.5 }]} />
      <View pointerEvents="none" style={[styles.pin, { right: -1, top: hh - 2.5 }]} />
    </View>
  );
});

// ---- the board ---------------------------------------------------------------
export function SplitFlapBoard({
  text,
  cycle,
  rows,
  cols,
  cellWidth = 24,
  cellHeight = 38,
  color = "#ffd24a",
  flapColor = "#1d1d21",
  charset = DEFAULT_CHARSET,
  stagger = 30,
  flipMs = 60,
  animateOnMount = true,
  onSettled,
  style,
}: SplitFlapBoardProps) {
  const sequence = cycle ?? (text === undefined ? DEFAULT_CYCLE : undefined);
  const [step, setStep] = useState(0);
  const source: string | string[] = text ?? (sequence ? sequence[step % sequence.length] : "");

  const order = useMemo(() => Array.from(new Set(Array.from(charset))), [charset]);
  const blank = order.includes(" ") ? " " : order[0];

  const srcRows = toRows(source);
  const nRows = rows ?? Math.max(srcRows.length, 1);
  const nCols = cols ?? (text === undefined && !cycle ? DEFAULT_COLS : Math.max(1, ...srcRows.map((r) => r.length)));
  const hasLower = order.some((c) => c !== c.toUpperCase());
  const grid = useMemo(() => {
    const out: string[] = [];
    for (let r = 0; r < nRows; r++) {
      const line = srcRows[r] ?? "";
      for (let c = 0; c < nCols; c++) {
        let ch = line[c] ?? " ";
        if (!hasLower) ch = ch.toUpperCase();
        out.push(order.includes(ch) ? ch : blank);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcRows.join("\n"), nRows, nCols, order, blank, hasLower]);

  // Settle tracking: count cells that are still flipping.
  const busyCount = useRef(0);
  const settledCb = useRef(onSettled);
  settledCb.current = onSettled;
  const onBusy = useCallback((b: boolean) => {
    busyCount.current += b ? 1 : -1;
    if (!b && busyCount.current <= 0) {
      busyCount.current = 0;
      settledCb.current?.();
    }
  }, []);

  const topBg = flapColor;
  const botBg = useMemo(() => mix(flapColor, 0, 0.22), [flapColor]);
  const housing = useMemo(() => mix(flapColor, 0, 0.62), [flapColor]);
  const rim = useMemo(() => mix(flapColor, 255, 0.16), [flapColor]);

  const { width: winW } = useWindowDimensions();
  const boardW = nCols * cellWidth + (nCols - 1) * GAP + PAD * 2;
  const boardH = nRows * cellHeight + (nRows - 1) * GAP + PAD * 2;
  const scale = Math.min(1, Math.max(0.3, (winW - 24) / boardW));

  const advance = () => {
    if (text === undefined && sequence) setStep((s) => (s + 1) % sequence.length);
  };

  const label = srcRows.join(", ");

  return (
    <View style={[{ width: boardW * scale, height: boardH * scale }, style]}>
      <Pressable
        onPress={advance}
        accessibilityRole="text"
        accessibilityLabel={label}
        style={[
          styles.board,
          {
            width: boardW,
            height: boardH,
            padding: PAD,
            backgroundColor: housing,
            borderColor: rim,
            transform: [{ scale }],
            transformOrigin: "0% 0%",
          },
        ]}
      >
        {Array.from({ length: nRows }, (_, r) => (
          <View key={r} style={{ flexDirection: "row", marginTop: r === 0 ? 0 : GAP }}>
            {Array.from({ length: nCols }, (_, c) => {
              const i = r * nCols + c;
              return (
                <View key={c} style={{ marginLeft: c === 0 ? 0 : GAP }}>
                  <Cell
                    target={grid[i]}
                    delay={i * stagger}
                    jitter={0.88 + ((i * 7919) % 25) / 100}
                    order={order}
                    blank={blank}
                    startChar={animateOnMount ? blank : grid[i]}
                    w={cellWidth}
                    h={cellHeight}
                    color={color}
                    topBg={topBg}
                    botBg={botBg}
                    stepMs={flipMs}
                    onBusy={onBusy}
                  />
                </View>
              );
            })}
          </View>
        ))}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  board: {
    borderRadius: 14,
    borderWidth: 1.5,
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  abs: { position: "absolute", left: 0, top: 0 },
  shade: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundColor: "#000" },
  gloss: { position: "absolute", top: 0.5, height: 1, backgroundColor: "rgba(255,255,255,0.14)" },
  split: { position: "absolute", left: 0, right: 0, height: 2.5, backgroundColor: "#050506" },
  lip: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: "rgba(255,255,255,0.07)" },
  pin: { position: "absolute", width: 5, height: 5, borderRadius: 2.5, backgroundColor: "#3a3a40", borderWidth: 0.75, borderColor: "#0a0a0c" },
});
