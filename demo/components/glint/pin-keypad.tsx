import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  makeMutable,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, RoundedRect, vec } from "@shopify/react-native-skia";
import { useHaptics } from "./use-haptics";

/**
 * PinKeypad — a metal door keypad under a brass padlock. Keys sink into their
 * wells as you press them and the dots fill up. The right code springs the
 * shackle open; a wrong one rattles the lock and flashes the dots red. After
 * unlocking it locks itself again (or press any key).
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type PinKeypadProps = {
  /** The correct code, 1 to 8 digits. */
  code?: string;
  /** Called when the correct code is entered. */
  onUnlock?: () => void;
  /** Called with the digits typed when the code is wrong. */
  onFail?: (entry: string) => void;
  /** Re-lock this many ms after unlocking. 0 = only on the next key press. */
  relockDelay?: number;
  /** Colour of the padlock body. */
  lockColor?: string;
  /** Colour of the key caps. */
  keyColor?: string;
  /** Colour of the digits on the keys. */
  labelColor?: string;
  /** Colour of the keypad plate. */
  plateColor?: string;
  /** Glow colour once unlocked. */
  successColor?: string;
  /** Colour of the dots after a wrong code. */
  errorColor?: string;
  /** Key clicks and the unlock / error thuds. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const W = 282;
const H = 500;
const CX = W / 2;
const KW = 74;
const KH = 58;
const GAP = 12;
const PAD_X = (W - KW * 3 - GAP * 2) / 2;
const PAD_Y = 182;
const SINK = 5;
const DOT_Y = 148;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "del"];
const keyPos = (i: number) => ({ x: PAD_X + (i % 3) * (KW + GAP), y: PAD_Y + Math.floor(i / 3) * (KH + GAP) });

const SHACKLE = `M ${CX - 22} 70 L ${CX - 22} 40 C ${CX - 22} 11 ${CX + 22} 11 ${CX + 22} 40 L ${CX + 22} 70`;

type Status = "idle" | "open" | "error";

function KeyCap({ index, press, color }: { index: number; press: SharedValue<number>; color: string }) {
  const { x, y } = keyPos(index);
  const sink = useDerivedValue(() => [{ translateY: press.value * SINK }]);
  const shade = useDerivedValue(() => press.value * 0.3);
  return (
    <Group>
      {/* well */}
      <RoundedRect x={x - 3} y={y - 3} width={KW + 6} height={KH + SINK + 6} r={15} color="rgba(0,0,0,0.6)" />
      <RoundedRect x={x - 3} y={y - 3} width={KW + 6} height={KH + SINK + 6} r={15} style="stroke" strokeWidth={1}>
        <LinearGradient start={vec(0, y)} end={vec(0, y + KH + SINK)} colors={["rgba(0,0,0,0.4)", "rgba(255,255,255,0.22)"]} />
      </RoundedRect>
      {/* side wall of the cap, hidden as the face sinks */}
      <RoundedRect x={x} y={y + SINK} width={KW} height={KH} r={12} color={color} />
      <RoundedRect x={x} y={y + SINK} width={KW} height={KH} r={12} color="rgba(0,0,0,0.55)" />
      <Group transform={sink}>
        <RoundedRect x={x} y={y} width={KW} height={KH} r={12} color={color} />
        <RoundedRect x={x} y={y} width={KW} height={KH} r={12}>
          <LinearGradient start={vec(0, y)} end={vec(0, y + KH)} colors={["rgba(255,255,255,0.2)", "rgba(255,255,255,0.02)", "rgba(0,0,0,0.22)"]} />
        </RoundedRect>
        <RoundedRect x={x + 0.75} y={y + 0.75} width={KW - 1.5} height={KH - 1.5} r={11.25} style="stroke" strokeWidth={1.5}>
          <LinearGradient start={vec(0, y)} end={vec(0, y + KH)} colors={["rgba(255,255,255,0.45)", "rgba(255,255,255,0)", "rgba(0,0,0,0.3)"]} />
        </RoundedRect>
        <Group opacity={shade}>
          <RoundedRect x={x} y={y} width={KW} height={KH} r={12} color="#000" />
        </Group>
        {KEYS[index] === "del" ? (
          <Path
            path={`M ${x + 24} ${y + KH / 2} l 9 -9 h 17 v 18 h -17 z M ${x + 36} ${y + KH / 2 - 4} l 8 8 M ${x + 44} ${y + KH / 2 - 4} l -8 8`}
            style="stroke"
            strokeWidth={2}
            strokeJoin="round"
            strokeCap="round"
            color="rgba(255,255,255,0.75)"
          />
        ) : null}
      </Group>
    </Group>
  );
}

function KeyLabel({
  index,
  press,
  color,
  onPress,
}: {
  index: number;
  press: SharedValue<number>;
  color: string;
  onPress: (key: string) => void;
}) {
  const { x, y } = keyPos(index);
  const k = KEYS[index];
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: press.value * SINK }] }));
  const up = () => {
    press.value = withSpring(0, { damping: 14, stiffness: 420, mass: 0.5 });
  };
  return (
    <View
      style={[styles.key, { left: x, top: y }]}
      onTouchStart={() => {
        press.value = withTiming(1, { duration: 55, easing: Easing.out(Easing.quad) });
        onPress(k);
      }}
      onTouchEnd={up}
      onTouchCancel={up}
      accessible
      accessibilityRole="button"
      accessibilityLabel={k === "del" ? "Delete" : k === "clear" ? "Clear" : k}
      onAccessibilityTap={() => onPress(k)}
    >
      <Animated.View pointerEvents="none" style={[styles.label, style]}>
        {k === "del" ? null : (
          <Text style={[k === "clear" ? styles.small : styles.digit, { color }]}>{k === "clear" ? "CLR" : k}</Text>
        )}
      </Animated.View>
    </View>
  );
}

function Dot({ index, x, filled, color }: { index: number; x: number; filled: SharedValue<number>; color: string }) {
  const r = useDerivedValue(() => Math.max(0.01, 6 * Math.min(Math.max(filled.value - index, 0), 1.25)));
  const o = useDerivedValue(() => Math.min(Math.max(filled.value - index, 0), 1));
  return (
    <Group>
      <Circle cx={x} cy={DOT_Y + 1} r={7.5} color="rgba(255,255,255,0.14)" />
      <Circle cx={x} cy={DOT_Y} r={7.5} color="#07080a" />
      <Group opacity={o}>
        <Circle cx={x} cy={DOT_Y} r={9} color={color} opacity={0.5}>
          <BlurMask blur={5} style="normal" />
        </Circle>
        <Circle cx={x} cy={DOT_Y} r={r} color={color} />
      </Group>
    </Group>
  );
}

export function PinKeypad({
  code = "1234",
  onUnlock,
  onFail,
  relockDelay = 2600,
  lockColor = "#d4a23c",
  keyColor = "#4a4e57",
  labelColor = "#f4f4f5",
  plateColor = "#24262c",
  successColor = "#34d399",
  errorColor = "#f87171",
  haptics = true,
  style,
}: PinKeypadProps) {
  const buzz = useHaptics(haptics);
  const secret = code.replace(/\D/g, "").slice(0, 8) || "1234";
  const [status, setStatus] = useState<Status>("idle");
  const entry = useRef("");
  const statusRef = useRef<Status>("idle");
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const presses = useMemo(() => KEYS.map(() => makeMutable(0)), []);
  const filled = useSharedValue(0);
  const open = useSharedValue(0);
  const shake = useSharedValue(0);

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const show = (s: Status) => {
    statusRef.current = s;
    setStatus(s);
  };
  const setEntry = (v: string) => {
    entry.current = v;
    filled.value = withSpring(v.length, { damping: 15, stiffness: 320, mass: 0.5 });
  };
  const relock = () => {
    stop();
    show("idle");
    setEntry("");
    open.value = withSpring(0, { damping: 22, stiffness: 320, overshootClamping: true });
  };

  const check = () => {
    pending.current = false;
    const typed = entry.current;
    if (typed === secret) {
      show("open");
      buzz("success");
      open.value = withSpring(1, { damping: 9, stiffness: 240, mass: 0.7 });
      onUnlock?.();
      if (relockDelay > 0) timer.current = setTimeout(relock, relockDelay);
    } else {
      show("error");
      buzz("warning");
      const t = (v: number) => withTiming(v, { duration: 55 });
      shake.value = withSequence(t(-11), t(10), t(-8), t(6), t(-3), t(0));
      onFail?.(typed);
      timer.current = setTimeout(() => {
        show("idle");
        setEntry("");
      }, 650);
    }
  };

  const onPress = (k: string) => {
    if (pending.current) return;
    buzz("light");
    if (statusRef.current === "open") {
      relock();
      return;
    }
    if (statusRef.current === "error") {
      stop();
      show("idle");
      setEntry("");
    }
    if (k === "clear") return setEntry("");
    if (k === "del") return setEntry(entry.current.slice(0, -1));
    if (entry.current.length >= secret.length) return;
    setEntry(entry.current + k);
    if (entry.current.length === secret.length) {
      pending.current = true;
      timer.current = setTimeout(check, 220);
    }
  };

  const lockShake = useDerivedValue(() => [{ translateX: shake.value }, { translateY: 8 }]);
  // lift the shackle, then swing it about its right leg
  const shackle = useDerivedValue(() => [{ translateY: -12 * open.value }, { rotate: 0.5 * open.value }]);
  const glow = useDerivedValue(() => Math.min(Math.max(open.value, 0), 1));

  const dotColor = status === "open" ? successColor : status === "error" ? errorColor : "#e4e4e7";
  const dotGap = Math.min(28, 200 / secret.length);

  return (
    <View style={[{ width: W, height: H }, style]}>
      <Canvas pointerEvents="none" style={styles.fill}>
        {/* plate */}
        <RoundedRect x={8} y={130} width={W - 16} height={H - 138} r={26} color="rgba(0,0,0,0.6)">
          <BlurMask blur={8} style="normal" />
        </RoundedRect>
        <RoundedRect x={0} y={122} width={W} height={H - 130} r={26} color={plateColor} />
        <RoundedRect x={0} y={122} width={W} height={H - 130} r={26}>
          <LinearGradient start={vec(0, 122)} end={vec(W, H)} colors={["rgba(255,255,255,0.12)", "rgba(255,255,255,0)", "rgba(0,0,0,0.3)"]} />
        </RoundedRect>
        <RoundedRect x={0.75} y={122.75} width={W - 1.5} height={H - 131.5} r={25.25} style="stroke" strokeWidth={1.5}>
          <LinearGradient start={vec(0, 122)} end={vec(0, H - 8)} colors={["rgba(255,255,255,0.35)", "rgba(255,255,255,0.04)", "rgba(0,0,0,0.5)"]} />
        </RoundedRect>
        {[
          [14, 136],
          [W - 14, 136],
          [14, H - 22],
          [W - 14, H - 22],
        ].map(([x, y]) => (
          <Group key={`${x}-${y}`}>
            <Circle cx={x} cy={y} r={4}>
              <LinearGradient start={vec(x, y - 4)} end={vec(x, y + 4)} colors={["#8b909b", "#2a2c32"]} />
            </Circle>
            <Path path={`M ${x - 2.4} ${y + 1.4} L ${x + 2.4} ${y - 1.4}`} style="stroke" strokeWidth={1} color="#101114" />
          </Group>
        ))}

        {/* padlock */}
        <Group transform={lockShake}>
          <Group opacity={glow}>
            <Circle cx={CX} cy={76} r={52} color={successColor} opacity={0.3}>
              <BlurMask blur={22} style="normal" />
            </Circle>
          </Group>
          <Group origin={vec(CX + 22, 66)} transform={shackle}>
            <Path path={SHACKLE} style="stroke" strokeWidth={11} strokeCap="round">
              <LinearGradient start={vec(CX - 28, 0)} end={vec(CX + 28, 0)} colors={["#6b717c", "#f1f3f6", "#9aa0ab", "#e5e7eb", "#5b606a"]} />
            </Path>
            <Path path={SHACKLE} style="stroke" strokeWidth={2} color="rgba(255,255,255,0.55)" transform={[{ translateX: -2 }]} />
          </Group>
          <RoundedRect x={CX - 36} y={54} width={72} height={56} r={13} color="rgba(0,0,0,0.5)">
            <BlurMask blur={7} style="normal" />
          </RoundedRect>
          <RoundedRect x={CX - 36} y={50} width={72} height={56} r={13} color={lockColor} />
          <RoundedRect x={CX - 36} y={50} width={72} height={56} r={13}>
            <LinearGradient
              start={vec(CX - 36, 50)}
              end={vec(CX + 36, 106)}
              colors={["rgba(255,255,255,0.55)", "rgba(255,255,255,0.05)", "rgba(255,255,255,0.22)", "rgba(0,0,0,0.4)"]}
              positions={[0, 0.35, 0.55, 1]}
            />
          </RoundedRect>
          <RoundedRect x={CX - 35} y={51} width={70} height={54} r={12} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.35)" />
          {/* keyhole */}
          <Circle cx={CX} cy={73} r={7.5} color="#2b1d06" />
          <Path path={`M ${CX - 3} 76 L ${CX + 3} 76 L ${CX + 5} 92 L ${CX - 5} 92 Z`} color="#2b1d06" />
          <Group opacity={glow}>
            <Circle cx={CX} cy={73} r={3.5} color={successColor} />
          </Group>
        </Group>

        {/* code dots */}
        {Array.from({ length: secret.length }, (_, i) => (
          <Dot key={i} index={i} x={CX + (i - (secret.length - 1) / 2) * dotGap} filled={filled} color={dotColor} />
        ))}

        {KEYS.map((k, i) => (
          <KeyCap key={k} index={i} press={presses[i]} color={keyColor} />
        ))}
      </Canvas>

      {KEYS.map((k, i) => (
        <KeyLabel key={k} index={i} press={presses[i]} color={labelColor} onPress={onPress} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { position: "absolute", left: 0, top: 0, width: W, height: H },
  key: { position: "absolute", width: KW, height: KH + SINK },
  label: { width: KW, height: KH, alignItems: "center", justifyContent: "center" },
  digit: { fontSize: 26, fontWeight: "600", fontVariant: ["tabular-nums"] },
  small: { fontSize: 13, fontWeight: "800", letterSpacing: 1.5, opacity: 0.75 },
});
