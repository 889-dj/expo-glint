import { useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Group,
  RoundedRect,
  SweepGradient,
  useClock,
  vec,
} from "@shopify/react-native-skia";
import { useDerivedValue } from "react-native-reanimated";

/**
 * BorderBeam — a comet of light that travels around a card's border, with a
 * soft glow. Drawn with Skia; children render normally on top.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type BorderBeamProps = {
  children?: React.ReactNode;
  borderRadius?: number;
  borderWidth?: number;
  /** Tail color of the beam (6-digit hex). */
  color?: string;
  /** Head color of the beam (6-digit hex). */
  colorTo?: string;
  /** Time for one lap, in ms. */
  duration?: number;
  /** Beam length as a fraction of a lap, 0–1. */
  length?: number;
  /** Add a blurred glow behind the beam. */
  glow?: boolean;
  backgroundColor?: string;
  restingBorderColor?: string;
  style?: StyleProp<ViewStyle>;
};

function rgba(hex: string, a: number) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export function BorderBeam({
  children,
  borderRadius = 20,
  borderWidth = 2,
  color = "#8b5cf6",
  colorTo = "#38bdf8",
  duration = 3600,
  length = 0.3,
  glow = true,
  backgroundColor = "#0e0e16",
  restingBorderColor = "rgba(255,255,255,0.07)",
  style,
}: BorderBeamProps) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const clock = useClock();
  const angle = useDerivedValue(() => ((clock.value % duration) / duration) * Math.PI * 2);
  const transform = useDerivedValue(() => [{ rotate: angle.value }]);

  const b = Math.min(Math.max(length, 0.05), 0.9);
  const colors = [
    rgba(color, 0),
    rgba(color, 0),
    color,
    colorTo,
    rgba(colorTo, 0),
  ];
  const positions = [0, 1 - b, 1 - b * 0.4, 0.995, 1];

  const w = size.w;
  const h = size.h;
  const inset = borderWidth / 2;
  const origin = vec(w / 2, h / 2);

  return (
    <View
      style={[
        {
          borderRadius,
          backgroundColor,
          borderWidth: StyleSheet.hairlineWidth * 2,
          borderColor: restingBorderColor,
        },
        style,
      ]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Group transform={transform} origin={origin}>
            {glow ? (
              <RoundedRect
                x={inset}
                y={inset}
                width={w - borderWidth}
                height={h - borderWidth}
                r={borderRadius}
                style="stroke"
                strokeWidth={borderWidth * 2.5}
                opacity={0.55}
              >
                <SweepGradient c={origin} colors={colors} positions={positions} />
                <Blur blur={7} />
              </RoundedRect>
            ) : null}
            <RoundedRect
              x={inset}
              y={inset}
              width={w - borderWidth}
              height={h - borderWidth}
              r={borderRadius}
              style="stroke"
              strokeWidth={borderWidth}
            >
              <SweepGradient c={origin} colors={colors} positions={positions} />
            </RoundedRect>
          </Group>
        </Canvas>
      ) : null}
      {children}
    </View>
  );
}
