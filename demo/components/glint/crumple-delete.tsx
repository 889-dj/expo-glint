import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * CrumpleDelete — swipe a note sideways and it screws itself up into a paper
 * ball under your finger. Let go and the ball is lobbed into the bin at the
 * bottom, the lid pops open, the bin gulps and the rows close the gap.
 *  - Short swipe: the paper uncrumples and springs back.
 *  - Long (or fast) swipe: it is thrown away.
 *
 * Dependencies: react-native-reanimated
 */

export type CrumpleItem = { id: string; title: string; subtitle?: string; color?: string };

export type CrumpleDeleteProps = {
  /** Notes to show. The list is kept in state; `onDelete` tells you what went. */
  items?: readonly CrumpleItem[];
  onDelete?: (id: string) => void;
  /** Width of the list in px. */
  width?: number;
  rowHeight?: number;
  gap?: number;
  /** Total height. Defaults to the rows plus the bin. */
  height?: number;
  /** Size of the paper ball in px. */
  ballSize?: number;
  /** Swipe distance (px) that fully crumples the paper. */
  threshold?: number;
  paperColor?: string;
  inkColor?: string;
  mutedColor?: string;
  binColor?: string;
  /** Show a Restore button when the list is empty. */
  restorable?: boolean;
  restoreLabel?: string;
  style?: StyleProp<ViewStyle>;
};

const DEFAULT_ITEMS: CrumpleItem[] = [
  { id: "1", title: "Buy oat milk", subtitle: "Today · 6pm", color: "#f59e0b" },
  { id: "2", title: "Call mum", subtitle: "Sunday", color: "#ec4899" },
  { id: "3", title: "Renew passport", subtitle: "Before March", color: "#38bdf8" },
  { id: "4", title: "Water the plants", subtitle: "Every Friday", color: "#4ade80" },
];

// The note is cut into a grid of paper facets. Each one folds in at its own time, with its own
// spin and shade, which is what makes the ball lumpy and creased instead of a smooth circle.
const COLS = 6;
const ROWS = 3;
const rnd = (i: number, k: number) => {
  const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

const BIN_W = 60;
const BIN_H = 64;
const LID_H = 10;
const ARC = 120;

export function CrumpleDelete({
  items,
  onDelete,
  width = 320,
  rowHeight = 62,
  gap = 10,
  height,
  ballSize = 46,
  threshold,
  paperColor = "#fafaf9",
  inkColor = "#18181b",
  mutedColor = "#71717a",
  binColor = "#3f3f46",
  restorable = true,
  restoreLabel = "Restore notes",
  style,
}: CrumpleDeleteProps) {
  const initial = useRef<readonly CrumpleItem[]>(items ?? DEFAULT_ITEMS).current;
  const [list, setList] = useState<readonly CrumpleItem[]>(initial);
  const step = rowHeight + gap;
  const H = height ?? initial.length * step + BIN_H + LID_H + 26;
  const thresh = threshold ?? width * 0.38;
  const binTop = H - BIN_H - LID_H;
  const mouthY = binTop + 12;

  const near = useSharedValue(0); // a ball is close: open the lid
  const gulp = useSharedValue(0); // the bin swallowed something
  const show = useSharedValue(0); // the bin only appears once paper is being crumpled

  const gone = useCallback(
    (id: string) => {
      setList((l) => l.filter((x) => x.id !== id));
      onDelete?.(id);
    },
    [onDelete],
  );

  return (
    <View style={[{ width, height: H }, style]}>
      <Bin near={near} gulp={gulp} show={show} color={binColor} left={(width - BIN_W) / 2} top={binTop} />
      {list.map((it, i) => (
        <Row
          key={it.id}
          item={it}
          index={i}
          W={width}
          rowH={rowHeight}
          step={step}
          thresh={thresh}
          ballSize={ballSize}
          mouthY={mouthY}
          paper={paperColor}
          ink={inkColor}
          muted={mutedColor}
          near={near}
          gulp={gulp}
          show={show}
          onGone={gone}
        />
      ))}
      {list.length === 0 && restorable ? (
        <View pointerEvents="box-none" style={[styles.empty, { height: binTop }]}>
          <Text style={[styles.emptyTitle, { color: inkColor }]}>All clear</Text>
          <Pressable onPress={() => setList(initial)} style={[styles.restore, { borderColor: mutedColor }]}>
            <Text style={[styles.restoreText, { color: inkColor }]}>{restoreLabel}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

type RowProps = {
  item: CrumpleItem;
  index: number;
  W: number;
  rowH: number;
  step: number;
  thresh: number;
  ballSize: number;
  mouthY: number;
  paper: string;
  ink: string;
  muted: string;
  near: SharedValue<number>;
  gulp: SharedValue<number>;
  show: SharedValue<number>;
  onGone: (id: string) => void;
};

function Row({ item, index, W, rowH, step, thresh, ballSize, mouthY, paper, ink, muted, near, gulp, show, onGone }: RowProps) {
  const dx = useSharedValue(0); // finger offset
  const fly = useSharedValue(0); // 0..1 flight to the bin
  const x0 = useSharedValue(0); // where the flight started
  const ty = useSharedValue(0); // vertical distance to the bin mouth
  const y = useSharedValue(index * step);
  const appear = useSharedValue(0);
  const drag = useRef({ start: 0, last: 0, lastT: 0, vx: 0, dx: 0, busy: false });
  const indexRef = useRef(index);
  indexRef.current = index;
  const first = useRef(true);

  useEffect(() => {
    appear.value = withTiming(1, { duration: 320 });
  }, [appear]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    y.value = withSpring(index * step, { damping: 18, stiffness: 170 });
  }, [index, step, y]);

  // 0 flat paper … 1 ball
  const c = useDerivedValue(() =>
    Math.max(Math.min(1, Math.abs(dx.value) / thresh), Math.min(1, fly.value * 4)),
  );

  useAnimatedReaction(
    () => c.value > 0.1,
    (v, prev) => {
      if (v !== prev) show.value = v ? 1 : 0;
    },
  );
  useAnimatedReaction(
    () => c.value > 0.5,
    (v, prev) => {
      if (v !== prev) near.value = v ? 1 : 0;
    },
  );
  useAnimatedReaction(
    () => fly.value >= 0.9,
    (v, prev) => {
      if (v && !prev) {
        near.value = 0;
        show.value = withDelay(700, withTiming(0, { duration: 10 }));
        gulp.value = withSequence(withTiming(1, { duration: 70 }), withSpring(0, { damping: 4, stiffness: 300, mass: 0.5 }));
      }
    },
  );

  const fire = () => {
    const d = drag.current;
    d.busy = true;
    x0.value = d.dx;
    ty.value = mouthY - (indexRef.current * step + rowH / 2);
    fly.value = withTiming(1, { duration: 720, easing: Easing.bezier(0.35, 0, 0.6, 1) }, (done) => {
      if (done) runOnJS(onGone)(item.id);
    });
  };

  const down = (e: GestureResponderEvent) => {
    const d = drag.current;
    if (d.busy) return;
    d.start = e.nativeEvent.pageX;
    d.last = d.start;
    d.lastT = Date.now();
    d.vx = 0;
    d.dx = 0;
  };
  const move = (e: GestureResponderEvent) => {
    const d = drag.current;
    if (d.busy) return;
    const x = e.nativeEvent.pageX;
    const now = Date.now();
    d.vx = (x - d.last) / Math.max(1, now - d.lastT);
    d.last = x;
    d.lastT = now;
    d.dx = x - d.start;
    dx.value = d.dx;
  };
  const up = () => {
    const d = drag.current;
    if (d.busy) return;
    const a = Math.abs(d.dx);
    if (a >= thresh * 0.7 || (Math.abs(d.vx) > 0.8 && a > 36)) {
      fire();
    } else {
      dx.value = withSpring(0, { damping: 16, stiffness: 200 });
      d.dx = 0;
    }
  };

  const B = ballSize;

  const rowStyle = useAnimatedStyle(() => {
    const t = fly.value;
    const cc = c.value;
    const e = 1 - (1 - cc) * (1 - cc);
    const sgn = (x0.value !== 0 ? Math.sign(x0.value) : Math.sign(dx.value)) || 1;
    let x = dx.value;
    let yy = -cc * 6;
    if (t > 0) {
      x = x0.value * (1 - t);
      yy = ty.value * t * t - ARC * 4 * t * (1 - t);
    }
    const fade = t > 0.92 ? 1 - (t - 0.92) / 0.08 : 1;
    return {
      top: y.value,
      zIndex: cc > 0 || t > 0 ? 20 : 0,
      opacity: appear.value * fade,
      transform: [
        { translateX: x },
        { translateY: yy },
        { rotate: `${sgn * (e * 24 + t * 540)}deg` },
        { scale: 1 - 0.5 * t },
      ],
    };
  });

  const contentStyle = useAnimatedStyle(() => ({ opacity: Math.max(0.25, 1 - c.value * 0.75) }));

  const body = (
    <View style={[styles.content, { width: W, height: rowH }]}>
      <View style={[styles.dot, { backgroundColor: item.color ?? "#a1a1aa" }]} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={[styles.title, { color: ink }]}>
          {item.title}
        </Text>
        {item.subtitle ? (
          <Text numberOfLines={1} style={[styles.sub, { color: muted }]}>
            {item.subtitle}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.hint, { color: muted }]}>‹ swipe</Text>
    </View>
  );

  const tiles = [];
  for (let r = 0; r < ROWS; r++) {
    for (let k = 0; k < COLS; k++) {
      tiles.push(
        <Facet
          key={r * COLS + k}
          i={r * COLS + k + index * 31}
          col={k}
          row={r}
          W={W}
          rowH={rowH}
          B={B}
          c={c}
          paper={paper}
          body={body}
          contentStyle={contentStyle}
        />,
      );
    }
  }

  return (
    <Animated.View
      style={[styles.row, { width: W, height: rowH }, rowStyle]}
      onTouchStart={down}
      onTouchMove={move}
      onTouchEnd={up}
      onTouchCancel={up}
    >
      <View style={styles.anchor}>{tiles}</View>
    </Animated.View>
  );
}

type FacetProps = {
  i: number;
  col: number;
  row: number;
  W: number;
  rowH: number;
  B: number;
  c: SharedValue<number>;
  paper: string;
  body: React.ReactNode;
  contentStyle: ReturnType<typeof useAnimatedStyle>;
};

function Facet({ i, col, row, W, rowH, B, c, paper, body, contentStyle }: FacetProps) {
  const tw = W / COLS;
  const th = rowH / ROWS;
  const cx0 = (col + 0.5) * tw - W / 2;
  const cy0 = (row + 0.5) * th - rowH / 2;
  // Where this facet ends up inside the ball, how late it folds, how far it turns.
  const ang = rnd(i, 1) * Math.PI * 2;
  const rad = Math.sqrt(rnd(i, 2)) * B * 0.3;
  const tx = Math.cos(ang) * rad;
  const ty = Math.sin(ang) * rad;
  const delay = rnd(i, 3) * 0.32;
  const spin = (rnd(i, 4) - 0.5) * 220;
  const shrink = 0.42 + rnd(i, 5) * 0.2;
  const dark = rnd(i, 6) > 0.42;
  const tone = 0.07 + rnd(i, 7) * 0.2;
  const R = 14;
  const tl = col === 0 && row === 0;
  const tr = col === COLS - 1 && row === 0;
  const bl = col === 0 && row === ROWS - 1;
  const br = col === COLS - 1 && row === ROWS - 1;

  const style = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, (c.value - delay) / (1 - delay)));
    const e = 1 - (1 - p) * (1 - p);
    const edge = R * (1 - e) + 2 * e;
    const inner = 2 * e;
    return {
      borderTopLeftRadius: tl ? edge : inner,
      borderTopRightRadius: tr ? edge : inner,
      borderBottomLeftRadius: bl ? edge : inner,
      borderBottomRightRadius: br ? edge : inner,
      transform: [
        { translateX: cx0 * (1 - e) + tx * e },
        { translateY: cy0 * (1 - e) + ty * e },
        { rotate: `${spin * e}deg` },
        { scale: 1 - shrink * e },
      ],
    };
  });
  const shade = useAnimatedStyle(() => {
    const p = Math.min(1, Math.max(0, (c.value - delay) / (1 - delay)));
    return { opacity: p * tone * (dark ? 1 : 0.8) };
  });

  return (
    <Animated.View
      style={[
        styles.facet,
        { width: tw + 2, height: th + 2, left: -tw / 2 - 0.5, top: -th / 2 - 0.5, backgroundColor: paper, zIndex: Math.floor(rnd(i, 8) * 6) },
        style,
      ]}
    >
      <Animated.View style={[{ position: "absolute", left: -col * tw, top: -row * th, width: W, height: rowH }, contentStyle]}>
        {body}
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: dark ? "#000" : "#fff" }, shade]}
      />
    </Animated.View>
  );
}

function Bin({
  near,
  gulp,
  show,
  color,
  left,
  top,
}: {
  near: SharedValue<number>;
  gulp: SharedValue<number>;
  show: SharedValue<number>;
  color: string;
  left: number;
  top: number;
}) {
  const open = useDerivedValue(() => withSpring(near.value, { damping: 12, stiffness: 160 }));
  const lid = useAnimatedStyle(() => ({ transform: [{ rotate: `${-open.value * 58}deg` }] }));
  const vis = useDerivedValue(() => withTiming(show.value, { duration: 240 }));
  const wrap = useAnimatedStyle(() => ({
    opacity: vis.value,
    transform: [{ translateY: (1 - vis.value) * 18 }, { scale: 0.88 + 0.12 * vis.value }],
  }));
  const body = useAnimatedStyle(() => ({
    transform: [{ scaleY: 1 - 0.09 * gulp.value }, { scaleX: 1 + 0.06 * gulp.value }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: "absolute", left, top, width: BIN_W, height: BIN_H + LID_H }, wrap]}>
      <Animated.View style={[styles.lid, { backgroundColor: color }, lid]}>
        <View style={styles.lidHandle} />
      </Animated.View>
      <Animated.View style={[styles.bin, { backgroundColor: color }, body]}>
        <View style={styles.rib} />
        <View style={styles.rib} />
        <View style={styles.rib} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { position: "absolute", left: 0, alignItems: "center", justifyContent: "center" },
  anchor: { position: "absolute", left: "50%", top: "50%", width: 0, height: 0 },
  facet: { position: "absolute", overflow: "hidden" },
  content: { flexDirection: "row", alignItems: "center", paddingHorizontal: 18, gap: 12 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  title: { fontSize: 16, fontWeight: "600" },
  sub: { fontSize: 12, marginTop: 2 },
  hint: { fontSize: 11, opacity: 0.6 },
  lid: {
    position: "absolute",
    left: -5,
    top: 0,
    width: BIN_W + 10,
    height: LID_H - 1,
    borderRadius: 5,
    alignItems: "center",
    transformOrigin: "0% 100%",
    zIndex: 2,
  },
  lidHandle: { position: "absolute", top: -5, width: 18, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.28)" },
  bin: {
    position: "absolute",
    left: 0,
    top: LID_H,
    width: BIN_W,
    height: BIN_H,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 14,
    flexDirection: "row",
    justifyContent: "space-evenly",
    paddingVertical: 10,
    transformOrigin: "50% 100%",
  },
  rib: { width: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.14)" },
  empty: { position: "absolute", left: 0, right: 0, top: 0, alignItems: "center", justifyContent: "center", gap: 14 },
  emptyTitle: { fontSize: 18, fontWeight: "700" },
  restore: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999, borderWidth: 1 },
  restoreText: { fontSize: 13, fontWeight: "600" },
});
