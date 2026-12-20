import { useRef, useState } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Blur, Canvas, Circle, LinearGradient, RadialGradient, vec } from "@shopify/react-native-skia";
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

/**
 * MagnifierLens — a round glass lens you drag over your content. Inside it the
 * content is enlarged. It is a real second copy of `children`, scaled and
 * clipped to a circle, so text and images stay sharp. Glass rim, soft shadow
 * and a highlight sit on top. The lens trails your finger with a little weight
 * and lifts while held.
 *
 * Note: `children` is rendered twice, so keep it static (no gestures, no
 * heavy animation inside).
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type MagnifierLensProps = {
  /** The content to magnify. Rendered twice. */
  children?: React.ReactNode;
  /** Magnification, 1 = none. */
  zoom?: number;
  /** Lens diameter, in px. */
  size?: number;
  /** Rim colour (a light colour looks best). */
  rimColor?: string;
  /** Drift around by itself until first touched. */
  idle?: boolean;
  style?: StyleProp<ViewStyle>;
};

const PAD = 22;

export function MagnifierLens({
  children,
  zoom = 2,
  size = 140,
  rimColor = "#ffffff",
  idle = true,
  style,
}: MagnifierLensProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const target = useSharedValue({ x: 0, y: 0 });
  const pos = useSharedValue({ x: 0, y: 0 });
  const held = useSharedValue(0);
  const touched = useRef(false);
  const lift = useSharedValue(0);
  const grab = useRef({ dx: 0, dy: 0 });
  const boxSv = useSharedValue({ w: 0, h: 0 });
  const r = size / 2;

  useFrameCallback((info) => {
    if (boxSv.value.w === 0) return;
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (held.value === 0 && idle && !touched.current) {
      const t = info.timeSinceFirstFrame / 1000;
      const { w, h } = boxSv.value;
      target.value = { x: w * (0.5 + 0.28 * Math.sin(t * 0.5)), y: h * (0.5 + 0.22 * Math.sin(t * 0.37 + 1.1)) };
    }
    // Critically damped chase: weighty but never wobbles.
    const k = 1 - Math.exp(-dt * 20);
    pos.value = { x: pos.value.x + (target.value.x - pos.value.x) * k, y: pos.value.y + (target.value.y - pos.value.y) * k };
  });

  const onLayout = (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    boxSv.value = { w, h };
    if (box.w === 0) {
      target.value = { x: w / 2, y: h / 2 };
      pos.value = { x: w / 2, y: h / 2 };
    }
    setBox({ w, h });
  };

  const clampPt = (px: number, py: number) => ({
    x: Math.min(Math.max(px, 0), box.w),
    y: Math.min(Math.max(py, 0), box.h),
  });

  const down = (e: GestureResponderEvent) => {
    touched.current = true;
    const { locationX, locationY } = e.nativeEvent;
    const p = pos.value;
    const inside = Math.hypot(locationX - p.x, locationY - p.y) <= r;
    // Grab the lens where you touched it; touching elsewhere pulls it to your finger.
    grab.current = inside ? { dx: p.x - locationX, dy: p.y - locationY } : { dx: 0, dy: 0 };
    target.value = clampPt(locationX + grab.current.dx, locationY + grab.current.dy);
    held.value = 1;
    lift.value = withSpring(1, { damping: 16, stiffness: 220 });
  };
  const move = (e: GestureResponderEvent) => {
    const { locationX, locationY } = e.nativeEvent;
    target.value = clampPt(locationX + grab.current.dx, locationY + grab.current.dy);
  };
  const up = () => {
    held.value = 0;
    lift.value = withSpring(0, { damping: 20, stiffness: 180 });
  };

  const lensStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pos.value.x - r }, { translateY: pos.value.y - r }, { scale: 1 + 0.06 * lift.value }],
  }));
  // Put the content point under the lens centre at the lens centre, scaled by `zoom`.
  const innerStyle = useAnimatedStyle(() => {
    const cx = boxSv.value.w / 2;
    const cy = boxSv.value.h / 2;
    return {
      transform: [
        { translateX: r - cx - zoom * (pos.value.x - cx) },
        { translateY: r - cy - zoom * (pos.value.y - cy) },
        { scale: zoom },
      ],
    };
  });
  const shadowStyle = useAnimatedStyle(() => ({ opacity: 0.7 + 0.3 * lift.value }));

  const cvs = size + PAD * 2;
  const c = cvs / 2;

  return (
    <View
      style={[styles.root, style]}
      onLayout={onLayout}
      onTouchStart={down}
      onTouchMove={move}
      onTouchEnd={up}
      onTouchCancel={up}
    >
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {children}
      </View>
      {box.w > 0 ? (
        <Animated.View pointerEvents="none" style={[styles.lens, { width: size, height: size }, lensStyle]}>
          <Animated.View style={[styles.canvasPad, { width: cvs, height: cvs }, shadowStyle]}>
            <Canvas style={StyleSheet.absoluteFill}>
              <Circle cx={c} cy={c + 10} r={r - 2} color="rgba(0,0,0,0.4)">
                <Blur blur={12} />
              </Circle>
            </Canvas>
          </Animated.View>
          <View style={[styles.clip, { width: size, height: size, borderRadius: r }]}>
            <Animated.View style={[{ width: box.w, height: box.h }, innerStyle]}>{children}</Animated.View>
          </View>
          <View style={[styles.canvasPad, { width: cvs, height: cvs }]}>
            <Canvas style={StyleSheet.absoluteFill}>
              {/* glass body: a touch of light in the middle, darker toward the edge */}
              <Circle cx={c} cy={c} r={r}>
                <RadialGradient c={vec(c, c)} r={r} colors={["rgba(255,255,255,0.05)", "rgba(255,255,255,0)", "rgba(0,0,0,0.22)"]} positions={[0, 0.7, 1]} />
              </Circle>
              {/* rim */}
              <Circle cx={c} cy={c} r={r - 2.5} style="stroke" strokeWidth={5} opacity={0.9}>
                <LinearGradient start={vec(c - r, c - r)} end={vec(c + r, c + r)} colors={[rimColor, "rgba(255,255,255,0.15)", rimColor]} positions={[0, 0.5, 1]} />
              </Circle>
              <Circle cx={c} cy={c} r={r - 5.5} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.25)" />
              {/* highlight */}
              <Circle cx={c - r * 0.42} cy={c - r * 0.5} r={r * 0.3}>
                <RadialGradient c={vec(c - r * 0.42, c - r * 0.5)} r={r * 0.3} colors={["rgba(255,255,255,0.7)", "rgba(255,255,255,0)"]} />
              </Circle>
            </Canvas>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  lens: { position: "absolute", left: 0, top: 0 },
  clip: { overflow: "hidden", position: "absolute", left: 0, top: 0 },
  canvasPad: { position: "absolute", left: -PAD, top: -PAD },
});
