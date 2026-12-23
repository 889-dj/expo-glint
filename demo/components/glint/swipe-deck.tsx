import { memo, useEffect, useRef, useState } from "react";
import {
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * SwipeDeck — a stack of cards. Drag the top card left or right to throw it
 * away; the cards behind rise to take its place. No gesture-handler needed.
 *
 * Dependencies: react-native-reanimated, expo-haptics
 */

export type SwipeDeckProps = {
  /** One element per card. They fill the deck's size. */
  cards: readonly React.ReactNode[];
  /** How many cards are visible in the stack. */
  visible?: number;
  /** Drag distance (px) that commits a swipe. */
  threshold?: number;
  /** Start over after the last card. */
  loop?: boolean;
  onSwipe?: (index: number, direction: "left" | "right") => void;
  style?: StyleProp<ViewStyle>;
  /** Set to false to turn haptic feedback off. */
  haptics?: boolean;
};

const SPRING = { damping: 18, stiffness: 200, mass: 0.7 };

type CardProps = {
  depth: number;
  tx: SharedValue<number>;
  ty: SharedValue<number>;
  drag: SharedValue<number>;
  width: number;
  children: React.ReactNode;
};

const Card = memo(function Card({ depth, tx, ty, drag, width, children }: CardProps) {
  const style = useAnimatedStyle(() => {
    if (depth === 0) {
      return {
        transform: [
          { translateX: tx.value },
          { translateY: ty.value },
          { rotate: `${(tx.value / Math.max(width, 1)) * 18}deg` },
        ],
      };
    }
    // Cards behind ease toward the next slot as the top card is dragged away.
    const d = depth - drag.value;
    return {
      transform: [{ translateY: d * 14 }, { scale: 1 - d * 0.06 }],
      opacity: 1 - Math.max(d - 1, 0) * 0.35,
    };
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, zIndex: 100 - depth }, style]}
    >
      {children}
    </Animated.View>
  );
});

export function SwipeDeck({
  cards,
  visible = 3,
  threshold = 110,
  loop = true,
  onSwipe,
  style,
  haptics = true,
}: SwipeDeckProps) {
  const buzz = useHaptics(haptics);
  const [index, setIndex] = useState(0);
  const armed = useRef(false); // top card is past the commit distance
  const [width, setWidth] = useState(0);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const drag = useSharedValue(0);
  const t = useRef({ startX: 0, startY: 0, lastX: 0, lastT: 0, vx: 0, busy: false });
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reset the (new) top card only after the old one has unmounted.
  useEffect(() => {
    tx.value = 0;
    ty.value = 0;
    drag.value = 0;
    t.current.busy = false;
  }, [index, tx, ty, drag]);

  useEffect(
    () => () => {
      if (advanceTimer.current) clearTimeout(advanceTimer.current);
    },
    [],
  );

  const done = !loop && index >= cards.length;

  const onGrant = (e: GestureResponderEvent) => {
    const { pageX, pageY, timestamp } = e.nativeEvent;
    armed.current = false;
    Object.assign(t.current, { startX: pageX, startY: pageY, lastX: pageX, lastT: timestamp, vx: 0 });
  };

  const onMove = (e: GestureResponderEvent) => {
    if (t.current.busy) return;
    const { pageX, pageY, timestamp } = e.nativeEvent;
    const dt = Math.max(timestamp - t.current.lastT, 1);
    t.current.vx = ((pageX - t.current.lastX) / dt) * 1000;
    t.current.lastX = pageX;
    t.current.lastT = timestamp;
    tx.value = pageX - t.current.startX;
    ty.value = (pageY - t.current.startY) * 0.35;
    drag.value = Math.min(Math.abs(tx.value) / threshold, 1);
    if (!armed.current && Math.abs(tx.value) > threshold) {
      armed.current = true;
      buzz("tick");
    } else if (armed.current && Math.abs(tx.value) < threshold - 12) {
      armed.current = false;
    }
  };

  const onRelease = () => {
    if (t.current.busy) return;
    const x = tx.value;
    const flick = Math.abs(t.current.vx) > 900;
    if (Math.abs(x) > threshold || (flick && Math.abs(x) > 20)) {
      const dir = (flick ? Math.sign(t.current.vx) : Math.sign(x)) || 1;
      t.current.busy = true;
      buzz("light"); // card thrown
      tx.value = withTiming(dir * (width * 1.4 + 100), { duration: 260 });
      drag.value = withTiming(1, { duration: 260 });
      const swiped = index;
      advanceTimer.current = setTimeout(() => {
        onSwipe?.(swiped % cards.length, dir > 0 ? "right" : "left");
        setIndex((i) => (loop ? (i + 1) % cards.length : i + 1));
      }, 270);
    } else {
      tx.value = withSpring(0, SPRING);
      ty.value = withSpring(0, SPRING);
      drag.value = withSpring(0, SPRING);
    }
  };

  const stack: { key: number; depth: number; node: React.ReactNode }[] = [];
  for (let d = 0; d < Math.min(visible, cards.length); d++) {
    const i = index + d;
    if (!loop && i >= cards.length) break;
    stack.push({ key: loop ? index + d : i, depth: d, node: cards[i % cards.length] });
  }

  return (
    <View
      style={style}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => !done}
      onMoveShouldSetResponder={() => !done}
      onResponderGrant={onGrant}
      onResponderMove={onMove}
      onResponderRelease={onRelease}
      onResponderTerminate={onRelease}
    >
      {stack
        .slice()
        .reverse()
        .map((c) => (
          <Card key={c.key} depth={c.depth} tx={tx} ty={ty} drag={drag} width={width}>
            {c.node}
          </Card>
        ))}
    </View>
  );
}
