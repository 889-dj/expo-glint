import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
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

// Fold lines that fade in over the paper as it crumples. `k`: dark or light crease.
const CREASES = [
  { t: "22%", l: -80, r: 28, k: 0, h: 3 },
  { t: "48%", l: -90, r: -35, k: 1, h: 4 },
  { t: "70%", l: -60, r: 62, k: 0, h: 2 },
  { t: "35%", l: -100, r: -70, k: 0, h: 3 },
  { t: "58%", l: -70, r: 14, k: 1, h: 5 },
  { t: "12%", l: -70, r: -20, k: 1, h: 3 },
  { t: "82%", l: -90, r: -55, k: 0, h: 3 },
] as const;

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

  const gone = useCallback(
    (id: string) => {
      setList((l) => l.filter((x) => x.id !== id));
      onDelete?.(id);
    },
    [onDelete],
  );

  return (
    <View style={[{ width, height: H }, style]}>
      <Bin near={near} gulp={gulp} color={binColor} left={(width - BIN_W) / 2} top={binTop} />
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
  onGone: (id: string) => void;
};

function Row({ item, index, W, rowH, step, thresh, ballSize, mouthY, paper, ink, muted, near, gulp, onGone }: RowProps) {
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
        { rotate: `${sgn * (e * 70 + t * 540)}deg` },
        { scale: 1 - 0.5 * t },
      ],
    };
  });

  const paperStyle = useAnimatedStyle(() => {
    const cc = c.value;
    const e = 1 - (1 - cc) * (1 - cc);
    const w = W + (B - W) * e;
    const h = rowH + (B - rowH) * e;
    return { width: w, height: h, borderRadius: Math.min(h / 2, 14 + (B / 2 - 14) * e) };
  });
  const contentStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - c.value * 2.2) }));
  const creaseStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, (c.value - 0.08) / 0.5)) }));
  const shadeStyle = useAnimatedStyle(() => ({ opacity: c.value * 0.9 }));
  const glintStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, c.value - 0.5) * 1.4 }));

  return (
    <Animated.View
      style={[styles.row, { width: W, height: rowH }, rowStyle]}
      onTouchStart={down}
      onTouchMove={move}
      onTouchEnd={up}
      onTouchCancel={up}
    >
      <Animated.View style={[styles.paper, { backgroundColor: paper }, paperStyle]}>
        <Animated.View style={[styles.content, { width: W, height: rowH, marginLeft: -W / 2, marginTop: -rowH / 2 }, contentStyle]}>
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
        </Animated.View>

        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, creaseStyle]}>
          {CREASES.map((cr, i) => (
            <View
              key={i}
              style={{
                position: "absolute",
                top: cr.t,
                left: cr.l,
                width: 260,
                height: cr.h,
                backgroundColor: cr.k ? "rgba(255,255,255,0.75)" : "rgba(0,0,0,0.2)",
                transform: [{ rotate: `${cr.r}deg` }],
              }}
            />
          ))}
        </Animated.View>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(0,0,0,0.17)" }, shadeStyle]} />
        <Animated.View pointerEvents="none" style={[styles.glint, glintStyle]} />
      </Animated.View>
    </Animated.View>
  );
}

function Bin({
  near,
  gulp,
  color,
  left,
  top,
}: {
  near: SharedValue<number>;
  gulp: SharedValue<number>;
  color: string;
  left: number;
  top: number;
}) {
  const open = useDerivedValue(() => withSpring(near.value, { damping: 12, stiffness: 160 }));
  const lid = useAnimatedStyle(() => ({ transform: [{ rotate: `${-open.value * 58}deg` }] }));
  const body = useAnimatedStyle(() => ({
    transform: [{ scaleY: 1 - 0.09 * gulp.value }, { scaleX: 1 + 0.06 * gulp.value }],
  }));
  return (
    <View pointerEvents="none" style={{ position: "absolute", left, top, width: BIN_W, height: BIN_H + LID_H }}>
      <Animated.View style={[styles.lid, { backgroundColor: color }, lid]}>
        <View style={styles.lidHandle} />
      </Animated.View>
      <Animated.View style={[styles.bin, { backgroundColor: color }, body]}>
        <View style={styles.rib} />
        <View style={styles.rib} />
        <View style={styles.rib} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { position: "absolute", left: 0, alignItems: "center", justifyContent: "center" },
  paper: {
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(0,0,0,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    position: "absolute",
    left: "50%",
    top: "50%",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    gap: 12,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  title: { fontSize: 16, fontWeight: "600" },
  sub: { fontSize: 12, marginTop: 2 },
  hint: { fontSize: 11, opacity: 0.6 },
  glint: { position: "absolute", left: 9, top: 7, width: 10, height: 10, borderRadius: 5, backgroundColor: "rgba(255,255,255,0.8)" },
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
