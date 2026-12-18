import { useRef, useState, type ComponentRef } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, RadialGradient, RoundedRect, vec } from "@shopify/react-native-skia";
import {
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * SpotlightCard — a soft light follows your finger across the card and lights
 * up the border near it. The light glides (spring) and fades in and out.
 * Touches still reach child buttons; the card only listens.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type SpotlightCardProps = {
  children?: React.ReactNode;
  borderRadius?: number;
  backgroundColor?: string;
  borderColor?: string;
  /** Spotlight color as a 6-digit hex, e.g. "#8b5cf6". */
  spotlightColor?: string;
  /** Spotlight radius in px. */
  radius?: number;
  style?: StyleProp<ViewStyle>;
};

function rgba(hex: string, a: number) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

const FOLLOW = { damping: 22, stiffness: 220, mass: 0.7 };

export function SpotlightCard({
  children,
  borderRadius = 20,
  backgroundColor = "#111118",
  borderColor = "rgba(255,255,255,0.08)",
  spotlightColor = "#8b5cf6",
  radius = 190,
  style,
}: SpotlightCardProps) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const origin = useRef({ x: 0, y: 0 });
  const ref = useRef<ComponentRef<typeof View>>(null);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const strength = useSharedValue(0);

  const center = useDerivedValue(() => vec(x.value, y.value));
  const glow = useDerivedValue(() => strength.value);

  const onStart = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    // Re-measure each touch so scrolling parents don't skew the position.
    ref.current?.measureInWindow((wx, wy) => {
      origin.current = { x: wx, y: wy };
      x.value = pageX - wx; // jump to the finger first, then fade in
      y.value = pageY - wy;
      strength.value = withTiming(1, { duration: 220 });
    });
  };

  const onMove = (e: GestureResponderEvent) => {
    x.value = withSpring(e.nativeEvent.pageX - origin.current.x, FOLLOW);
    y.value = withSpring(e.nativeEvent.pageY - origin.current.y, FOLLOW);
  };

  const onEnd = () => {
    strength.value = withTiming(0, { duration: 500 });
  };

  return (
    <View
      ref={ref}
      collapsable={false}
      style={[
        {
          borderRadius,
          backgroundColor,
          borderColor,
          borderWidth: StyleSheet.hairlineWidth,
          overflow: "hidden",
        },
        style,
      ]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      {size.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <RoundedRect x={0} y={0} width={size.w} height={size.h} r={borderRadius} opacity={glow}>
            <RadialGradient
              c={center}
              r={radius}
              colors={[rgba(spotlightColor, 0.3), rgba(spotlightColor, 0)]}
            />
          </RoundedRect>
          <RoundedRect
            x={0.75}
            y={0.75}
            width={size.w - 1.5}
            height={size.h - 1.5}
            r={borderRadius}
            style="stroke"
            strokeWidth={1.5}
            opacity={glow}
          >
            <RadialGradient
              c={center}
              r={radius * 0.9}
              colors={[rgba(spotlightColor, 0.95), rgba(spotlightColor, 0)]}
            />
          </RoundedRect>
        </Canvas>
      ) : null}
      {children}
    </View>
  );
}
