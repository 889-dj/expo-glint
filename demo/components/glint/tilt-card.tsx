import { useRef, useState, type ComponentRef } from "react";
import { View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

/**
 * TiltCard — a card that tilts in 3D toward your finger and springs back.
 * Touches still reach child buttons; the card only listens.
 *
 * Dependencies: react-native-reanimated
 */

export type TiltCardProps = {
  children?: React.ReactNode;
  /** Maximum tilt in degrees. */
  maxTilt?: number;
  perspective?: number;
  /** Scale while touched. */
  pressedScale?: number;
  borderRadius?: number;
  backgroundColor?: string;
  style?: StyleProp<ViewStyle>;
};

const SPRING = { damping: 16, stiffness: 180, mass: 0.7 };

export function TiltCard({
  children,
  maxTilt = 14,
  perspective = 700,
  pressedScale = 1.03,
  borderRadius = 20,
  backgroundColor = "#16161f",
  style,
}: TiltCardProps) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const box = useRef({ x: 0, y: 0, w: 1, h: 1 });
  const [, force] = useState(0);
  const rx = useSharedValue(0);
  const ry = useSharedValue(0);
  const s = useSharedValue(1);

  const tiltTo = (pageX: number, pageY: number) => {
    const { x, y, w, h } = box.current;
    const nx = Math.min(Math.max((pageX - x) / w - 0.5, -0.5), 0.5);
    const ny = Math.min(Math.max((pageY - y) / h - 0.5, -0.5), 0.5);
    ry.value = withSpring(nx * 2 * maxTilt, SPRING);
    rx.value = withSpring(-ny * 2 * maxTilt, SPRING);
  };

  const onStart = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    ref.current?.measureInWindow((x, y, w, h) => {
      box.current = { x, y, w: Math.max(w, 1), h: Math.max(h, 1) };
      tiltTo(pageX, pageY);
      s.value = withSpring(pressedScale, SPRING);
      force((n) => n + 1);
    });
  };
  const onMove = (e: GestureResponderEvent) => tiltTo(e.nativeEvent.pageX, e.nativeEvent.pageY);
  const onEnd = () => {
    rx.value = withSpring(0, SPRING);
    ry.value = withSpring(0, SPRING);
    s.value = withSpring(1, SPRING);
  };

  const animated = useAnimatedStyle(() => ({
    transform: [
      { perspective },
      { rotateX: `${rx.value}deg` },
      { rotateY: `${ry.value}deg` },
      { scale: s.value },
    ],
    shadowOffset: { width: -ry.value * 1.2, height: 12 + rx.value * 1.2 },
    shadowOpacity: 0.25 + (s.value - 1) * 6,
  }));

  return (
    <Animated.View
      ref={ref as never}
      collapsable={false}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      style={[
        {
          borderRadius,
          backgroundColor,
          shadowColor: "#000",
          shadowRadius: 22,
          elevation: 8,
        },
        animated,
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}
