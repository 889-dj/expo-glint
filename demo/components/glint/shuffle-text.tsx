import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

/**
 * ShuffleText — every character spins like a slot-machine reel and settles on
 * its letter, left to right. Runs entirely on the UI thread (no re-renders
 * while animating). Single line. Tap to replay.
 *
 * Dependencies: react-native-reanimated
 */

export type ShuffleTextProps = {
  text: string;
  /** Time each character spends spinning, in ms. */
  duration?: number;
  /** Delay between one character starting and the next, in ms. */
  stagger?: number;
  /** How many random characters scroll past before settling. */
  rolls?: number;
  /** Characters used on the reels. */
  charset?: string;
  autoPlay?: boolean;
  replayOnPress?: boolean;
  /** Give `fontSize` (and optionally `lineHeight`) in the style. */
  style?: StyleProp<TextStyle>;
};

const DEFAULT_CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

type ReelProps = {
  char: string;
  index: number;
  playKey: number;
  rolls: number;
  duration: number;
  stagger: number;
  charset: string;
  lineHeight: number;
  style: StyleProp<TextStyle>;
};

const Reel = memo(function Reel({
  char, index, playKey, rolls, duration, stagger, charset, lineHeight, style,
}: ReelProps) {
  const progress = useSharedValue(0);

  const faces = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < rolls; i++) out.push(charset[Math.floor(Math.random() * charset.length)]);
    out.push(char);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [char, rolls, charset, playKey]);

  useEffect(() => {
    progress.value = 0;
    progress.value = withDelay(
      index * stagger,
      withTiming(1, { duration, easing: Easing.out(Easing.cubic) }),
    );
  }, [playKey, index, stagger, duration, progress]);

  const reel = useAnimatedStyle(() => ({
    transform: [{ translateY: -progress.value * rolls * lineHeight }],
  }));

  if (char === " ") return <Text style={[style, { lineHeight }]}> </Text>;

  return (
    <View style={{ height: lineHeight, overflow: "hidden" }}>
      {/* Invisible final glyph gives the reel its natural width. */}
      <Text style={[style, { lineHeight, opacity: 0 }]}>{char}</Text>
      <Animated.View style={[styles.reel, reel]}>
        {faces.map((f, i) => (
          <Text key={i} style={[style, { lineHeight, height: lineHeight, textAlign: "center" }]}>
            {f}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
});

export function ShuffleText({
  text,
  duration = 700,
  stagger = 45,
  rolls = 8,
  charset = DEFAULT_CHARSET,
  autoPlay = true,
  replayOnPress = true,
  style,
}: ShuffleTextProps) {
  const [playKey, setPlayKey] = useState(0);
  const flat = StyleSheet.flatten(style) ?? {};
  const fontSize = flat.fontSize ?? 24;
  const lineHeight = flat.lineHeight ?? Math.round(fontSize * 1.3);

  const replay = useCallback(() => setPlayKey((k) => k + 1), []);
  useEffect(() => {
    if (autoPlay) replay();
  }, [autoPlay, text, replay]);

  const chars = useMemo(() => Array.from(text), [text]);

  return (
    <Pressable
      onPress={replayOnPress ? replay : undefined}
      accessibilityRole="text"
      accessibilityLabel={text}
      style={styles.row}
    >
      {chars.map((c, i) => (
        <Reel
          key={`${i}-${c}`}
          char={c}
          index={i}
          playKey={playKey}
          rolls={rolls}
          duration={duration}
          stagger={stagger}
          charset={charset}
          lineHeight={lineHeight}
          style={style}
        />
      ))}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start" },
  reel: { position: "absolute", top: 0, left: 0, right: 0 },
});
