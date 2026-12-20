import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Dimensions,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, Path, Skia } from "@shopify/react-native-skia";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withSpring } from "react-native-reanimated";

/**
 * ZipperToggle — drag the zipper pull along the top to unzip a section. The
 * teeth part behind the slider and the fabric peels open to reveal `children`;
 * drag back to zip it shut. Let go past halfway (or flick) and it finishes the
 * job on its own.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type ZipperToggleProps = {
  /** Controlled open state. */
  open?: boolean;
  defaultOpen?: boolean;
  onChange?: (open: boolean) => void;
  /** Revealed inside the opening. */
  children?: ReactNode;
  height?: number;
  /** Fabric colour. */
  color?: string;
  teethColor?: string;
  pullColor?: string;
  /** Background of the revealed section. */
  contentColor?: string;
  style?: StyleProp<ViewStyle>;
};

const SLIDER_W = 30;
const PAD = 8;
const MARGIN = 14; // fabric left above/below a fully open mouth
const TOOTH_H = 8;
const COL_W = 9;
const STEP = 5;
const HIT_W = 60;
const HIT_H = 96;

/** Opening height (px) at column x, for a slider at cx. Wedge-shaped. */
function gapAt(x: number, cx: number, maxGap: number, ramp: number) {
  "worklet";
  const t = Math.min(Math.max((cx - x) / ramp, 0), 1);
  return maxGap * t * t * (3 - 2 * t);
}

function fabricPath(W: number, H: number, cx: number, maxGap: number, ramp: number, top: boolean) {
  "worklet";
  const b = Skia.PathBuilder.Make();
  const yc = H / 2;
  const edge = top ? 0 : H;
  b.moveTo(0, edge);
  b.lineTo(W, edge);
  for (let x = W; x >= 0; x -= STEP) {
    const g = gapAt(x, cx, maxGap, ramp) / 2;
    b.lineTo(x, top ? yc - g : yc + g);
  }
  b.lineTo(0, top ? yc - gapAt(0, cx, maxGap, ramp) / 2 : yc + gapAt(0, cx, maxGap, ramp) / 2);
  b.close();
  return b.detach();
}

function teethPath(W: number, H: number, cx: number, maxGap: number, ramp: number) {
  "worklet";
  const b = Skia.PathBuilder.Make();
  const yc = H / 2;
  const n = Math.floor(W / COL_W);
  const tw = COL_W * 0.78;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * COL_W + (W - n * COL_W) / 2;
    const g = gapAt(x, cx, maxGap, ramp) / 2;
    if (i % 2 === 0) b.addRect(Skia.XYWHRect(x - tw / 2, yc - g - 1, tw, TOOTH_H + 1));
    else b.addRect(Skia.XYWHRect(x - tw / 2, yc + g - TOOTH_H, tw, TOOTH_H + 1));
  }
  return b.detach();
}

export function ZipperToggle({
  open,
  defaultOpen = false,
  onChange,
  children,
  height = 180,
  color = "#52525b",
  teethColor = "#e4e4e7",
  pullColor = "#f59e0b",
  contentColor = "#1e1b4b",
  style,
}: ZipperToggleProps) {
  const [width, setWidth] = useState(() => Dimensions.get("window").width - 48);
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = open ?? inner;

  const travel = Math.max(width - SLIDER_W - PAD * 2, 1);
  const progress = useSharedValue(isOpen ? 1 : 0); // 0 zipped ... 1 open
  const grab = useSharedValue(0);
  const startOffset = useRef(0);
  const moved = useRef(0);
  const startX = useRef(0);
  const last = useRef({ x: 0, t: 0, v: 0 });

  const commit = useCallback(
    (next: boolean) => {
      if (open === undefined) setInner(next);
      onChange?.(next);
    },
    [open, onChange],
  );

  // Follow the open state (controlled changes, or after a release).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      progress.value = isOpen ? 1 : 0;
      return;
    }
    progress.value = withSpring(isOpen ? 1 : 0, { damping: 24, stiffness: 190, mass: 1, overshootClamping: true });
  }, [isOpen, progress]);

  const onStart = (e: GestureResponderEvent) => {
    startOffset.current = e.nativeEvent.pageX - progress.value * travel;
    moved.current = 0;
    startX.current = e.nativeEvent.pageX;
    last.current = { x: e.nativeEvent.pageX, t: Date.now(), v: 0 };
    grab.value = withSpring(1, { damping: 20, stiffness: 300, overshootClamping: true });
  };
  const onMove = (e: GestureResponderEvent) => {
    const px = e.nativeEvent.pageX;
    progress.value = Math.min(Math.max((px - startOffset.current) / travel, 0), 1);
    moved.current = Math.max(moved.current, Math.abs(px - startX.current));
    const now = Date.now();
    const dt = now - last.current.t;
    if (dt > 0) last.current = { x: px, t: now, v: (px - last.current.x) / dt };
  };
  const onEnd = () => {
    grab.value = withSpring(0, { damping: 20, stiffness: 300, overshootClamping: true });
    const v = Date.now() - last.current.t > 80 ? 0 : last.current.v; // paused before release: no flick
    const p = progress.value;
    let next: boolean;
    if (moved.current < 4) next = !isOpen; // a tap on the pull
    else if (Math.abs(v) > 0.5) next = v > 0;
    else next = p > 0.5;
    if (next === isOpen) {
      progress.value = withSpring(next ? 1 : 0, { damping: 24, stiffness: 190, mass: 1, overshootClamping: true });
    } else {
      commit(next);
    }
  };

  const maxGap = Math.max(height - MARGIN * 2, 10);
  const ramp = Math.max(Math.min(130, width * 0.45), 1);
  const cxOf = (p: number) => {
    "worklet";
    return PAD + SLIDER_W / 2 + p * travel;
  };

  const topPath = useDerivedValue(() => fabricPath(width, height, cxOf(progress.value), maxGap, ramp, true), [width, height, travel]);
  const botPath = useDerivedValue(() => fabricPath(width, height, cxOf(progress.value), maxGap, ramp, false), [width, height, travel]);
  const teeth = useDerivedValue(() => teethPath(width, height, cxOf(progress.value), maxGap, ramp), [width, height, travel]);

  const pull = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * travel }, { scale: 1 + grab.value * 0.08 }],
  }), [travel]);

  return (
    <View
      style={[styles.box, { height, backgroundColor: contentColor }, style]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      <View style={styles.content} pointerEvents="box-none">
        {children ?? <Text style={styles.defaultText}>Surprise inside</Text>}
      </View>

      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Path path={topPath} color={color} />
        <Path path={botPath} color={color} />
        <Path path={topPath} color="rgba(0,0,0,0.35)" style="stroke" strokeWidth={1.5} />
        <Path path={botPath} color="rgba(0,0,0,0.35)" style="stroke" strokeWidth={1.5} />
        <Path path={teeth} color={teethColor} />
      </Canvas>

      <Animated.View
        style={[
          styles.hit,
          { left: PAD + SLIDER_W / 2 - HIT_W / 2, top: height / 2 - HIT_H / 2, width: HIT_W, height: HIT_H },
          pull,
        ]}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
        accessible
        accessibilityRole="switch"
        accessibilityLabel="Zipper"
        accessibilityState={{ checked: isOpen }}
        onAccessibilityTap={() => commit(!isOpen)}
      >
        <View pointerEvents="none" style={[styles.slider, { backgroundColor: pullColor }]}>
          <View style={styles.sliderSlot} />
        </View>
        <View pointerEvents="none" style={[styles.tab, { backgroundColor: pullColor }]}>
          <View style={styles.tabHole} />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: "stretch", minWidth: 240, borderRadius: 22, overflow: "hidden" },
  content: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", padding: 18 },
  defaultText: { color: "#e0e7ff", fontSize: 18, fontWeight: "700" },
  hit: { position: "absolute", alignItems: "center" },
  slider: {
    marginTop: HIT_H / 2 - 20,
    width: SLIDER_W,
    height: 40,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  sliderSlot: { width: 6, height: 22, borderRadius: 3, backgroundColor: "rgba(0,0,0,0.28)" },
  tab: { width: 16, height: 32, borderRadius: 7, marginTop: -2, alignItems: "center", paddingTop: 5 },
  tabHole: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(0,0,0,0.3)" },
});
