import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  Dimensions,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * ToastStack — notifications stack like cards with depth. Touch and hold to
 * fan them out (timers pause), swipe sideways to dismiss, otherwise each one
 * auto-dismisses. Use a `toasts` prop, the `useToasts` hook, or the ref API.
 *
 * Dependencies: react-native-reanimated
 */

export type ToastItem = {
  id: string;
  title: string;
  message?: string;
  /** A string (emoji) or any element. */
  icon?: ReactNode;
  /** Accent color of the icon chip. */
  color?: string;
  /** Per-toast auto-dismiss ms; 0 = sticky. Falls back to the `duration` prop. */
  duration?: number;
};

export type ToastInput = Omit<ToastItem, "id"> & { id?: string };

export type ToastStackHandle = {
  show: (toast: ToastInput) => string;
  dismiss: (id: string) => void;
  clear: () => void;
};

export type ToastStackProps = {
  /** Controlled list (oldest first). Omit to use the ref API. */
  toasts?: readonly ToastItem[];
  /** Uncontrolled initial toasts (e.g. for demos). */
  defaultToasts?: readonly ToastItem[];
  onDismiss?: (id: string) => void;
  position?: "top" | "bottom";
  /** Auto-dismiss in ms. 0 disables. */
  duration?: number;
  /** Cards visible while collapsed. */
  maxVisible?: number;
  toastHeight?: number;
  /** Distance from the screen edge. */
  offset?: number;
  style?: StyleProp<ViewStyle>;
  ref?: Ref<ToastStackHandle>;
};

/** Controlled-state helper: `const t = useToasts(); <ToastStack toasts={t.toasts} onDismiss={t.dismiss} />` */
export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const n = useRef(0);
  const show = useCallback((t: ToastInput) => {
    const id = t.id ?? `toast-${++n.current}`;
    setToasts((l) => [...l.filter((x) => x.id !== id), { ...t, id }]);
    return id;
  }, []);
  const dismiss = useCallback((id: string) => setToasts((l) => l.filter((x) => x.id !== id)), []);
  const clear = useCallback(() => setToasts([]), []);
  return { toasts, show, dismiss, clear };
}

const SPRING = { stiffness: 320, damping: 30, mass: 0.7, overshootClamping: true };
const PEEK = 10;
const GAP = 8;
const MAX_FAN = 5;
const SWIPE = 90;

type CardProps = {
  toast: ToastItem;
  index: number;
  count: number;
  height: number;
  dir: 1 | -1;
  place: "top" | "bottom";
  maxVisible: number;
  expanded: SharedValue<number>;
  paused: boolean;
  duration: number;
  onTouchBegin: () => void;
  onTouchFinish: () => void;
  onRemove: (id: string) => void;
};

const Card = memo(function Card({
  toast,
  index,
  count,
  height,
  dir,
  place,
  maxVisible,
  expanded,
  paused,
  duration,
  onTouchBegin,
  onTouchFinish,
  onRemove,
}: CardProps) {
  const idx = useSharedValue(index);
  const appear = useSharedValue(0);
  const dragX = useSharedValue(0);
  const gone = useSharedValue(0);
  const start = useRef({ x: 0, y: 0 });
  const leaving = useRef(false);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    appear.value = withSpring(1, SPRING);
  }, [appear]);
  useEffect(() => {
    idx.value = withSpring(index, SPRING);
  }, [index, idx]);

  const leave = useCallback(
    (sign: number) => {
      if (leaving.current) return;
      leaving.current = true;
      if (sign !== 0) dragX.value = withTiming(sign * Dimensions.get("window").width, { duration: 220 });
      gone.value = withTiming(1, { duration: 220 });
      exitTimer.current = setTimeout(() => onRemove(toast.id), 230);
    },
    [dragX, gone, onRemove, toast.id],
  );

  // Auto-dismiss that survives pausing: track remaining time.
  const remaining = useRef(toast.duration ?? duration);
  const startedAt = useRef(0);
  const total = toast.duration ?? duration;
  useEffect(() => {
    if (total <= 0 || paused) return;
    startedAt.current = Date.now();
    const t = setTimeout(() => leave(0), Math.max(remaining.current, 0));
    return () => {
      clearTimeout(t);
      remaining.current -= Date.now() - startedAt.current;
    };
  }, [paused, total, leave]);

  useEffect(
    () => () => {
      if (exitTimer.current) clearTimeout(exitTimer.current);
    },
    [],
  );

  const onStart = (e: GestureResponderEvent) => {
    start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
    onTouchBegin();
  };
  const onMove = (e: GestureResponderEvent) => {
    if (leaving.current) return;
    dragX.value = e.nativeEvent.pageX - start.current.x;
  };
  const onEnd = () => {
    if (!leaving.current) {
      if (Math.abs(dragX.value) > SWIPE) leave(Math.sign(dragX.value));
      else dragX.value = withSpring(0, SPRING);
    }
    onTouchFinish();
  };

  const style = useAnimatedStyle(() => {
    const e = expanded.value;
    const p = idx.value;
    const ty = dir * p * (PEEK * (1 - e) + (height + GAP) * e);
    const scale = 1 - p * 0.05 * (1 - e);
    const over = Math.min(Math.max(p - (maxVisible - 1), 0), 1);
    const fade = 1 - over * (1 - e);
    const enter = 1 - appear.value;
    return {
      opacity: fade * appear.value * (1 - gone.value),
      transform: [
        { translateY: ty - dir * enter * 36 },
        { translateX: dragX.value },
        { rotate: `${dragX.value / 40}deg` },
        { scale },
      ],
    };
  });

  return (
    <Animated.View
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      style={[
        styles.card,
        place === "top" ? { top: 0 } : { bottom: 0 },
        { height, zIndex: count - index },
        style,
      ]}
    >
      <View style={[styles.chip, { backgroundColor: toast.color ?? "#a78bfa" }]}>
        {typeof toast.icon === "string" || toast.icon == null ? (
          <Text style={styles.chipText}>{toast.icon ?? "✦"}</Text>
        ) : (
          toast.icon
        )}
      </View>
      <View style={styles.body}>
        <Text style={styles.title} numberOfLines={1}>
          {toast.title}
        </Text>
        {toast.message ? (
          <Text style={styles.message} numberOfLines={1}>
            {toast.message}
          </Text>
        ) : null}
      </View>
    </Animated.View>
  );
});

export function ToastStack({
  toasts,
  defaultToasts,
  onDismiss,
  position = "top",
  duration = 4000,
  maxVisible = 3,
  toastHeight = 64,
  offset = 56,
  style,
  ref,
}: ToastStackProps) {
  const [own, setOwn] = useState<ToastItem[]>(() => [...(defaultToasts ?? [])]);
  const n = useRef(0);
  const list = toasts ?? own;
  const [paused, setPaused] = useState(false);
  const expanded = useSharedValue(0);
  const collapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dir: 1 | -1 = position === "top" ? 1 : -1;

  const remove = useCallback(
    (id: string) => {
      if (toasts === undefined) setOwn((l) => l.filter((x) => x.id !== id));
      onDismiss?.(id);
    },
    [toasts, onDismiss],
  );

  useImperativeHandle(
    ref,
    () => ({
      show: (t) => {
        const id = t.id ?? `toast-${++n.current}`;
        setOwn((l) => [...l.filter((x) => x.id !== id), { ...t, id }]);
        return id;
      },
      dismiss: (id) => setOwn((l) => l.filter((x) => x.id !== id)),
      clear: () => setOwn([]),
    }),
    [],
  );

  useEffect(
    () => () => {
      if (collapseTimer.current) clearTimeout(collapseTimer.current);
    },
    [],
  );

  const begin = useCallback(() => {
    if (collapseTimer.current) clearTimeout(collapseTimer.current);
    setPaused(true);
    expanded.value = withSpring(1, SPRING);
  }, [expanded]);
  const finish = useCallback(() => {
    if (collapseTimer.current) clearTimeout(collapseTimer.current);
    collapseTimer.current = setTimeout(() => {
      setPaused(false);
      expanded.value = withSpring(0, SPRING);
    }, 450);
  }, [expanded]);

  // Newest first = front of the stack.
  const shown = list.slice(-MAX_FAN).reverse();
  const fanH = toastHeight + Math.max(shown.length - 1, 0) * (toastHeight + GAP);

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        position === "top" ? { top: offset } : { bottom: offset },
        { height: Math.max(fanH, toastHeight) },
        style,
      ]}
    >
      {shown.map((t, i) => (
        <Card
          key={t.id}
          toast={t}
          index={i}
          count={shown.length}
          height={toastHeight}
          dir={dir}
          place={position}
          maxVisible={maxVisible}
          expanded={expanded}
          paused={paused}
          duration={duration}
          onTouchBegin={begin}
          onTouchFinish={finish}
          onRemove={remove}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16 },
  card: {
    position: "absolute",
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: "#27272a",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  chip: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  chipText: { fontSize: 18 },
  body: { flex: 1 },
  title: { color: "#fafafa", fontSize: 15, fontWeight: "700" },
  message: { color: "#a1a1aa", fontSize: 13, marginTop: 2 },
});
