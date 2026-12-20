import { useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  Blur,
  Canvas,
  Circle,
  ColorMatrix,
  Group,
  Paint,
  Path,
  Skia,
  SweepGradient,
  vec,
} from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * BlobRefresh — pull-to-refresh with character. Pull the list down and a gooey
 * blob stretches out of the top edge on a thinning neck. Let go past the
 * threshold and the neck snaps: the blob drops into place as a ball and spins
 * while it loads. When loading ends the ball melts back into the top edge.
 *
 * How it triggers: the pull only starts when the list is scrolled to the top
 * (the built-in ScrollView reports its offset). The wrapper claims the gesture
 * through the responder system as soon as you drag down from the top, so the
 * ScrollView (which would otherwise swallow it, notably on Android) never sees
 * it; the iOS bounce is turned off so the blob replaces it. If your content is
 * not scrollable pass `scrollable={false}`.
 *
 * Controlled: pass `refreshing` and set it true inside `onRefresh`, false when
 * done. Uncontrolled: omit `refreshing`; if `onRefresh` returns a promise the
 * ball spins until it resolves (otherwise for ~1.5s).
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type BlobRefreshProps = {
  /** The list or content to pull. */
  children?: React.ReactNode;
  onRefresh?: () => void | Promise<unknown>;
  /** Controlled loading state. Omit for uncontrolled. */
  refreshing?: boolean;
  /** Colour of the blob. */
  color?: string;
  /** Wrap children in a ScrollView. Turn off for content that does not scroll. */
  scrollable?: boolean;
  /** How far (px of content travel) you must pull to trigger, and how far the list stays pushed down while loading. */
  pullDistance?: number;
  /** Radius of the ball, in px. */
  ballSize?: number;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
};

// Blur then snap alpha: nearby circles fuse into one liquid shape.
const GOO = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 20, -9];
const NECK = 9;

export function BlobRefresh({
  children,
  onRefresh,
  refreshing,
  color = "#8b5cf6",
  scrollable = true,
  pullDistance = 96,
  ballSize = 15,
  style,
  contentContainerStyle,
}: BlobRefreshProps) {
  const [busy, setBusy] = useState(false);
  const [width, setWidth] = useState(0);
  const controlled = refreshing !== undefined;
  const loading = controlled ? !!refreshing : busy;

  const pull = useSharedValue(0); // content travel (px)
  const contentY = useSharedValue(0);
  const ballY = useSharedValue(0);
  const ballS = useSharedValue(0); // 0..1 ball size
  const neck = useSharedValue(0); // 0..1 neck thickness
  const anchor = useSharedValue(0); // 0..1 bulge at the top edge
  const spin = useSharedValue(0);
  const scrollY = useSharedValue(0);

  const touch = useRef({ armed: false, startY: 0, active: false });
  const holding = useRef(false);
  const loadingRef = useRef(false);
  loadingRef.current = loading;
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mounted = useRef(true);
  const rest = pullDistance * 0.5;

  useEffect(
    () => () => {
      mounted.current = false;
      timers.current.forEach(clearTimeout);
      cancelAnimation(spin);
    },
    [spin],
  );

  const settleHold = () => {
    holding.current = true;
    neck.value = withTiming(0, { duration: 140 });
    anchor.value = withTiming(0, { duration: 260 });
    ballS.value = withSpring(1, { damping: 14, stiffness: 200 });
    // The ball falls from where the neck snapped and bounces into place.
    ballY.value = withSpring(rest, { damping: 9, stiffness: 150, mass: 0.8 });
    contentY.value = withSpring(pullDistance, { damping: 22, stiffness: 220 });
    spin.value = 0;
    spin.value = withRepeat(withTiming(Math.PI * 2, { duration: 850, easing: Easing.linear }), -1, false);
  };
  const settleHome = (melt: boolean) => {
    holding.current = false;
    cancelAnimation(spin);
    contentY.value = withSpring(0, { damping: 22, stiffness: 240 });
    anchor.value = withTiming(0, { duration: 300 });
    if (melt) {
      // Ball rises and merges back into the edge.
      neck.value = withTiming(1, { duration: 220 });
      ballY.value = withTiming(0, { duration: 300, easing: Easing.in(Easing.cubic) });
      ballS.value = withTiming(0.2, { duration: 300 });
    } else {
      ballY.value = withSpring(0, { damping: 14, stiffness: 220 });
      ballS.value = withTiming(0, { duration: 260 });
    }
    pull.value = 0;
  };

  // React to the loading flag finishing.
  useEffect(() => {
    if (!loading && holding.current) {
      settleHome(true);
      const t = setTimeout(() => {
        ballS.value = withTiming(0, { duration: 160 });
      }, 280);
      timers.current.push(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const trigger = () => {
    settleHold();
    if (controlled) {
      onRefresh?.();
      // If the parent never sets `refreshing`, don't hang forever.
      const t = setTimeout(() => {
        if (mounted.current && !loadingRef.current && holding.current) settleHome(true);
      }, 600);
      timers.current.push(t);
    } else {
      setBusy(true);
      const started = Date.now();
      const finish = () => {
        const wait = Math.max(700 - (Date.now() - started), 0);
        const t = setTimeout(() => mounted.current && setBusy(false), wait);
        timers.current.push(t);
      };
      let result: void | Promise<unknown> = undefined;
      try {
        result = onRefresh?.();
      } catch {
        finish();
        return;
      }
      if (result && typeof (result as Promise<unknown>).then === "function") {
        (result as Promise<unknown>).then(finish, finish);
      } else if (onRefresh) {
        // Sync handler with no promise: spin briefly.
        const t = setTimeout(finish, 800);
        timers.current.push(t);
      } else {
        const t = setTimeout(finish, 1500);
        timers.current.push(t);
      }
    }
  };

  const applyPull = (dy: number) => {
    const raw = dy * 0.75;
    const p = raw <= pullDistance ? raw : pullDistance + (raw - pullDistance) * 0.35;
    const prog = Math.min(p / pullDistance, 1);
    pull.value = p;
    contentY.value = p;
    ballY.value = p * 0.42;
    ballS.value = 0.55 + 0.45 * prog;
    neck.value = 1;
    anchor.value = Math.min(p / 24, 1);
  };

  // The ScrollView grabs any vertical drag (Android even cancels the JS touches
  // once it does), so the wrapper claims the gesture itself with the responder
  // system the moment you pull down from the top, and blocks the native scroll.
  const onStartCapture = (e: GestureResponderEvent) => {
    const t = touch.current;
    t.active = false;
    t.armed = scrollY.value <= 0 && !loadingRef.current;
    t.startY = e.nativeEvent.pageY;
    return false;
  };
  const onMoveCapture = (e: GestureResponderEvent) => {
    const t = touch.current;
    if (t.active) return true;
    if (loadingRef.current) return false;
    const y = e.nativeEvent.pageY;
    if (scrollY.value > 0) {
      // Scrolled down the list: not ours. Re-arm from here once it is back at the top.
      t.armed = false;
      return false;
    }
    if (!t.armed) {
      t.armed = true;
      t.startY = y;
      return false;
    }
    const dy = y - t.startY;
    if (dy < -6) t.startY = y; // moving up: the next pull starts from here
    return dy > 6;
  };
  const onGrant = (e: GestureResponderEvent) => {
    const t = touch.current;
    t.active = true;
    t.startY = e.nativeEvent.pageY;
    cancelAnimation(contentY);
    cancelAnimation(ballY);
    cancelAnimation(ballS);
    cancelAnimation(neck);
    cancelAnimation(anchor);
    return true; // blocks the native ScrollView from taking the touch
  };
  const onPullMove = (e: GestureResponderEvent) => {
    const t = touch.current;
    if (!t.active) return;
    applyPull(Math.max(e.nativeEvent.pageY - t.startY, 0));
  };
  const onEnd = () => {
    const t = touch.current;
    t.armed = false;
    if (!t.active) return;
    t.active = false;
    if (pull.value >= pullDistance) trigger();
    else settleHome(false);
  };

  const scrollHandler = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });

  const contentStyle = useAnimatedStyle(() => ({ transform: [{ translateY: contentY.value }] }));

  const cx = width / 2;
  const blobPath = useDerivedValue(() => {
    const p = Skia.PathBuilder.Make();
    const by = ballY.value;
    const br = ballSize * ballS.value;
    const ar = 30 * anchor.value;
    const topY = -ar * 0.45;
    if (ar > 0.5) p.addCircle(cx, topY, ar);
    const nk = neck.value;
    if (nk > 0.02 && br > 0.5) {
      const stretch = Math.min(Math.max(by / (pullDistance * 0.42), 0), 1.2);
      const thin = br * (0.62 - 0.38 * Math.min(stretch, 1));
      for (let i = 0; i < NECK; i++) {
        const u = i / (NECK - 1);
        const y = topY + (by - topY) * u;
        const wide = ar * 0.55;
        const r = nk * (thin + (wide - thin) * (1 - u) * (1 - u));
        if (r > 0.4) p.addCircle(cx, y, r);
      }
    }
    if (br > 0.4) p.addCircle(cx, by, br);
    return p.build();
  });

  const ballC = useDerivedValue(() => vec(cx, ballY.value));
  const ringR = useDerivedValue(() => ballSize * ballS.value * 0.62);
  const ringOp = useDerivedValue(() => Math.max(0, 1 - neck.value * 2) * ballS.value);
  const ringRot = useDerivedValue(() => [{ rotate: spin.value }]);
  const hiX = useDerivedValue(() => cx - ballSize * ballS.value * 0.35);
  const hiY = useDerivedValue(() => ballY.value - ballSize * ballS.value * 0.4);
  const hiR = useDerivedValue(() => ballSize * ballS.value * 0.2);
  const hiOp = useDerivedValue(() => Math.min(ballS.value, 1) * 0.55);

  const canvasH = pullDistance * 1.6 + ballSize * 3;

  return (
    <View
      style={[styles.root, style]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponderCapture={onStartCapture}
      onMoveShouldSetResponderCapture={onMoveCapture}
      onResponderGrant={onGrant}
      onResponderMove={onPullMove}
      onResponderRelease={onEnd}
      onResponderTerminate={onEnd}
      onResponderTerminationRequest={() => false}
    >
      <Animated.View style={[styles.fill, contentStyle]}>
        {scrollable ? (
          <Animated.ScrollView
            onScroll={scrollHandler}
            scrollEventThrottle={16}
            bounces={false}
            overScrollMode="never"
            contentContainerStyle={contentContainerStyle}
          >
            {children}
          </Animated.ScrollView>
        ) : (
          <View style={[styles.fill, contentContainerStyle]}>{children}</View>
        )}
      </Animated.View>
      {width > 0 ? (
        <Canvas style={StyleSheet.flatten([styles.canvas, { height: canvasH }])} pointerEvents="none">
          <Group
            layer={
              <Paint>
                <Blur blur={7} />
                <ColorMatrix matrix={GOO} />
              </Paint>
            }
          >
            <Path path={blobPath} color={color} />
          </Group>
          <Circle cx={hiX} cy={hiY} r={hiR} color="white" opacity={hiOp} />
          <Group opacity={ringOp} transform={ringRot} origin={ballC}>
            <Circle c={ballC} r={ringR} style="stroke" strokeWidth={2.5} strokeCap="round">
              <SweepGradient c={ballC} colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.95)"]} />
            </Circle>
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  fill: { flex: 1 },
  canvas: { position: "absolute", left: 0, right: 0, top: 0 },
});
