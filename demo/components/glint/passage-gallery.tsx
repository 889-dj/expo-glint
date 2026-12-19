import { memo, useMemo, useRef, useState, type ReactNode } from "react";
import { Image, Pressable, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

/**
 * PassageGallery — a tunnel of tiles along the walls, floor and ceiling,
 * mixing photos with colored panels, that you fly through.
 *  - Cruises forward on its own and leans toward your finger.
 *  - Press and hold to boost; drag to look around.
 *  - Tap a photo to pull it out to full view, tap again to put it back.
 *  - `children` sit over the middle of the tunnel (a headline or button).
 *
 * Dependencies: react-native-reanimated
 */

export type PassageGalleryProps = {
  images: readonly string[];
  width?: number;
  height?: number;
  /** Panel colors mixed in among the photos. */
  colors?: readonly string[];
  backgroundColor?: string;
  /** Rings of tiles along the tunnel. More looks denser and costs more. */
  slots?: number;
  /** Cruise speed. */
  speed?: number;
  /** Speed multiplier while pressed. */
  boost?: number;
  onFocusChange?: (index: number | null) => void;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

const FOCAL = 300;
const SLOT_LEN = 190;

type Tile = {
  id: number;
  wall: 0 | 1 | 2 | 3; // left, right, floor, ceiling
  z: number;
  src?: string;
  color: string;
  photo: number;
  lane: number;
};

export function PassageGallery({
  images,
  width = 340,
  height = 480,
  colors = ["#6366f1", "#ec4899", "#22d3ee", "#f59e0b"],
  backgroundColor = "#09090b",
  slots = 7,
  speed = 160,
  boost = 3.2,
  onFocusChange,
  children,
  style,
}: PassageGalleryProps) {
  const cam = useSharedValue(0);
  const boosting = useSharedValue(0);
  const speedNow = useSharedValue(1);
  const look = useSharedValue({ x: 0, y: 0 });
  const lookTo = useSharedValue({ x: 0, y: 0 });
  const paused = useSharedValue(0);
  const [focus, setFocus] = useState<number | null>(null);
  const moved = useRef(0);
  const last = useRef({ x: 0, y: 0 });

  // Half-extents of the tunnel cross-section, in world units.
  const HW = width * 0.62;
  const HH = height * 0.4;
  const LANES = 2;
  const total = slots * SLOT_LEN;

  const tiles = useMemo(() => {
    const out: Tile[] = [];
    let id = 0;
    for (let s = 0; s < slots; s++) {
      for (let wall = 0 as 0 | 1 | 2 | 3; wall < 4; wall = (wall + 1) as 0 | 1 | 2 | 3) {
        for (let lane = 0; lane < LANES; lane++) {
          const h = (id * 2654435761) >>> 0;
          const photo = h % 5 !== 0;
          out.push({
            id,
            wall,
            z: s * SLOT_LEN + SLOT_LEN / 2,
            lane,
            photo: photo ? 1 : 0,
            src: photo ? images[id % images.length] : undefined,
            color: colors[(h >>> 3) % colors.length],
          });
          id++;
        }
      }
    }
    return out;
  }, [slots, images, colors]);

  useFrameCallback((f) => {
    const dt = Math.min((f.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    const want = boosting.value ? boost : 1;
    speedNow.value += (want - speedNow.value) * Math.min(1, dt * 4);
    if (!paused.value) cam.value += speed * speedNow.value * dt;
    look.value = {
      x: look.value.x + (lookTo.value.x - look.value.x) * Math.min(1, dt * 4),
      y: look.value.y + (lookTo.value.y - look.value.y) * Math.min(1, dt * 4),
    };
  });

  const down = (e: GestureResponderEvent) => {
    moved.current = 0;
    last.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
    boosting.value = 1;
  };
  const move = (e: GestureResponderEvent) => {
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    moved.current += Math.abs(pageX - last.current.x) + Math.abs(pageY - last.current.y);
    last.current = { x: pageX, y: pageY };
    lookTo.value = { x: (locationX / width - 0.5) * -90, y: (locationY / height - 0.5) * -90 };
  };
  const up = () => {
    boosting.value = 0;
    lookTo.value = { x: 0, y: 0 };
  };
  const open = (id: number) => {
    if (moved.current > 8) return;
    paused.value = 1;
    setFocus(id);
    onFocusChange?.(id);
  };
  const close = () => {
    paused.value = 0;
    setFocus(null);
    onFocusChange?.(null);
  };

  return (
    <View
      style={[{ width, height, overflow: "hidden", backgroundColor, borderRadius: 24 }, style]}
      onTouchStart={down}
      onTouchMove={move}
      onTouchEnd={up}
      onTouchCancel={up}
    >
      {tiles.map((t) => (
        <TunnelTile
          key={t.id}
          t={t}
          cam={cam}
          look={look}
          total={total}
          width={width}
          height={height}
          hw={HW}
          hh={HH}
          lanes={LANES}
          onOpen={open}
        />
      ))}
      <View pointerEvents="box-none" style={styles.center}>
        {children}
      </View>
      {focus != null && tiles[focus]?.src && (
        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)} style={styles.focus}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} />
          <Image
            source={{ uri: tiles[focus].src }}
            style={{ width: width * 0.8, height: width * 0.8 * 0.8, borderRadius: 16 }}
            pointerEvents="none"
          />
        </Animated.View>
      )}
    </View>
  );
}

const TunnelTile = memo(function TunnelTile({
  t,
  cam,
  look,
  total,
  width,
  height,
  hw,
  hh,
  lanes,
  onOpen,
}: {
  t: Tile;
  cam: SharedValue<number>;
  look: SharedValue<{ x: number; y: number }>;
  total: number;
  width: number;
  height: number;
  hw: number;
  hh: number;
  lanes: number;
  onOpen: (id: number) => void;
}) {
  const side = t.wall < 2;
  // World size of the tile: along the tunnel (length) and across the wall.
  const across = side ? (hh * 2) / lanes : (hw * 2) / lanes;
  const len = SLOT_LEN * 0.88;
  const bw = side ? len : across * 0.92;
  const bh = side ? across * 0.92 : len;

  // World position of the tile's centre (x, y), before depth is applied.
  const cx = t.wall === 0 ? -hw : t.wall === 1 ? hw : -hw + across * (t.lane + 0.5);
  const cy = t.wall === 2 ? hh : t.wall === 3 ? -hh : -hh + across * (t.lane + 0.5);

  const anim = useAnimatedStyle(() => {
    const rel = (((t.z - cam.value) % total) + total) % total;
    const z = rel + 40;
    const s = FOCAL / z;
    // Walls are seen at a slant: squash the dimension that runs into the screen.
    const fore = side ? Math.abs(cx) / Math.sqrt(cx * cx + z * z) : Math.abs(cy) / Math.sqrt(cy * cy + z * z);
    const sx = side ? s * (0.15 + fore) : s;
    const sy = side ? s : s * (0.15 + fore);
    const fade = Math.min(1, rel / 90) * Math.pow(1 - rel / total, 1.3);
    return {
      opacity: fade,
      zIndex: Math.round(10000 - rel),
      transform: [
        { translateX: width / 2 - bw / 2 + (cx + look.value.x * 0.6) * s },
        { translateY: height / 2 - bh / 2 + (cy + look.value.y * 0.6) * s },
        { scaleX: sx },
        { scaleY: sy },
      ],
    };
  });

  return (
    <Animated.View
      style={[
        styles.tile,
        { width: bw, height: bh, backgroundColor: t.photo ? "#27272a" : t.color },
        anim,
      ]}
      onTouchEnd={t.photo ? () => onOpen(t.id) : undefined}
    >
      {t.src ? <Image source={{ uri: t.src }} style={styles.img} /> : null}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  tile: { position: "absolute", left: 0, top: 0, borderRadius: 14, overflow: "hidden" },
  img: { width: "100%", height: "100%" },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", zIndex: 15000 },
  focus: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.72)",
    zIndex: 20000,
  },
});
