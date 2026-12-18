import { useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

/**
 * Marquee — an endless, seamless horizontal scroller for any children
 * (text, logos, chips). Touch and hold to pause.
 *
 * Dependencies: react-native-reanimated
 */

export type MarqueeProps = {
  children: React.ReactNode;
  /** Scroll speed in px per second. */
  speed?: number;
  /** Space between repeats, in px. */
  gap?: number;
  reverse?: boolean;
  /** Pause while touched. */
  pauseOnTouch?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Marquee({
  children,
  speed = 50,
  gap = 32,
  reverse = false,
  pauseOnTouch = true,
  style,
}: MarqueeProps) {
  const [container, setContainer] = useState(0);
  const [content, setContent] = useState({ w: 0, h: 0 });
  const offset = useSharedValue(0);
  const run = useSharedValue(1);
  const period = content.w + gap;

  useFrameCallback((info) => {
    if (period <= gap) return;
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    const dir = reverse ? -1 : 1;
    offset.value = (((offset.value + dir * speed * run.value * dt) % period) + period) % period;
  });

  const track = useAnimatedStyle(() => ({ transform: [{ translateX: -offset.value }] }));

  const copies = period > gap && container > 0 ? Math.ceil(container / period) + 2 : 1;

  return (
    <View
      style={[{ overflow: "hidden", height: content.h || undefined }, style]}
      onLayout={(e) => setContainer(e.nativeEvent.layout.width)}
      onTouchStart={pauseOnTouch ? () => (run.value = withTiming(0, { duration: 250 })) : undefined}
      onTouchEnd={pauseOnTouch ? () => (run.value = withTiming(1, { duration: 500 })) : undefined}
      onTouchCancel={pauseOnTouch ? () => (run.value = withTiming(1, { duration: 500 })) : undefined}
    >
      <Animated.View style={[{ position: "absolute", left: 0, top: 0, flexDirection: "row" }, track]}>
        {Array.from({ length: copies }, (_, i) => (
          <View
            key={i}
            style={{ marginRight: gap, flexDirection: "row", alignItems: "center" }}
            onLayout={
              i === 0
                ? (e) => setContent({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
                : undefined
            }
          >
            {children}
          </View>
        ))}
      </Animated.View>
    </View>
  );
}
