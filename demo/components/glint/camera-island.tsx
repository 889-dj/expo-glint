import { useCallback, useEffect, useRef, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { CameraView, useCameraPermissions, type CameraType } from "expo-camera";
import { Accelerometer } from "expo-sensors";
import { initialWindowMetrics } from "react-native-safe-area-context";

/**
 * CameraIsland — a pill that sits by the camera cut-out like a Dynamic Island.
 *  - Pull it down (or tap it) and it grows into a live camera preview.
 *  - Press the shutter: the island flashes, folds back up and a instant-film
 *    photo slides out under it, still dark and blurry.
 *  - Shake the phone and the picture slowly develops. (Where there is no
 *    motion sensor, tap the photo instead.)
 *  - Tap a developed photo to dismiss it.
 *
 * Needs camera permission: add the `expo-camera` plugin / the iOS
 * NSCameraUsageDescription string to your app config.
 *
 * Where is the camera? Neither React Native nor Expo can report the exact
 * position of the camera hole, so the closed pill is placed from the status-bar
 * inset the device reports, which works out right for the common layouts:
 *  - iPhones with a Dynamic Island (inset 59 or 62): sits exactly on the island.
 *  - Notched iPhones: hangs from the top edge like the notch.
 *  - Android punch-holes: centred in the status bar, horizontally centred.
 * A hole in a corner (some Android phones) is not detectable: pass `align`.
 * Anything can be overridden with `top`, `pillWidth`, `pillHeight`, `align`.
 *
 * Dependencies: expo-camera, expo-sensors, react-native-reanimated,
 *               react-native-safe-area-context
 */

export type CameraCutout = { top: number; width: number; height: number };

/** Best guess at where the front camera sits, from the status-bar inset. */
export function guessCameraCutout(): CameraCutout {
  const inset = initialWindowMetrics?.insets.top ?? (Platform.OS === "android" ? 28 : 0);
  if (Platform.OS === "ios" && inset >= 59) {
    // Dynamic Island: 125 x 37, centred 48 below the inset's top edge.
    return { top: inset - 48, width: 125, height: 37 };
  }
  if (Platform.OS === "ios" && inset >= 44) return { top: 0, width: 150, height: 30 }; // notch
  // Punch-hole: a small pill, vertically centred in the status bar.
  const h = Math.max(22, Math.min(32, inset - 6 || 30));
  return { top: Math.max(2, Math.round((inset - h) / 2)), width: 104, height: h };
}

export type CameraIslandProps = {
  /** Distance from the top of the screen, in px. Default: guessed from the device. */
  top?: number;
  /** Where the camera is across the top: centre, a corner, or an x position in px. */
  align?: "center" | "left" | "right" | number;
  /** Closed pill size. Default: guessed from the device. */
  pillWidth?: number;
  pillHeight?: number;
  /** Open height. Width is the screen width minus a margin. */
  openHeight?: number;
  facing?: CameraType;
  /** How hard you must shake, in g. Lower is more sensitive. */
  shakeThreshold?: number;
  /** Time the picture takes to develop, in ms. */
  developMs?: number;
  /** How many photos hang under the island at once. */
  maxPhotos?: number;
  onCapture?: (uri: string) => void;
  onPhotoPress?: (uri: string) => void;
  style?: StyleProp<ViewStyle>;
};

type Photo = { id: number; uri: string };

export function CameraIsland({
  top: topProp,
  align = "center",
  pillWidth: pillWidthProp,
  pillHeight: pillHeightProp,
  openHeight = 430,
  facing: initialFacing = "back",
  shakeThreshold = 1.7,
  developMs = 3000,
  maxPhotos = 4,
  onCapture,
  onPhotoPress,
  style,
}: CameraIslandProps) {
  const { width: screenW } = useWindowDimensions();
  const guess = guessCameraCutout();
  const top = topProp ?? guess.top;
  const pillWidth = pillWidthProp ?? guess.width;
  const pillHeight = pillHeightProp ?? guess.height;
  const openW = Math.min(screenW - 24, 380);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>(initialFacing);
  const [camOn, setCamOn] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [shakeTick, setShakeTick] = useState(0);
  const [hasMotion, setHasMotion] = useState(true);
  const cam = useRef<CameraView>(null);
  const nextId = useRef(1);
  const busy = useRef(false);

  const p = useSharedValue(0); // 0 pill … 1 open
  const flash = useSharedValue(0);
  const jig = useSharedValue(0);
  const drag = useRef({ y0: 0, p0: 0, lastY: 0, lastT: 0, vy: 0, moved: false });
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const range = openHeight - pillHeight;
  // First y (relative to the island) that is safely below the status-bar strip, where the OS owns drags.
  const safeY = Math.max(pillHeight, (initialWindowMetrics?.insets.top ?? 0) - top) + 6;
  // Sideways distance of the camera from the screen's middle.
  const off =
    align === "center"
      ? 0
      : align === "left"
        ? pillWidth / 2 + 14 - screenW / 2
        : align === "right"
          ? screenW / 2 - pillWidth / 2 - 14
          : align - screenW / 2;

  const setOpen = useCallback(
    (open: boolean) => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
      if (open) {
        setCamOn(true);
        if (!permission?.granted) requestPermission();
        p.value = withSpring(1, { damping: 15, stiffness: 150, mass: 0.9 });
      } else {
        p.value = withSpring(0, { damping: 26, stiffness: 220, overshootClamping: true });
        closeTimer.current = setTimeout(() => setCamOn(false), 500);
      }
    },
    [p, permission?.granted, requestPermission],
  );

  // Shake detection. A couple of hard jolts in a row count as a shake.
  useEffect(() => {
    let sub: { remove: () => void } | null = null;
    let live = true;
    let hits = 0;
    let lastHit = 0;
    let lastShake = 0;
    Accelerometer.isAvailableAsync().then((ok) => {
      if (!live) return;
      setHasMotion(ok);
      if (!ok) return;
      Accelerometer.setUpdateInterval(60);
      sub = Accelerometer.addListener(({ x, y, z }) => {
        const dev = Math.abs(Math.sqrt(x * x + y * y + z * z) - 1);
        jig.value = dev > 0.4 ? (Math.random() < 0.5 ? -1 : 1) * Math.min(1, dev / 2) : 0;
        const now = Date.now();
        if (dev > shakeThreshold - 1) {
          hits = now - lastHit < 500 ? hits + 1 : 1;
          lastHit = now;
          if (hits >= 3 && now - lastShake > 1200) {
            lastShake = now;
            hits = 0;
            setShakeTick((t) => t + 1);
          }
        }
      });
    });
    return () => {
      live = false;
      sub?.remove();
    };
  }, [shakeThreshold, jig]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  // Pull down to open, push up to close.
  const down = (e: GestureResponderEvent) => {
    const y = e.nativeEvent.pageY;
    drag.current = { y0: y, p0: p.value, lastY: y, lastT: Date.now(), vy: 0, moved: false };
  };
  const move = (e: GestureResponderEvent) => {
    const d = drag.current;
    const y = e.nativeEvent.pageY;
    if (!d.moved && Math.abs(y - d.y0) < 8) return;
    if (!d.moved) {
      d.moved = true;
      setCamOn(true);
      if (!permission?.granted) requestPermission();
    }
    const now = Date.now();
    d.vy = (y - d.lastY) / Math.max(1, now - d.lastT);
    d.lastY = y;
    d.lastT = now;
    p.value = Math.max(0, Math.min(1.04, d.p0 + (y - d.y0) / range));
  };
  const up = () => {
    const d = drag.current;
    if (!d.moved) {
      // A tap on the closed pill opens it.
      if (d.p0 < 0.5) setOpen(true);
      return;
    }
    const wantOpen = d.vy > 0.25 ? true : d.vy < -0.4 ? false : d.p0 < 0.5 ? p.value > 0.1 : p.value > 0.7;
    setOpen(wantOpen);
  };

  const shoot = async () => {
    if (busy.current || !cam.current) return;
    busy.current = true;
    flash.value = withTiming(1, { duration: 70 }, () => {
      flash.value = withTiming(0, { duration: 260 });
    });
    try {
      const pic = await cam.current.takePictureAsync({ quality: 0.5, skipProcessing: true, shutterSound: false });
      if (pic?.uri) {
        const photo = { id: nextId.current++, uri: pic.uri };
        setPhotos((list) => [...list, photo].slice(-maxPhotos));
        onCapture?.(pic.uri);
        setOpen(false);
      }
    } catch {
      // Camera not ready: ignore, the user can press again.
    } finally {
      busy.current = false;
    }
  };

  const dismiss = (id: number) => setPhotos((l) => l.filter((x) => x.id !== id));

  const island = useAnimatedStyle(() => ({
    width: interpolate(p.value, [0, 1], [pillWidth, openW], "clamp"),
    height: interpolate(p.value, [0, 1], [pillHeight, openHeight], "clamp"),
    borderRadius: interpolate(p.value, [0, 1], [pillHeight / 2, 38], "clamp"),
    transform: [{ translateX: off * (1 - Math.max(0, Math.min(1, p.value))) }],
  }));
  const content = useAnimatedStyle(() => ({ opacity: Math.max(0, (p.value - 0.35) / 0.65) }));
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));
  // Swipes that start in the status-bar strip belong to the OS (notification shade),
  // so the pull happens on a grabber just below the pill instead.
  const grab = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - p.value * 3),
    height: p.value > 0.05 ? 0 : 84, // collapses once open so it never blocks the photos
  }));

  return (
    <View pointerEvents="box-none" style={[styles.root, { top, height: openHeight + 260 }, style]}>
      <Animated.View
        style={[styles.island, island]}
        onTouchStart={down}
        onTouchMove={move}
        onTouchEnd={up}
        onTouchCancel={up}
      >
        {camOn && permission?.granted ? (
          <Animated.View style={[StyleSheet.absoluteFill, content]}>
            <CameraView ref={cam} style={StyleSheet.absoluteFill} facing={facing} mute />
          </Animated.View>
        ) : null}

        {camOn && permission && !permission.granted ? (
          <Animated.View style={[StyleSheet.absoluteFill, styles.denied, content]}>
            <Text style={styles.deniedText}>Camera access is off.</Text>
            <Pressable onPress={() => requestPermission()} style={styles.allow}>
              <Text style={styles.allowText}>Allow camera</Text>
            </Pressable>
          </Animated.View>
        ) : null}

        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: "#fff" }, flashStyle]} />

        <Animated.View style={[styles.controls, content]}>
          <Pressable
            accessibilityLabel="Flip camera"
            onPress={() => setFacing((f) => (f === "back" ? "front" : "back"))}
            style={styles.flip}
          >
            <Text style={styles.flipText}>⟲</Text>
          </Pressable>
          <Pressable accessibilityLabel="Take photo" onPress={shoot} style={styles.shutterRing}>
            <View style={styles.shutter} />
          </Pressable>
          <View style={styles.flip} />
        </Animated.View>

        <Animated.View pointerEvents="none" style={[styles.grabber, content]} />
      </Animated.View>

      {/* Instant-film photos hang under the island. */}
      <Animated.View
        style={[styles.grabZone, { top: safeY, transform: [{ translateX: off }] }, grab]}
        onTouchStart={down}
        onTouchMove={move}
        onTouchEnd={up}
        onTouchCancel={up}
      >
        <View style={styles.grabBar} />
      </Animated.View>

      <View pointerEvents="box-none" style={[styles.film, { top: pillHeight + 14, transform: [{ translateX: off }] }]}>
        {photos.map((ph, i) => (
          <Polaroid
            key={ph.id}
            photo={ph}
            index={i}
            count={photos.length}
            shakeTick={shakeTick}
            developMs={developMs}
            jig={jig}
            hasMotion={hasMotion}
            onDismiss={dismiss}
            onPress={onPhotoPress}
          />
        ))}
      </View>
    </View>
  );
}

const PW = 156;
const PH = 192;

function Polaroid({
  photo,
  index,
  count,
  shakeTick,
  developMs,
  jig,
  hasMotion,
  onDismiss,
  onPress,
}: {
  photo: Photo;
  index: number;
  count: number;
  shakeTick: number;
  developMs: number;
  jig: SharedValue<number>;
  hasMotion: boolean;
  onDismiss: (id: number) => void;
  onPress?: (uri: string) => void;
}) {
  const enter = useSharedValue(0);
  const dev = useSharedValue(0);
  const developed = useRef(false);
  const startTick = useRef(shakeTick);

  useEffect(() => {
    enter.value = withSpring(1, { damping: 13, stiffness: 120, mass: 0.9 });
  }, [enter]);

  const develop = useCallback(() => {
    if (developed.current) return;
    developed.current = true;
    dev.value = withTiming(1, { duration: developMs });
  }, [dev, developMs]);

  // A new shake develops every photo that is still dark.
  useEffect(() => {
    if (shakeTick !== startTick.current) develop();
  }, [shakeTick, develop]);

  const depth = count - 1 - index; // 0 = newest, on top
  const tilt = ((photo.id * 37) % 9) - 4;
  const frame = useAnimatedStyle(() => ({
    opacity: enter.value,
    zIndex: 100 - depth,
    transform: [
      { translateX: (dev.value < 1 ? jig.value * 5 : 0) + depth * 10 },
      { translateY: interpolate(enter.value, [0, 1], [-PH, 0]) + depth * 8 },
      { rotate: `${tilt + (dev.value < 1 ? jig.value * 4 : 0)}deg` },
      { scale: 1 - depth * 0.035 },
    ],
  }));
  const blurred = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - dev.value * 1.6) }));
  const film = useAnimatedStyle(() => ({ opacity: 0.94 * Math.pow(1 - dev.value, 1.4) }));
  const hint = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, dev.value * 6) }));

  const tap = () => {
    if (!developed.current) {
      if (!hasMotion) develop();
      return;
    }
    onPress?.(photo.uri);
    onDismiss(photo.id);
  };

  return (
    <Animated.View style={[styles.polaroid, frame]}>
      <Pressable onPress={tap} style={{ flex: 1 }}>
        <View style={styles.pic}>
          <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          <Animated.View style={[StyleSheet.absoluteFill, blurred]}>
            <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={28} />
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "#34382f" }, film]} />
        </View>
        <Animated.Text style={[styles.caption, hint]}>{hasMotion ? "shake me" : "tap to develop"}</Animated.Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { position: "absolute", left: 0, right: 0, alignItems: "center", zIndex: 1000 },
  grabZone: { position: "absolute", width: 260, height: 84, alignItems: "center", paddingTop: 12 },
  grabBar: { width: 64, height: 7, borderRadius: 4, backgroundColor: "transparent" },
  island: { backgroundColor: "#000", overflow: "hidden", alignItems: "center" },
  controls: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 26,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
  },
  shutterRing: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  shutter: { width: 58, height: 58, borderRadius: 29, backgroundColor: "#fff" },
  flip: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.18)", alignItems: "center", justifyContent: "center" },
  flipText: { color: "#fff", fontSize: 22, marginTop: -2 },
  grabber: { position: "absolute", top: 10, width: 36, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.45)" },
  denied: { alignItems: "center", justifyContent: "center", gap: 12 },
  deniedText: { color: "#a1a1aa", fontSize: 14 },
  allow: { backgroundColor: "#fff", borderRadius: 18, paddingHorizontal: 18, paddingVertical: 9 },
  allowText: { color: "#000", fontWeight: "700", fontSize: 14 },
  film: { position: "absolute", width: PW, height: PH, alignItems: "center" },
  polaroid: {
    position: "absolute",
    width: PW,
    height: PH,
    backgroundColor: "#f7f5ef",
    borderRadius: 4,
    padding: 8,
    paddingBottom: 0,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  pic: { width: PW - 16, height: PW - 16, backgroundColor: "#222", overflow: "hidden" },
  caption: { textAlign: "center", marginTop: 14, color: "#78716c", fontSize: 12, fontStyle: "italic" },
});
