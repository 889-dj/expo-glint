import { memo, useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * OtpInput — PIN / OTP boxes. Digits pop in, the caret pulses, a wrong code
 * shakes the boxes and clears them, a correct code gives a success pulse.
 *
 * Dependencies: react-native-reanimated
 */

export type OtpInputProps = {
  length?: number;
  value?: string;
  onChange?: (value: string) => void;
  /** Called when all digits are entered. Return false (or resolve false) to mark it wrong. */
  onComplete?: (code: string) => boolean | void | Promise<boolean | void>;
  /** Demo helper: if set, the code is checked against this before onComplete runs. */
  correctCode?: string;
  /** Controlled error: flip to true to shake and clear. */
  error?: boolean;
  autoFocus?: boolean;
  colors?: { box?: string; border?: string; active?: string; text?: string; error?: string; success?: string };
  boxSize?: number;
  style?: StyleProp<ViewStyle>;
};

type Status = "idle" | "error" | "success";

type BoxProps = {
  char: string;
  active: boolean;
  status: Status;
  size: number;
  c: Required<NonNullable<OtpInputProps["colors"]>>;
};

const Box = memo(function Box({ char, active, status, size, c }: BoxProps) {
  const pop = useSharedValue(1);
  const caret = useSharedValue(1);
  const prev = useRef("");

  useEffect(() => {
    if (char && !prev.current) {
      pop.value = 0.55;
      pop.value = withSpring(1, { stiffness: 420, damping: 13, mass: 0.6 });
    }
    prev.current = char;
  }, [char, pop]);

  useEffect(() => {
    if (active && !char) {
      caret.value = 1;
      caret.value = withRepeat(withTiming(0, { duration: 520, easing: Easing.inOut(Easing.quad) }), -1, true);
    } else {
      caret.value = 0;
    }
  }, [active, char, caret]);

  const digit = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }], opacity: Math.min(pop.value * 1.6, 1) }));
  const caretStyle = useAnimatedStyle(() => ({ opacity: caret.value }));

  const border =
    status === "error" ? c.error : status === "success" ? c.success : active ? c.active : c.border;

  return (
    <View
      style={[
        styles.box,
        { width: size, height: size * 1.2, borderRadius: size * 0.28, backgroundColor: c.box, borderColor: border },
        active && status === "idle" ? styles.boxActive : null,
      ]}
    >
      <Animated.Text style={[styles.digit, { color: status === "success" ? c.success : c.text, fontSize: size * 0.55 }, digit]}>
        {char}
      </Animated.Text>
      <Animated.View pointerEvents="none" style={[styles.caret, { height: size * 0.5, backgroundColor: c.active }, caretStyle]} />
    </View>
  );
});

export function OtpInput({
  length = 4,
  value,
  onChange,
  onComplete,
  correctCode,
  error,
  autoFocus = false,
  colors,
  boxSize = 54,
  style,
}: OtpInputProps) {
  const [inner, setInner] = useState("");
  const code = value ?? inner;
  const [focused, setFocused] = useState(autoFocus);
  const [status, setStatus] = useState<Status>("idle");
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const alive = useRef(true);
  const shake = useSharedValue(0);
  const pulse = useSharedValue(1);

  const c = {
    box: colors?.box ?? "#18181b",
    border: colors?.border ?? "rgba(255,255,255,0.18)",
    active: colors?.active ?? "#a78bfa",
    text: colors?.text ?? "#fafafa",
    error: colors?.error ?? "#f87171",
    success: colors?.success ?? "#4ade80",
  };

  const later = (fn: () => void, ms: number) => {
    const t = setTimeout(fn, ms);
    timers.current.push(t);
  };

  useEffect(() => {
    alive.current = true;
    const list = timers.current;
    return () => {
      alive.current = false;
      list.forEach(clearTimeout);
    };
  }, []);

  const set = (v: string) => {
    if (value === undefined) setInner(v);
    onChange?.(v);
  };

  const fail = () => {
    setStatus("error");
    shake.value = withSequence(
      withTiming(-12, { duration: 50 }),
      withRepeat(withTiming(12, { duration: 90 }), 5, true),
      withTiming(0, { duration: 60 }),
    );
    later(() => {
      setStatus("idle");
      set("");
      input.current?.focus();
    }, 520);
  };

  const succeed = () => {
    setStatus("success");
    pulse.value = withSequence(
      withTiming(1.08, { duration: 140, easing: Easing.out(Easing.quad) }),
      withSpring(1, { stiffness: 260, damping: 22, overshootClamping: true }),
    );
    later(() => setStatus("idle"), 1400);
  };

  const finish = async (full: string) => {
    let ok: boolean | void = true;
    if (correctCode !== undefined) ok = full === correctCode;
    if (ok !== false && onComplete) ok = await onComplete(full);
    if (!alive.current) return;
    if (ok === false) fail();
    else succeed();
  };

  const onText = (t: string) => {
    if (status !== "idle") return;
    const next = t.replace(/\D/g, "").slice(0, length);
    set(next);
    if (next.length === length && next !== code) {
      input.current?.blur();
      finish(next);
    }
  };

  const errorProp = useRef(false);
  useEffect(() => {
    if (error && !errorProp.current) fail();
    errorProp.current = !!error;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  const anim = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }, { scale: pulse.value }] }));

  const activeIndex = Math.min(code.length, length - 1);

  return (
    <Pressable onPress={() => input.current?.focus()} style={style}>
      <Animated.View style={[styles.row, anim]}>
        {Array.from({ length }, (_, i) => (
          <Box
            key={i}
            char={code[i] ?? ""}
            active={focused && i === activeIndex && status === "idle"}
            status={status}
            size={boxSize}
            c={c}
          />
        ))}
      </Animated.View>
      <TextInput
        ref={input}
        value={code}
        onChangeText={onText}
        keyboardType="number-pad"
        maxLength={length}
        autoFocus={autoFocus}
        caretHidden
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.hidden}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10, justifyContent: "center" },
  box: { alignItems: "center", justifyContent: "center", borderWidth: 1.5 },
  boxActive: { borderWidth: 2 },
  digit: { fontWeight: "700" },
  caret: { position: "absolute", width: 2, borderRadius: 1 },
  hidden: { position: "absolute", width: 1, height: 1, opacity: 0 },
});
