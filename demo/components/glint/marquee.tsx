import { useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useDragScrub } from "./use-drag-scrub";

/**
 * Marquee — an endless, seamless horizontal scroller for any children
 * (text, logos, chips). Drag it sideways to scroll it yourself; it coasts and
 * then goes back to scrolling on its own.
 *
 * Dependencies: react-native-reanimated
 * Also copy: use-drag-scrub.ts
 */

export type MarqueeProps = {
  children: React.ReactNode;
  /** Idle scroll speed in px per second. */
  speed?: number;
  /** Space between repeats, in px. */
  gap?: number;
  reverse?: boolean;
  /** Let a sideways drag scroll it. */
  interactive?: boolean;
  /** Hold still to pause (when `interactive` is off, any touch pauses). */
  pauseOnTouch?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Marquee({
  children,
  speed = 50,
  gap = 32,
  reverse = false,
  interactive = true,
  pauseOnTouch = true,
  style,
}: MarqueeProps) {
  const [container, setContainer] = useState(0);
  const [content, setContent] = useState({ w: 0, h: 0 });
  const auto = useSharedValue(0);
  const run = useSharedValue(1);
  const drag = useDragScrub({ axis: "x", enabled: interactive });
  const period = content.w + gap;

  useFrameCallback((info) => {
    if (period <= gap) return;
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    const dir = reverse ? -1 : 1;
    // Idle drift pauses while a finger is on it, then eases back in.
    const paused = pauseOnTouch && drag.touching.value ? 0 : 1;
    run.value += (paused - run.value) * (1 - Math.exp(-dt * 6));
    auto.value += dir * speed * run.value * dt;
  });

  const track = useAnimatedStyle(() => {
    const total = auto.value - drag.offset.value;
    const wrapped = period > 0 ? (((total % period) + period) % period) : 0;
    return { transform: [{ translateX: -wrapped }] };
  });

  const copies = period > gap && container > 0 ? Math.ceil(container / period) + 2 : 1;

  return (
    <View
      style={[{ overflow: "hidden", height: content.h || undefined }, style]}
      onLayout={(e) => setContainer(e.nativeEvent.layout.width)}
      onTouchStart={(e) => {
        drag.handlers.onTouchStart?.(e);
        if (!interactive && pauseOnTouch) drag.touching.value = 1;
      }}
      onTouchMove={drag.handlers.onTouchMove}
      onTouchEnd={() => {
        drag.handlers.onTouchEnd?.();
        if (!interactive) drag.touching.value = 0;
      }}
      onTouchCancel={() => {
        drag.handlers.onTouchCancel?.();
        if (!interactive) drag.touching.value = 0;
      }}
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
