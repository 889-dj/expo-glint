import { useMemo, useRef } from "react";
import type { GestureResponderEvent } from "react-native";
import { useFrameCallback, useSharedValue } from "react-native-reanimated";

/**
 * useDragScrub — turns finger drags into a scrubbable value with momentum.
 *
 * Spread `handlers` on a View. While the finger is down, `offset` follows it
 * (in px, along `axis`); on release it coasts to a stop. Components add
 * `offset` to their own animation, so they idle normally and move with you
 * while you scroll.
 *
 * Touch events don't take over from children, so buttons inside still work.
 *
 * Dependencies: react-native-reanimated
 */

export type DragScrubOptions = {
  axis?: "x" | "y";
  /** How quickly the momentum dies down (higher = stops sooner). */
  friction?: number;
  enabled?: boolean;
};

export function useDragScrub({ axis = "y", friction = 2.6, enabled = true }: DragScrubOptions = {}) {
  const offset = useSharedValue(0); // accumulated px
  const velocity = useSharedValue(0); // px/s
  const touching = useSharedValue(0);
  const last = useRef({ p: 0, t: 0 });

  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (touching.value) {
      // A held-still finger should stop any residual speed quickly.
      velocity.value *= Math.exp(-dt * 14);
    } else if (velocity.value !== 0) {
      offset.value += velocity.value * dt;
      velocity.value *= Math.exp(-dt * friction);
      if (Math.abs(velocity.value) < 1) velocity.value = 0;
    }
  });

  const handlers = useMemo(() => {
    if (!enabled) {
      return {
        onTouchStart: undefined,
        onTouchMove: undefined,
        onTouchEnd: undefined,
        onTouchCancel: undefined,
      };
    }
    const pos = (e: GestureResponderEvent) => (axis === "y" ? e.nativeEvent.pageY : e.nativeEvent.pageX);
    return {
      onTouchStart: (e: GestureResponderEvent) => {
        last.current = { p: pos(e), t: e.nativeEvent.timestamp };
        touching.value = 1;
        velocity.value = 0;
      },
      onTouchMove: (e: GestureResponderEvent) => {
        const p = pos(e);
        const t = e.nativeEvent.timestamp;
        const d = p - last.current.p;
        const dt = Math.max(t - last.current.t, 1);
        offset.value += d;
        velocity.value = velocity.value * 0.4 + ((d / dt) * 1000) * 0.6;
        last.current = { p, t };
      },
      onTouchEnd: () => {
        touching.value = 0;
      },
      onTouchCancel: () => {
        touching.value = 0;
      },
    };
  }, [enabled, axis, offset, velocity, touching]);

  return { offset, velocity, touching, handlers };
}
