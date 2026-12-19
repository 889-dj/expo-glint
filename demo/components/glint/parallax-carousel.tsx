import { memo, useMemo, useRef, useState } from "react";
import { Image, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";

/**
 * ParallaxCarousel — a strip of tall rounded photos. Each photo slides inside
 * its frame as it moves away from the centre, so the strip has depth.
 *  - Drag sideways; it coasts, then settles on the nearest photo.
 *  - Tap a photo off to the side to bring it to the centre.
 *  - Drifts slowly by itself until touched.
 *
 * Dependencies: react-native-reanimated
 */

export type ParallaxCarouselProps = {
  images: readonly string[];
  imageWidth?: number;
  imageHeight?: number;
  gap?: number;
  borderRadius?: number;
  /** How far the picture slides inside its frame. 0 turns the effect off. */
  parallax?: number;
  /** Idle drift in px/sec. 0 stops it. */
  autoplaySpeed?: number;
  /** Snap to the nearest photo when you let go. */
  snap?: boolean;
  showProgress?: boolean;
  onImageClick?: (index: number) => void;
  style?: StyleProp<ViewStyle>;
};

export function ParallaxCarousel({
  images,
  imageWidth = 190,
  imageHeight = 300,
  gap = 14,
  borderRadius = 22,
  parallax = 0.7,
  autoplaySpeed = 24,
  snap = true,
  showProgress = true,
  onImageClick,
  style,
}: ParallaxCarouselProps) {
  const [vw, setVw] = useState(0);
  const step = imageWidth + gap;

  // Repeat the list so the strip is always longer than the screen.
  const items = useMemo(() => {
    const need = Math.max(images.length, Math.ceil((vw + step * 2) / step));
    return Array.from({ length: need }, (_, i) => ({ i, src: images[i % images.length], n: i % images.length }));
  }, [images, vw, step]);
  const total = items.length * step;

  const scroll = useSharedValue(0);
  const vel = useSharedValue(0);
  const fingerX = useSharedValue(0);
  const prevX = useSharedValue(0);
  const touching = useSharedValue(0);
  const target = useSharedValue(-1e9);
  const idle = useSharedValue(0);
  const settle = useSharedValue(0);
  const tapIdx = useSharedValue(-1);
  const moved = useRef(0);
  const last = useRef(0);

  useFrameCallback((f) => {
    const dt = Math.min((f.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (touching.value) {
      const d = fingerX.value - prevX.value;
      prevX.value = fingerX.value;
      scroll.value -= d;
      vel.value = -d / Math.max(dt, 0.001);
      idle.value = 0;
      target.value = -1e9;
      return;
    }
    idle.value += dt;
    if (tapIdx.value >= 0) {
      // Bring the tapped photo to the centre, along the shortest way round.
      let rel = tapIdx.value * step - scroll.value;
      rel = ((((rel + total / 2) % total) + total) % total) - total / 2;
      target.value = scroll.value + rel;
      tapIdx.value = -1;
    }
    if (target.value > -1e8) {
      scroll.value += (target.value - scroll.value) * Math.min(1, dt * 9);
      if (Math.abs(target.value - scroll.value) < 0.3) target.value = -1e9;
      return;
    }
    scroll.value += vel.value * dt;
    vel.value *= Math.pow(0.94, dt * 60);
    if (Math.abs(vel.value) < 40) {
      if (snap && settle.value) {
        target.value = Math.round(scroll.value / step) * step;
        settle.value = 0;
        vel.value = 0;
      } else if (idle.value > 2.5) {
        scroll.value += autoplaySpeed * dt;
      }
    }
  });

  const down = (e: GestureResponderEvent) => {
    moved.current = 0;
    last.current = e.nativeEvent.pageX;
    fingerX.value = e.nativeEvent.pageX;
    prevX.value = e.nativeEvent.pageX;
    touching.value = 1;
    vel.value = 0;
  };
  const move = (e: GestureResponderEvent) => {
    moved.current += Math.abs(e.nativeEvent.pageX - last.current);
    last.current = e.nativeEvent.pageX;
    fingerX.value = e.nativeEvent.pageX;
  };
  const up = () => {
    touching.value = 0;
    settle.value = 1;
  };
  const tap = (n: number, index: number) => {
    if (moved.current > 8) return;
    onImageClick?.(n);
    tapIdx.value = index;
  };

  const progress = useAnimatedStyle(() => {
    const p = (((scroll.value / total) % 1) + 1) % 1;
    return { width: `${p * 100}%` };
  });

  const onLayout = (e: LayoutChangeEvent) => setVw(e.nativeEvent.layout.width);

  return (
    <View style={[{ height: imageHeight + (showProgress ? 28 : 0) }, style]} onLayout={onLayout}>
      <View
        style={{ height: imageHeight, overflow: "hidden" }}
        onTouchStart={down}
        onTouchMove={move}
        onTouchEnd={up}
        onTouchCancel={up}
      >
        {vw > 0 &&
          items.map((it) => (
            <Plane
              key={it.i}
              index={it.i}
              n={it.n}
              src={it.src}
              scroll={scroll}
              step={step}
              total={total}
              vw={vw}
              w={imageWidth}
              h={imageHeight}
              radius={borderRadius}
              parallax={parallax}
              onTap={tap}
            />
          ))}
      </View>
      {showProgress && (
        <View style={styles.track}>
          <Animated.View style={[styles.bar, progress]} />
        </View>
      )}
    </View>
  );
}

const Plane = memo(function Plane({
  index,
  n,
  src,
  scroll,
  step,
  total,
  vw,
  w,
  h,
  radius,
  parallax,
  onTap,
}: {
  index: number;
  n: number;
  src: string;
  scroll: SharedValue<number>;
  step: number;
  total: number;
  vw: number;
  w: number;
  h: number;
  radius: number;
  parallax: number;
  onTap: (n: number, index: number) => void;
}) {
  const frame = useAnimatedStyle(() => {
    // Offset of this plane's centre from the screen centre, wrapped around the loop.
    let rel = index * step - scroll.value;
    rel = ((((rel + total / 2) % total) + total) % total) - total / 2;
    const far = Math.min(1, Math.abs(rel) / (vw / 2 + w));
    return {
      transform: [{ translateX: vw / 2 + rel - w / 2 }, { scale: 1 - far * 0.12 }],
      opacity: 1 - far * 0.35,
    };
  });
  const inner = useAnimatedStyle(() => {
    let rel = index * step - scroll.value;
    rel = ((((rel + total / 2) % total) + total) % total) - total / 2;
    // The picture is wider than its frame and slides the opposite way.
    return { transform: [{ translateX: -(rel / (vw / 2)) * w * 0.22 * parallax }] };
  });
  return (
    <Animated.View
      style={[styles.plane, { width: w, height: h, borderRadius: radius }, frame]}
      onTouchEnd={() => onTap(n, index)}
    >
      <Animated.View style={[{ position: "absolute", left: -w * 0.25, top: 0, width: w * 1.5, height: h }, inner]}>
        <Image source={{ uri: src }} style={styles.img} />
      </Animated.View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  plane: { position: "absolute", left: 0, top: 0, overflow: "hidden", backgroundColor: "#27272a" },
  img: { width: "100%", height: "100%" },
  track: { height: 3, marginTop: 25, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.12)", overflow: "hidden" },
  bar: { height: 3, backgroundColor: "#fafafa" },
});
