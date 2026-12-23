import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import { useHaptics } from "./use-haptics";

/**
 * EnvelopeOpen — a sealed paper envelope. Tap it: the flap with its wax seal
 * lifts and folds back in perspective, then the letter slides up out of the
 * pocket. Tap again and the letter drops back in and the flap closes over it.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type EnvelopeOpenProps = {
  /** Custom letter content. Replaces `title` and `message`. */
  children?: ReactNode;
  /** Heading of the default letter. */
  title?: string;
  /** Body of the default letter. */
  message?: string;
  /** Controlled open state. */
  open?: boolean;
  /** Initial state when uncontrolled. */
  defaultOpen?: boolean;
  /** Called when a tap opens the envelope. */
  onOpen?: () => void;
  /** Called when a tap closes the envelope. */
  onClose?: () => void;
  /** Envelope width in px. */
  width?: number;
  /** Envelope paper colour (#rrggbb). */
  color?: string;
  /** Colour of the lining seen inside the envelope. */
  liningColor?: string;
  /** Letter paper colour. */
  letterColor?: string;
  /** Wax seal colour (#rrggbb). */
  sealColor?: string;
  /** Feel the seal break and the flap close. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const PAD = 24;

function shade(hex: string, amt: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const to = amt < 0 ? 0 : 255;
  const a = Math.abs(amt);
  const f = (c: number) => Math.round(c + (to - c) * a);
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

const svg = (d: string) => Skia.Path.MakeFromSVGString(d)!;

export function EnvelopeOpen({
  children,
  title = "You're invited",
  message = "Dinner on the rooftop, Friday at eight. Bring nothing but yourself.",
  open,
  defaultOpen = false,
  onOpen,
  onClose,
  width = 300,
  color = "#d9b98c",
  liningColor = "#7c2d3a",
  letterColor = "#fbf7ee",
  sealColor = "#b4232f",
  haptics = true,
  style,
}: EnvelopeOpenProps) {
  const buzz = useHaptics(haptics);
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = open ?? inner;

  const W = width;
  const H = Math.round(W * 0.63);
  const flapH = Math.round(H * 0.64);
  const rise = Math.round(H * 0.8);
  const letterW = W - 26;
  const letterH = H - 14;
  const top = rise - 6; // envelope's top edge inside the component
  const sealR = Math.round(W * 0.07);
  const flapViewH = flapH + sealR + 8;

  const flap = useSharedValue(isOpen ? 1 : 0);
  const slide = useSharedValue(isOpen ? 1 : 0);
  const press = useSharedValue(0);
  const start = useRef({ x: 0, y: 0, ok: false });
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const ease = Easing.inOut(Easing.cubic);
    if (isOpen) {
      flap.value = withTiming(1, { duration: 460, easing: ease });
      slide.value = withDelay(330, withSpring(1, { damping: 15, stiffness: 110, mass: 0.9 }));
    } else {
      slide.value = withSpring(0, { damping: 20, stiffness: 170, mass: 0.8, overshootClamping: true });
      flap.value = withDelay(300, withTiming(0, { duration: 420, easing: ease }));
    }
  }, [isOpen, flap, slide]);

  const toggle = () => {
    const next = !isOpen;
    buzz(next ? "medium" : "light");
    if (open === undefined) setInner(next);
    if (next) onOpen?.();
    else onClose?.();
  };

  const paths = useMemo(() => {
    const vx = W / 2;
    const vy = H * 0.56;
    return {
      left: svg(`M 0 0 L ${vx} ${vy} L 0 ${H - 8} Z`),
      right: svg(`M ${W} 0 L ${vx} ${vy} L ${W} ${H - 8} Z`),
      bottom: svg(
        `M 0 ${H - 8} L ${vx - 14} ${vy - 6} Q ${vx} ${vy - 14} ${vx + 14} ${vy - 6} L ${W} ${H - 8} Q ${W} ${H} ${W - 8} ${H} L 8 ${H} Q 0 ${H} 0 ${H - 8} Z`,
      ),
      crease: svg(`M 0 ${H - 8} L ${vx - 14} ${vy - 6} Q ${vx} ${vy - 14} ${vx + 14} ${vy - 6} L ${W} ${H - 8}`),
      flap: svg(`M 0 0 L ${W} 0 L ${vx + 16} ${flapH - 10} Q ${vx} ${flapH + 1} ${vx - 16} ${flapH - 10} Z`),
      lining: svg(`M 12 3 L ${W - 12} 3 L ${vx + 12} ${flapH - 17} Q ${vx} ${flapH - 9} ${vx - 12} ${flapH - 17} Z`),
    };
  }, [W, H, flapH]);

  const bodyStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -(rise / 2) * (1 - slide.value) }, { scale: 1 - press.value * 0.025 }],
  }));
  const letterStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -rise * slide.value }, { rotate: `${-1.4 * slide.value}deg` }],
  }));
  const flapTransform = (a: number) => {
    "worklet";
    return [
      { perspective: 900 },
      { translateY: -flapViewH / 2 },
      { rotateX: `${a * 180}deg` },
      { translateY: flapViewH / 2 },
    ];
  };
  // Two copies of the flap: the outside sits over the pocket until it is edge-on,
  // then the inside takes over behind the letter.
  const outsideStyle = useAnimatedStyle(() => ({ opacity: flap.value < 0.5 ? 1 : 0, transform: flapTransform(flap.value) }));
  const insideStyle = useAnimatedStyle(() => ({ opacity: flap.value < 0.5 ? 0 : 1, transform: flapTransform(flap.value) }));

  const onStart = (e: GestureResponderEvent) => {
    start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, ok: true };
    press.value = withTiming(1, { duration: 90 });
  };
  const onMove = (e: GestureResponderEvent) => {
    const s = start.current;
    if (s.ok && Math.abs(e.nativeEvent.pageX - s.x) + Math.abs(e.nativeEvent.pageY - s.y) > 12) {
      s.ok = false;
      press.value = withTiming(0, { duration: 120 });
    }
  };
  const onEnd = () => {
    press.value = withSpring(0, { damping: 14, stiffness: 300 });
    if (start.current.ok) toggle();
    start.current.ok = false;
  };
  const onCancel = () => {
    start.current.ok = false;
    press.value = withTiming(0, { duration: 120 });
  };

  const full: ViewStyle = { position: "absolute", left: 0, top, width: W, height: H };
  const padded: ViewStyle = { position: "absolute", left: -PAD, top: -PAD, width: W + PAD * 2, height: H + PAD * 2 };
  const shift = [{ translateX: PAD }, { translateY: PAD }];
  const flapBox: ViewStyle = { position: "absolute", left: 0, top, width: W, height: flapViewH };
  const flapCanvas: ViewStyle = { position: "absolute", left: 0, top: 0, width: W, height: flapViewH };
  const sx = W / 2;
  const sy = flapH - 6;

  return (
    <View
      style={[{ width: W, height: top + H }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onCancel}
      accessible
      accessibilityRole="button"
      accessibilityLabel={isOpen ? "Close envelope" : "Open envelope"}
      onAccessibilityTap={toggle}
    >
      <Animated.View style={[StyleSheet.absoluteFill, bodyStyle]}>
        {/* shadow and the inside back wall */}
        <View style={full} pointerEvents="none">
          <Canvas style={padded}>
            <Group transform={shift}>
              <RoundedRect x={6} y={14} width={W - 12} height={H - 4} r={10} color="rgba(0,0,0,0.6)">
                <BlurMask blur={12} style="normal" />
              </RoundedRect>
              <RoundedRect x={0} y={0} width={W} height={H} r={8}>
                <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={[shade(liningColor, -0.45), liningColor]} />
              </RoundedRect>
            </Group>
          </Canvas>
        </View>

        <Animated.View pointerEvents="none" style={[flapBox, insideStyle]}>
          <Canvas style={flapCanvas}>
            <Path path={paths.flap} color={shade(color, -0.06)} />
            <Path path={paths.lining}>
              <LinearGradient start={vec(0, 0)} end={vec(0, flapH)} colors={[shade(liningColor, -0.25), shade(liningColor, 0.12)]} />
            </Path>
          </Canvas>
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          style={[{ position: "absolute", left: (W - letterW) / 2, top: top + 8, width: letterW, height: letterH }, letterStyle]}
        >
          <Canvas style={{ position: "absolute", left: -PAD, top: -PAD, width: letterW + PAD * 2, height: letterH + PAD * 2 }}>
            <Group transform={shift}>
              <RoundedRect x={0} y={-2} width={letterW} height={letterH} r={5} color="rgba(0,0,0,0.35)">
                <BlurMask blur={6} style="normal" />
              </RoundedRect>
              <RoundedRect x={0} y={0} width={letterW} height={letterH} r={5}>
                <LinearGradient start={vec(0, 0)} end={vec(0, letterH)} colors={[letterColor, shade(letterColor, -0.08)]} />
              </RoundedRect>
            </Group>
          </Canvas>
          <View style={styles.content}>
            {children ?? (
              <>
                <Text style={styles.title} numberOfLines={1}>
                  {title}
                </Text>
                <View style={[styles.rule, { backgroundColor: sealColor }]} />
                <Text style={styles.message} numberOfLines={4}>
                  {message}
                </Text>
              </>
            )}
          </View>
        </Animated.View>

        {/* front pocket */}
        <View style={full} pointerEvents="none">
          <Canvas style={padded}>
            <Group transform={shift}>
              <Path path={paths.left}>
                <LinearGradient start={vec(0, 0)} end={vec(W / 2, 0)} colors={[shade(color, 0.08), shade(color, -0.07)]} />
              </Path>
              <Path path={paths.right}>
                <LinearGradient start={vec(W, 0)} end={vec(W / 2, 0)} colors={[shade(color, -0.02), shade(color, -0.14)]} />
              </Path>
              <Path path={paths.crease} style="stroke" strokeWidth={5} color="rgba(60,35,10,0.28)">
                <BlurMask blur={3} style="normal" />
              </Path>
              <Path path={paths.bottom}>
                <LinearGradient start={vec(0, H * 0.45)} end={vec(0, H)} colors={[shade(color, 0.14), shade(color, -0.05)]} />
              </Path>
              <Path path={paths.crease} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.45)" />
            </Group>
          </Canvas>
        </View>

        <Animated.View pointerEvents="none" style={[flapBox, outsideStyle]}>
          <Canvas style={flapCanvas}>
            <Path path={paths.flap} color="rgba(50,28,8,0.4)" transform={[{ translateY: 3 }]}>
              <BlurMask blur={4} style="normal" />
            </Path>
            <Path path={paths.flap}>
              <LinearGradient start={vec(0, 0)} end={vec(0, flapH)} colors={[shade(color, -0.06), shade(color, 0.16)]} />
            </Path>
            <Path path={paths.flap} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.4)" />
            {/* wax seal */}
            <Circle cx={sx} cy={sy + 3} r={sealR} color="rgba(0,0,0,0.45)">
              <BlurMask blur={4} style="normal" />
            </Circle>
            <Circle cx={sx} cy={sy} r={sealR}>
              <LinearGradient
                start={vec(sx - sealR, sy - sealR)}
                end={vec(sx + sealR, sy + sealR)}
                colors={[shade(sealColor, 0.28), sealColor, shade(sealColor, -0.35)]}
              />
            </Circle>
            <Circle cx={sx} cy={sy} r={sealR * 0.68} color={shade(sealColor, -0.1)} />
            <Circle cx={sx} cy={sy} r={sealR * 0.68} style="stroke" strokeWidth={1.5}>
              <LinearGradient
                start={vec(sx, sy - sealR)}
                end={vec(sx, sy + sealR)}
                colors={["rgba(0,0,0,0.45)", "rgba(255,255,255,0.45)"]}
              />
            </Circle>
            <Circle cx={sx} cy={sy} r={sealR * 0.2} color={shade(sealColor, 0.35)} />
          </Canvas>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, alignItems: "center", paddingTop: 22, paddingHorizontal: 24, paddingBottom: 34, gap: 10 },
  title: { color: "#3b2a1a", fontSize: 22, fontWeight: "800", letterSpacing: -0.3 },
  rule: { width: 36, height: 3, borderRadius: 2 },
  message: { color: "#6b5a48", fontSize: 14, lineHeight: 20, textAlign: "center" },
});
