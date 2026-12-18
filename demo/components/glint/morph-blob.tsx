import { useMemo, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, LinearGradient, Path, Skia, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue } from "react-native-reanimated";

/**
 * MorphBlob — a soft gradient blob that slowly changes shape. The outline is
 * rebuilt every frame on the UI thread from a few sine waves.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type MorphBlobProps = {
  size?: number;
  /** Two or more gradient colors (hex). */
  colors?: string[];
  /** How far the outline wanders from a circle, 0–0.4. */
  wobble?: number;
  /** Morph speed multiplier. */
  speed?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

const N = 14;

export function MorphBlob({
  size = 240,
  colors = ["#e4e4e7", "#52525b"],
  wobble = 0.12,
  speed = 0.7,
  style,
  children,
}: MorphBlobProps) {
  const clock = useClock();
  const gradient = useMemo(() => colors, [colors]);

  const path = useDerivedValue(() => {
    const t = (clock.value / 1000) * speed;
    const c = size / 2;
    const base = size * 0.36;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const k = (Math.sin(a * 2 + t * 0.9) + Math.sin(a * 3 - t * 0.6) * 0.5) / 1.5;
      const r = base * (1 + wobble * k);
      xs.push(c + Math.cos(a) * r);
      ys.push(c + Math.sin(a) * r);
    }
    const p = Skia.PathBuilder.Make();
    p.moveTo(xs[0], ys[0]);
    for (let i = 0; i < N; i++) {
      const i0 = (i - 1 + N) % N;
      const i2 = (i + 1) % N;
      const i3 = (i + 2) % N;
      // Catmull-Rom → cubic Bézier for a smooth closed outline.
      p.cubicTo(
        xs[i] + (xs[i2] - xs[i0]) / 6,
        ys[i] + (ys[i2] - ys[i0]) / 6,
        xs[i2] - (xs[i3] - xs[i]) / 6,
        ys[i2] - (ys[i3] - ys[i]) / 6,
        xs[i2],
        ys[i2],
      );
    }
    p.close();
    return p.build();
  });

  return (
    <View style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, style]}>
      <Canvas style={{ position: "absolute", width: size, height: size }} pointerEvents="none">
        <Path path={path}>
          <LinearGradient start={vec(0, 0)} end={vec(size, size)} colors={gradient} />
        </Path>
      </Canvas>
      {children}
    </View>
  );
}
