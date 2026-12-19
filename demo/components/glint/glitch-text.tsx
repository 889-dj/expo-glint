import { useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
} from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from "react-native-reanimated";

/**
 * GlitchText — text that looks like a corrupted video feed.
 *  - Colour channels split into red / cyan ghosts.
 *  - Horizontal slices tear sideways.
 *  - Letters swap for corrupted glyphs.
 *  - It glitches by itself now and then; touching or dragging on it makes it
 *    much worse, and a tap fires a full burst.
 *
 * Dependencies: react-native-reanimated
 */

export type GlitchTextProps = {
  text: string;
  /** Ghost offset in px at the peak of a glitch. */
  intensity?: number;
  /** Average pause between spontaneous glitches, in ms. 0 turns them off. */
  interval?: number;
  /** How far slices tear sideways, in px. */
  tear?: number;
  /** 0..1 — how many letters get swapped for junk while glitching. */
  scramble?: number;
  /** Number of horizontal slices. */
  slices?: number;
  /** Touching the text makes it glitch harder; a tap fires a burst. */
  interactive?: boolean;
  charset?: string;
  colorA?: string;
  colorB?: string;
  /** Give `fontSize` and `color` in the style. */
  style?: StyleProp<TextStyle>;
};

const rand = (n: number) => Math.floor(Math.random() * n);

export function GlitchText({
  text,
  intensity = 6,
  interval = 2200,
  tear = 16,
  scramble = 0.35,
  slices = 6,
  interactive = true,
  charset = "▓▒░█▌▐#@$%&*+=<>/\\|~",
  colorA = "#ff2d55",
  colorB = "#00e5ff",
  style,
}: GlitchTextProps) {
  const energy = useSharedValue(0);
  const seed = useSharedValue(1);
  const [shown, setShown] = useState(text);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const touching = useRef(false);
  const burst = useRef(0);

  // One small JS loop drives everything: it only *writes* shared values.
  useEffect(() => {
    let e = 0;
    let idleLeft = interval > 0 ? interval * (0.5 + Math.random()) : Infinity;
    let idleActive = 0;
    const chars = Array.from(charset);
    const id = setInterval(() => {
      idleLeft -= 50;
      if (idleLeft <= 0) {
        idleActive = 260 + rand(260);
        idleLeft = interval * (0.6 + Math.random() * 0.9);
      }
      let target = 0;
      if (idleActive > 0) {
        idleActive -= 50;
        target = 0.75;
      }
      if (touching.current) target = Math.max(target, 0.6 + Math.random() * 0.4);
      if (burst.current > 0) {
        burst.current -= 50;
        target = 1;
      }
      e += (target - e) * (target > e ? 0.7 : 0.25);
      if (e < 0.02) e = 0;
      energy.value = e;
      seed.value = Math.random() * 1000;
      if (e > 0.15 && scramble > 0) {
        const src = Array.from(text);
        setShown(
          src
            .map((c) => (c !== " " && Math.random() < e * scramble * 0.5 ? chars[rand(chars.length)] : c))
            .join(""),
        );
      } else {
        setShown((s) => (s === text ? s : text));
      }
    }, 50);
    return () => clearInterval(id);
  }, [text, interval, scramble, charset, energy, seed]);

  const onLayout = (ev: LayoutChangeEvent) => {
    const { width, height } = ev.nativeEvent.layout;
    setBox((b) => (b.w === width && b.h === height ? b : { w: width, h: height }));
  };

  const ghostA = useAnimatedStyle(() => ({
    opacity: Math.min(1, energy.value * 1.6) * 0.85,
    transform: [{ translateX: -energy.value * intensity }, { translateY: energy.value * intensity * 0.25 }],
  }));
  const ghostB = useAnimatedStyle(() => ({
    opacity: Math.min(1, energy.value * 1.6) * 0.85,
    transform: [{ translateX: energy.value * intensity }, { translateY: -energy.value * intensity * 0.25 }],
  }));

  const ready = box.h > 0;
  const bandH = box.h / slices;

  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={text}
      onTouchStart={interactive ? () => (touching.current = true) : undefined}
      onTouchEnd={
        interactive
          ? () => {
              touching.current = false;
              burst.current = 350;
            }
          : undefined
      }
      onTouchCancel={interactive ? () => (touching.current = false) : undefined}
    >
      {/* Invisible copy: gives the block its size, shown directly until measured. */}
      <Text onLayout={onLayout} style={[style, ready && styles.hidden]}>
        {text}
      </Text>

      {ready &&
        Array.from({ length: slices }, (_, k) => (
          <Slice
            key={k}
            k={k}
            top={k * bandH}
            height={bandH + 0.5}
            width={box.w}
            energy={energy}
            seed={seed}
            tear={tear}
            style={style}
            text={shown}
          />
        ))}

      {ready && (
        <>
          <Animated.Text
            pointerEvents="none"
            style={[style, styles.fill, { color: colorA, mixBlendMode: "screen" }, ghostA]}
          >
            {shown}
          </Animated.Text>
          <Animated.Text
            pointerEvents="none"
            style={[style, styles.fill, { color: colorB, mixBlendMode: "screen" }, ghostB]}
          >
            {shown}
          </Animated.Text>
        </>
      )}
    </View>
  );
}

type SliceProps = {
  k: number;
  top: number;
  height: number;
  width: number;
  energy: SharedValue<number>;
  seed: SharedValue<number>;
  tear: number;
  style: StyleProp<TextStyle>;
  text: string;
};

function Slice({ k, top, height, width, energy, seed, tear, style, text }: SliceProps) {
  const anim = useAnimatedStyle(() => {
    const s = Math.sin(seed.value * 12.9898 + k * 78.233) * 43758.5453;
    const h = s - Math.floor(s);
    // Only some slices tear, and only when the signal is bad enough.
    const on = energy.value > 0.12 && h > 0.35 ? 1 : 0;
    return { transform: [{ translateX: on * (h - 0.65) * 2.6 * tear * energy.value }] };
  });
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top, width, height, overflow: "hidden" }}>
      <Animated.Text style={[style, { position: "absolute", left: 0, top: -top }, anim]}>{text}</Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { position: "absolute", left: 0, top: 0 },
  hidden: { opacity: 0 },
});
