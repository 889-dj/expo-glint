import { memo, useRef, type ComponentRef } from "react";
import {
  Pressable,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";

/**
 * Dock — a row of icons that swell under your finger like the macOS dock.
 * Slide across it to magnify neighbours; tap an icon to press it.
 *
 * Dependencies: react-native-reanimated
 */

export type DockItem = {
  key: string;
  /** Any element (emoji Text, an icon component, an Image...). */
  icon: React.ReactNode;
  onPress?: () => void;
};

export type DockProps = {
  items: readonly DockItem[];
  /** Resting icon size in px. */
  size?: number;
  /** Scale of the icon directly under the finger. */
  maxScale?: number;
  /** How far (px) the magnification reaches. */
  spread?: number;
  gap?: number;
  backgroundColor?: string;
  style?: StyleProp<ViewStyle>;
};

const SPRING = { damping: 18, stiffness: 260, mass: 0.6 };

type SlotProps = {
  item: DockItem;
  index: number;
  size: number;
  gap: number;
  pad: number;
  maxScale: number;
  spread: number;
  touchX: SharedValue<number>;
  active: SharedValue<number>;
};

const Slot = memo(function Slot({
  item, index, size, gap, pad, maxScale, spread, touchX, active,
}: SlotProps) {
  const center = pad + index * (size + gap) + size / 2;

  const style = useAnimatedStyle(() => {
    const d = (touchX.value - center) / spread;
    const k = active.value * Math.exp(-d * d);
    return {
      transform: [{ scale: withSpring(1 + (maxScale - 1) * k, SPRING) }],
    };
  });

  return (
    <Animated.View style={[{ width: size, height: size, transformOrigin: "50% 100%" }, style]}>
      <Pressable
        onPress={item.onPress}
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
      >
        {item.icon}
      </Pressable>
    </Animated.View>
  );
});

export function Dock({
  items,
  size = 52,
  maxScale = 1.7,
  spread = 70,
  gap = 10,
  backgroundColor = "rgba(255,255,255,0.12)",
  style,
}: DockProps) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const originX = useRef(0);
  const touchX = useSharedValue(-1000);
  const active = useSharedValue(0);
  const pad = 14;

  const onStart = (e: GestureResponderEvent) => {
    const { pageX } = e.nativeEvent;
    ref.current?.measureInWindow((x) => {
      originX.current = x;
      touchX.value = pageX - x;
      active.value = 1;
    });
  };
  const onMove = (e: GestureResponderEvent) => {
    touchX.value = e.nativeEvent.pageX - originX.current;
  };
  const onEnd = () => {
    active.value = 0;
  };

  return (
    <View
      ref={ref}
      collapsable={false}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
      style={[
        {
          flexDirection: "row",
          alignItems: "flex-end",
          alignSelf: "center",
          gap,
          paddingHorizontal: pad,
          paddingBottom: 10,
          paddingTop: size * (maxScale - 1) + 10,
          borderRadius: 26,
          backgroundColor,
        },
        style,
      ]}
    >
      {items.map((item, i) => (
        <Slot
          key={item.key}
          item={item}
          index={i}
          size={size}
          gap={gap}
          pad={pad}
          maxScale={maxScale}
          spread={spread}
          touchX={touchX}
          active={active}
        />
      ))}
    </View>
  );
}

/** Convenience: a rounded colored tile with an emoji, handy for demos. */
export function DockEmoji({ emoji, color = "#1f2937", size = 52 }: { emoji: string; color?: string; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.26,
        backgroundColor: color,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ fontSize: size * 0.5 }}>{emoji}</Text>
    </View>
  );
}
