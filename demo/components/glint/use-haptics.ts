import { useCallback, useRef } from "react";
import * as Haptics from "expo-haptics";

/**
 * Touch feedback shared by the components that have it. Pass `false` to turn it
 * off. Devices without a haptic engine just stay quiet.
 *
 * Dependencies: expo-haptics
 */

export type Buzz = "tick" | "light" | "medium" | "heavy" | "success" | "warning";

function play(kind: Buzz): Promise<void> {
  switch (kind) {
    case "tick":
      return Haptics.selectionAsync();
    case "light":
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    case "medium":
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    case "heavy":
      return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    case "success":
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    case "warning":
      return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  }
}

/**
 * Returns `buzz(kind)`. It runs on the JS thread, so call it from a worklet with
 * `runOnJS(buzz)("tick")`. Repeats closer than 40ms are dropped so a fast drag
 * or a chain of collisions doesn't turn into one long rattle.
 */
export function useHaptics(enabled = true) {
  const last = useRef(0);
  return useCallback(
    (kind: Buzz) => {
      if (!enabled) return;
      const now = Date.now();
      if (now - last.current < 40) return;
      last.current = now;
      play(kind).catch(() => {});
    },
    [enabled],
  );
}
