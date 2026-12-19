import { useCallback, useEffect, useMemo, useRef } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

/**
 * ReceiptPrinter — a little thermal printer that feeds a receipt out one line
 * at a time, holds it, tears it off and starts the next.
 *  - Pull the receipt up to tear it off yourself.
 *
 * Dependencies: react-native-reanimated
 */

export type ReceiptItem = { name: string; price: number; qty?: number };

export type ReceiptPrinterProps = {
  title?: string;
  subtitle?: string;
  order?: string;
  items?: readonly ReceiptItem[];
  currency?: string;
  /** Tax rate, 0..1. */
  taxRate?: number;
  footer?: string;
  /** Receipt width in px. */
  width?: number;
  /** Lines printed per second. */
  speed?: number;
  /** How long the finished receipt waits before tearing off, in ms. */
  hold?: number;
  autoplay?: boolean;
  /** Let people pull the receipt up to tear it off. */
  tearable?: boolean;
  paperColor?: string;
  inkColor?: string;
  printerColor?: string;
  onTear?: () => void;
  style?: StyleProp<ViewStyle>;
};

const LINE = 22;
const TOP_PAD = 14;
const PRINTER_H = 58;
const TOOTH = 10;

const DEFAULT_ITEMS: ReceiptItem[] = [
  { name: "Oat latte", price: 4.5, qty: 2 },
  { name: "Almond croissant", price: 3.8 },
  { name: "Sparkling water", price: 2.2 },
  { name: "Cookie", price: 2.5, qty: 2 },
];

type Row = { kind: "title" | "text" | "rule" | "item" | "total" | "bars" | "gap"; a?: string; b?: string };

export function ReceiptPrinter({
  title = "GLINT CAFÉ",
  subtitle = "12 Shader Street",
  order = "#0427",
  items = DEFAULT_ITEMS,
  currency = "$",
  taxRate = 0.08,
  footer = "THANK YOU · COME AGAIN",
  width = 250,
  speed = 5,
  hold = 2200,
  autoplay = true,
  tearable = true,
  paperColor = "#fafaf9",
  inkColor = "#292524",
  printerColor = "#3f3f46",
  onTear,
  style,
}: ReceiptPrinterProps) {
  const rows = useMemo<Row[]>(() => {
    const money = (n: number) => `${currency}${n.toFixed(2)}`;
    const sub = items.reduce((n, it) => n + it.price * (it.qty ?? 1), 0);
    const tax = sub * taxRate;
    return [
      { kind: "title", a: title },
      { kind: "text", a: subtitle },
      { kind: "text", a: `ORDER ${order}` },
      { kind: "rule" },
      ...items.map<Row>((it) => ({
        kind: "item",
        a: `${it.qty && it.qty > 1 ? `${it.qty}× ` : ""}${it.name}`,
        b: money(it.price * (it.qty ?? 1)),
      })),
      { kind: "rule" },
      { kind: "item", a: "Subtotal", b: money(sub) },
      { kind: "item", a: `Tax ${Math.round(taxRate * 100)}%`, b: money(tax) },
      { kind: "total", a: "TOTAL", b: money(sub + tax) },
      { kind: "gap" },
      { kind: "bars" },
      { kind: "text", a: footer },
    ];
  }, [items, currency, taxRate, title, subtitle, order, footer]);

  const paperH = TOP_PAD + rows.length * LINE + 10;
  const printMs = (rows.length / speed) * 1000;
  const tearMs = 450;
  const pauseMs = 700;
  const cycle = printMs + hold + tearMs + pauseMs;

  // One timeline, in ms: printing, holding, tearing off, a short pause.
  const ph = useSharedValue(0);
  const pull = useSharedValue(0); // how far the user has pulled the paper up
  const grab = useRef({ y: 0, active: false });

  const startLoop = useCallback(() => {
    cancelAnimation(ph);
    ph.value = 0;
    if (autoplay) {
      ph.value = withRepeat(withTiming(cycle, { duration: cycle, easing: Easing.linear }), -1, false);
    } else {
      ph.value = withTiming(printMs, { duration: printMs, easing: Easing.linear });
    }
  }, [ph, autoplay, cycle, printMs]);
  useEffect(() => {
    startLoop();
    return () => cancelAnimation(ph);
  }, [startLoop, ph]);

  const afterTear = useCallback(() => {
    pull.value = 0;
    onTear?.();
    startLoop();
  }, [pull, onTear, startLoop]);

  const paper = useAnimatedStyle(() => {
    const t = ph.value;
    const f = Math.min(rows.length, (t / printMs) * rows.length);
    const whole = Math.floor(f);
    // Each line is fed with a quick ease, then the roller pauses, like the real thing.
    const u = Math.min(1, (f - whole) / 0.55);
    const eased = u * u * (3 - 2 * u);
    const feed = t >= printMs ? paperH : TOP_PAD + (whole + eased) * LINE;
    let y = -paperH + Math.min(paperH, feed);
    // A faint shudder while the roller is turning.
    const printing = t < printMs && u < 1 ? 1 : 0;
    const shake = printing * Math.sin(t * 0.09) * 0.5;
    let rot = 0;
    const tt = (t - printMs - hold) / tearMs;
    if (tt > 0) {
      const e = Math.min(1, tt);
      y -= e * e * (paperH + 120);
      rot = e * -4;
    }
    return { opacity: 1, transform: [{ translateX: shake }, { translateY: y - pull.value }, { rotate: `${rot}deg` }] };
  });

  const blink = useAnimatedStyle(() => ({
    opacity: ph.value < 300 || (ph.value < printMs && Math.floor(ph.value / 350) % 2 === 0) ? 1 : 0.35,
  }));

  const down = (e: GestureResponderEvent) => {
    if (!tearable) return;
    grab.current = { y: e.nativeEvent.pageY, active: true };
  };
  const move = (e: GestureResponderEvent) => {
    if (!grab.current.active) return;
    pull.value = Math.max(0, Math.min(paperH, grab.current.y - e.nativeEvent.pageY));
  };
  const up = () => {
    if (!grab.current.active) return;
    grab.current.active = false;
    cancelAnimation(ph);
    if (pull.value > 46) {
      pull.value = withTiming(paperH + 160, { duration: 260 }, (fin) => {
        if (fin) runOnJS(afterTear)();
      });
    } else {
      pull.value = withTiming(0, { duration: 200 });
      // Pick the timeline up from where it would be: just restart the hold.
      startLoop();
    }
  };

  const visibleH = paperH - TOOTH;

  return (
    <View style={[{ width: width + 24 }, style]}>
      <View style={[styles.printer, { backgroundColor: printerColor }]}>
        <Animated.View style={[styles.led, blink]} />
        <View style={styles.slot} />
      </View>
      {/* Paper slides out from behind the printer's slot. */}
      <View
        style={{ height: visibleH + TOOTH, marginTop: -6, marginHorizontal: 12, overflow: "hidden" }}
        onTouchStart={down}
        onTouchMove={move}
        onTouchEnd={up}
        onTouchCancel={up}
      >
        <Animated.View style={[{ width, backgroundColor: paperColor }, paper]}>
          <View style={{ height: paperH - 10, paddingTop: TOP_PAD }}>
            {rows.map((r, i) => (
              <RowView key={i} r={r} ink={inkColor} />
            ))}
          </View>
          <View style={styles.teeth}>
            {Array.from({ length: Math.ceil(width / (TOOTH * 1.4)) + 1 }, (_, i) => (
              <View
                key={i}
                style={[styles.tooth, { backgroundColor: paperColor, left: i * TOOTH * 1.4 }]}
              />
            ))}
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

function RowView({ r, ink }: { r: Row; ink: string }) {
  if (r.kind === "gap") return <View style={{ height: LINE }} />;
  if (r.kind === "rule")
    return (
      <View style={styles.row}>
        <Text style={[styles.mono, { color: ink, opacity: 0.45 }]} numberOfLines={1}>
          {"- ".repeat(40)}
        </Text>
      </View>
    );
  if (r.kind === "bars")
    return (
      <View style={[styles.row, { gap: 2 }]}>
        {Array.from({ length: 34 }, (_, i) => (
          <View key={i} style={{ width: 1 + ((i * 7) % 3), height: LINE - 4, backgroundColor: ink }} />
        ))}
      </View>
    );
  const big = r.kind === "title";
  return (
    <View style={[styles.row, { justifyContent: r.b ? "space-between" : "center" }]}>
      <Text
        style={[styles.mono, { color: ink, fontSize: big ? 15 : 11, fontWeight: big || r.kind === "total" ? "800" : "500" }]}
        numberOfLines={1}
      >
        {r.a}
      </Text>
      {r.b ? (
        <Text style={[styles.mono, { color: ink, fontWeight: r.kind === "total" ? "800" : "500" }]}>{r.b}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  printer: { height: PRINTER_H, borderRadius: 16, justifyContent: "flex-end", alignItems: "center", paddingBottom: 12, zIndex: 2 },
  led: { position: "absolute", top: 14, right: 18, width: 8, height: 8, borderRadius: 4, backgroundColor: "#4ade80" },
  slot: { width: "88%", height: 8, borderRadius: 4, backgroundColor: "#18181b" },
  row: { height: LINE, flexDirection: "row", alignItems: "center", paddingHorizontal: 14, overflow: "hidden" },
  mono: { fontSize: 11, fontFamily: "Menlo, Courier, monospace", letterSpacing: 0.4 },
  teeth: { height: TOOTH, overflow: "hidden" },
  tooth: { position: "absolute", top: -TOOTH / 2, width: TOOTH, height: TOOTH, transform: [{ rotate: "45deg" }] },
});
