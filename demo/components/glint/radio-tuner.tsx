import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, RadialGradient, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import Animated, { cancelAnimation, useAnimatedStyle, useDerivedValue, useSharedValue, withSpring } from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * RadioTuner — an old wooden wireless. Turn the knurled knob and the red needle
 * slides along the lit station scale; let go and it pulls into the nearest
 * station. The dial lamp and the little signal eye brighten as you come on
 * frequency. Tapping a station name on the glass tunes straight to it.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type RadioTunerProps = {
  /** Station names printed along the scale. */
  stations?: string[];
  /** Controlled station index. */
  value?: number;
  /** Starting station index when uncontrolled. */
  defaultValue?: number;
  /** Called when the tuner settles on a new station. */
  onChange?: (index: number, station: string) => void;
  /** Colour of the wooden cabinet. */
  color?: string;
  /** Colour of the dial lamp behind the glass. */
  glowColor?: string;
  /** Colour of the needle. */
  needleColor?: string;
  /** A tick at each station passed and a clunk on lock. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const W = 330;
const H = 344;
const DIAL = { x: 22, y: 22, w: W - 44, h: 124 };
const INSET = 34; // scale margin inside the glass
const SCALE_X = DIAL.x + INSET;
const SCALE_W = DIAL.w - INSET * 2;
const SCALE_Y = DIAL.y + 66;
const KR = 62;
const KBOX = KR * 2 + 28;
const KC = KBOX / 2;
const KNOB = { x: W / 2, y: 243 };
const PER = 80; // knob degrees per station
const SPRING = { damping: 17, stiffness: 190, mass: 0.7 };

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);

export function RadioTuner({
  stations = ["Jazz", "News", "Lo-fi", "Rock", "Opera"],
  value,
  defaultValue = 0,
  onChange,
  color = "#7a4520",
  glowColor = "#ffcf7a",
  needleColor = "#ef3b2d",
  haptics = true,
  style,
}: RadioTunerProps) {
  const buzz = useHaptics(haptics);
  const n = Math.max(1, stations.length);
  const last = n - 1;
  const xOf = (i: number) => SCALE_X + (last === 0 ? SCALE_W / 2 : (i / last) * SCALE_W);

  const [inner, setInner] = useState(defaultValue);
  const [rev, setRev] = useState(0); // bumps after release so a controlled value re-asserts itself
  const index = clamp(Math.round(value ?? inner), 0, last);

  const p = useSharedValue(index); // continuous station position
  const g = useRef({ active: false, cx: 0, cy: 0, phi: 0, p: index, near: index });

  useEffect(() => {
    if (g.current.active) return;
    g.current.p = index;
    p.value = withSpring(index, SPRING);
  }, [index, last, rev, p]);

  const tune = (i: number) => {
    const next = clamp(i, 0, last);
    g.current.p = next;
    p.value = withSpring(next, SPRING);
    if (next !== index) {
      buzz("medium");
      if (value === undefined) setInner(next);
      onChange?.(next, stations[next] ?? "");
    }
    setRev((r) => r + 1);
  };

  const phiOf = (e: GestureResponderEvent) => {
    const dx = e.nativeEvent.pageX - g.current.cx;
    const dy = e.nativeEvent.pageY - g.current.cy;
    return { phi: (Math.atan2(dy, dx) * 180) / Math.PI, dist: Math.hypot(dx, dy) };
  };
  const onStart = (e: GestureResponderEvent) => {
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    const d = g.current;
    cancelAnimation(p);
    d.active = true;
    d.p = p.value;
    d.near = Math.round(d.p);
    d.cx = pageX - (Number.isFinite(locationX) ? locationX : KC) + KC;
    d.cy = pageY - (Number.isFinite(locationY) ? locationY : KC) + KC;
    d.phi = phiOf(e).phi;
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (!d.active) return;
    const { phi, dist } = phiOf(e);
    const delta = ((((phi - d.phi + 180) % 360) + 360) % 360) - 180;
    d.phi = phi;
    if (dist < 10) return;
    d.p = clamp(d.p + delta / PER, -0.12, last + 0.12);
    p.value = d.p;
    const near = clamp(Math.round(d.p), 0, last);
    if (near !== d.near) {
      d.near = near;
      buzz("tick");
    }
  };
  const onEnd = () => {
    const d = g.current;
    if (!d.active) return;
    d.active = false;
    tune(Math.round(d.p));
  };

  const art = useMemo(() => {
    const make = (d: string) => Skia.Path.MakeFromSVGString(d || "M0 0")!;
    let minor = "";
    let major = "";
    const gaps = Math.max(1, last) * 8;
    for (let k = -2; k <= gaps + 2; k++) {
      const x = SCALE_X + (k / gaps) * SCALE_W;
      const isStation = last > 0 && k % 8 === 0 && k >= 0 && k <= gaps;
      const seg = `M${x.toFixed(2)} ${SCALE_Y - (isStation ? 11 : 4)}V${SCALE_Y + (isStation ? 11 : 4)}`;
      if (isStation) major += seg;
      else minor += seg;
    }
    let grain = "";
    for (let k = 0; k < 26; k++) {
      const y = 6 + k * 13 + ((k * 37) % 7);
      const a = ((k * 53) % 11) - 5;
      grain += `M0 ${y}C${W * 0.3} ${y + a} ${W * 0.65} ${y - a * 1.4} ${W} ${y + a * 0.5}`;
    }
    let slats = "";
    for (let k = 0; k < 6; k++) {
      const y = 190 + k * 20;
      slats += `M30 ${y}H72M${W - 72} ${y}H${W - 30}`;
    }
    let knurl = "";
    for (let k = 0; k < 60; k++) {
      const a = (k / 60) * Math.PI * 2;
      knurl += `M${KC + Math.cos(a) * (KR - 9)} ${KC + Math.sin(a) * (KR - 9)}L${KC + Math.cos(a) * (KR + 1)} ${KC + Math.sin(a) * (KR + 1)}`;
    }
    return { minor: make(minor), major: make(major), grain: make(grain), slats: make(slats), knurl: make(knurl) };
  }, [last]);

  // 1 when dead on a station, 0 halfway between two
  const signal = useDerivedValue(() => {
    const off = Math.abs(p.value - Math.min(Math.max(Math.round(p.value), 0), last));
    return Math.max(0, 1 - off * 2.4);
  });
  const lampO = useDerivedValue(() => 0.45 + 0.55 * signal.value);
  const eyeR = useDerivedValue(() => 1.5 + 4 * signal.value);

  const needleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (last === 0 ? SCALE_W / 2 : (p.value / last) * SCALE_W) - 7 }],
  }));
  const knobStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${p.value * PER}deg` }] }));

  const claim = () => true;
  const deny = () => false;
  const stagger = n > 4;
  const slot = last === 0 ? SCALE_W : SCALE_W / last;
  const labelW = Math.min(76, stagger ? slot * 1.8 : slot);

  return (
    <View style={[{ width: W, height: H }, style]}>
      <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
        <RoundedRect x={8} y={14} width={W - 16} height={H - 30} r={30} color="rgba(0,0,0,0.7)">
          <BlurMask blur={12} style="normal" />
        </RoundedRect>
        {/* feet */}
        <RoundedRect x={42} y={H - 26} width={40} height={18} r={5} color="#1c120b" />
        <RoundedRect x={W - 82} y={H - 26} width={40} height={18} r={5} color="#1c120b" />
        {/* cabinet */}
        <Group clip={{ rect: { x: 4, y: 4, width: W - 8, height: H - 22 }, rx: 28, ry: 28 }}>
          <RoundedRect x={4} y={4} width={W - 8} height={H - 22} r={28} color={color} />
          <Path path={art.grain} style="stroke" strokeWidth={2.2} color="rgba(30,10,0,0.28)" />
          <RoundedRect x={4} y={4} width={W - 8} height={H - 22} r={28}>
            <LinearGradient
              start={vec(0, 0)}
              end={vec(W * 0.35, H)}
              colors={["rgba(255,226,190,0.34)", "rgba(255,255,255,0)", "rgba(0,0,0,0.5)"]}
              positions={[0, 0.35, 1]}
            />
          </RoundedRect>
        </Group>
        <RoundedRect x={5} y={5} width={W - 10} height={H - 24} r={27} style="stroke" strokeWidth={1.5}>
          <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={["rgba(255,230,200,0.6)", "rgba(255,230,200,0.05)", "rgba(0,0,0,0.6)"]} />
        </RoundedRect>
        {/* speaker slots */}
        <Path path={art.slats} style="stroke" strokeWidth={7} strokeCap="round" color="rgba(15,6,0,0.75)" />
        {/* brass bezel and glass */}
        <RoundedRect x={DIAL.x - 5} y={DIAL.y - 5} width={DIAL.w + 10} height={DIAL.h + 10} r={17}>
          <LinearGradient start={vec(0, DIAL.y)} end={vec(W, DIAL.y + DIAL.h)} colors={["#f6dc9a", "#8a6a2c", "#e5c376", "#6d511f"]} />
        </RoundedRect>
        <RoundedRect x={DIAL.x} y={DIAL.y} width={DIAL.w} height={DIAL.h} r={12} color="#1c1208" />
        <Group opacity={lampO}>
          <Group clip={{ rect: { x: DIAL.x, y: DIAL.y, width: DIAL.w, height: DIAL.h }, rx: 12, ry: 12 }}>
            <RoundedRect x={DIAL.x} y={DIAL.y} width={DIAL.w} height={DIAL.h} r={12}>
              <RadialGradient c={vec(W / 2, DIAL.y + DIAL.h * 0.65)} r={DIAL.w * 0.62} colors={[glowColor, "rgba(150,80,20,0.25)"]} />
            </RoundedRect>
          </Group>
        </Group>
        <Path path={art.minor} style="stroke" strokeWidth={1} color="rgba(30,16,4,0.65)" />
        <Path path={art.major} style="stroke" strokeWidth={2.2} color="#2a1606" />
        <RoundedRect x={SCALE_X - 14} y={SCALE_Y - 0.5} width={SCALE_W + 28} height={1} r={0.5} color="rgba(42,22,6,0.8)" />
        {/* signal eye */}
        <Circle cx={W / 2} cy={DIAL.y + DIAL.h - 14} r={7.5} color="#0b1a10" />
        <Circle cx={W / 2} cy={DIAL.y + DIAL.h - 14} r={eyeR} color="#4ade80">
          <BlurMask blur={1.5} style="solid" />
        </Circle>
        {/* knob seat */}
        <Circle cx={KNOB.x} cy={KNOB.y + 2} r={KR + 12} color="rgba(0,0,0,0.35)" />
        <Circle cx={KNOB.x} cy={KNOB.y} r={KR + 9} style="stroke" strokeWidth={2} color="#c9a457" />
        <Circle cx={KNOB.x + 4} cy={KNOB.y + 11} r={KR} color="rgba(0,0,0,0.65)">
          <BlurMask blur={9} style="normal" />
        </Circle>
      </Canvas>

      {stations.map((s, i) => (
        <View
          key={`${i}-${s}`}
          style={[styles.label, { left: xOf(i) - labelW / 2, width: labelW, top: DIAL.y + (stagger && i % 2 === 1 ? 84 : 24) }]}
          accessible
          accessibilityRole="button"
          accessibilityLabel={`Tune to ${s}`}
          accessibilityState={{ selected: i === index }}
          onAccessibilityTap={() => tune(i)}
          onStartShouldSetResponder={claim}
          onResponderRelease={() => tune(i)}
        >
          <Text allowFontScaling={false} numberOfLines={1} style={[styles.labelText, i === index && styles.labelOn]}>
            {s}
          </Text>
        </View>
      ))}

      <Animated.View pointerEvents="none" style={[{ position: "absolute", left: SCALE_X, top: DIAL.y + 6, width: 14, height: DIAL.h - 30 }, needleStyle]}>
        <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
          <RoundedRect x={8} y={2} width={3} height={DIAL.h - 32} r={1.5} color="rgba(0,0,0,0.4)">
            <BlurMask blur={2} style="normal" />
          </RoundedRect>
          <RoundedRect x={5.75} y={0} width={2.5} height={DIAL.h - 32} r={1.25} color={needleColor} />
          <RoundedRect x={3} y={0} width={8} height={6} r={2} color={needleColor} />
        </Canvas>
      </Animated.View>

      {/* glass reflection over scale and needle */}
      <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
        <RoundedRect x={DIAL.x} y={DIAL.y} width={DIAL.w} height={DIAL.h} r={12}>
          <LinearGradient
            start={vec(DIAL.x, DIAL.y)}
            end={vec(DIAL.x + DIAL.w * 0.5, DIAL.y + DIAL.h)}
            colors={["rgba(255,255,255,0.22)", "rgba(255,255,255,0.07)", "rgba(255,255,255,0)", "rgba(255,255,255,0)"]}
            positions={[0, 0.45, 0.46, 1]}
          />
        </RoundedRect>
        <RoundedRect x={DIAL.x + 0.5} y={DIAL.y + 0.5} width={DIAL.w - 1} height={DIAL.h - 1} r={12} style="stroke" strokeWidth={1.5} color="rgba(0,0,0,0.6)" />
      </Canvas>

      {/* knob */}
      <View
        style={{ position: "absolute", left: KNOB.x - KC, top: KNOB.y - KC, width: KBOX, height: KBOX }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Tuning knob"
        accessibilityValue={{ text: stations[index] ?? "" }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => tune(index + (e.nativeEvent.actionName === "increment" ? 1 : -1))}
        onStartShouldSetResponder={claim}
        onResponderTerminationRequest={deny}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
      >
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, knobStyle]}>
          <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Circle cx={KC} cy={KC} r={KR} color="#241a14" />
            <Path path={art.knurl} style="stroke" strokeWidth={3} color="#5a4638" />
            <Circle cx={KC} cy={KC} r={KR - 10} color="#1b130e" />
            <Circle cx={KC} cy={KC - KR + 21} r={4.5} color="#f4ead5" />
          </Canvas>
        </Animated.View>
        {/* fixed light over the turning knob */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Circle cx={KC} cy={KC} r={KR + 1}>
              <LinearGradient
                start={vec(KC - KR, KC - KR)}
                end={vec(KC + KR, KC + KR)}
                colors={["rgba(255,240,220,0.3)", "rgba(255,255,255,0)", "rgba(0,0,0,0.55)"]}
              />
            </Circle>
            <Circle cx={KC} cy={KC} r={KR - 26}>
              <LinearGradient start={vec(KC - 26, KC - 32)} end={vec(KC + 26, KC + 32)} colors={["#fbe7b0", "#b08a3e", "#6b4f1d"]} />
            </Circle>
            <Circle cx={KC} cy={KC} r={KR - 31}>
              <RadialGradient c={vec(KC - 10, KC - 12)} r={46} colors={["#f3d98f", "#a9833a"]} />
            </Circle>
            <Circle cx={KC} cy={KC} r={KR - 26} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.5)" />
          </Canvas>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { position: "absolute", height: 20, alignItems: "center", justifyContent: "center" },
  labelText: { color: "rgba(42,22,6,0.72)", fontSize: 11, fontWeight: "700", letterSpacing: 0.4, textTransform: "uppercase" },
  labelOn: { color: "#1a0c02", fontWeight: "900" },
});
