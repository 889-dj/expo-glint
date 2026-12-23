import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import {
  BlurMask,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Rect,
  RoundedRect,
  rect,
  rrect,
  vec,
} from "@shopify/react-native-skia";
import { useHaptics } from "./use-haptics";

/**
 * RockerSwitch — a wall rocker switch. Soft-touch slab in a recessed bezel on a
 * faceplate with two screws. The slab pivots around its centre line: one half
 * sinks, the other pops out, the sheen sweeps across and the raised edge casts
 * a little shadow. Press darkens the half under your finger, release clicks it
 * over (quick ease-in, a hair past the detent, clamped settle, no wobble). A
 * short drag across the pivot works too. The "I" locator and status LED glow.
 *
 * Colours: `offColor` is the rocker plastic, `housingColor` the faceplate and
 * `onColor` the glow of the "I" mark (and the LED unless `ledColor` is set).
 * Pass charcoal values for a dark plate.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type RockerSwitchProps = {
  /** Controlled value. */
  value?: boolean;
  defaultValue?: boolean;
  onChange?: (value: boolean) => void;
  /** Glow colour of the lit "I" mark when on. */
  onColor?: string;
  /** Colour of the rocker plastic. */
  offColor?: string;
  /** Colour of the faceplate. */
  housingColor?: string;
  /** Colour of the status LED. Defaults to `onColor`. */
  ledColor?: string;
  /** Faceplate width in px; the plate is 1.5x as tall. */
  size?: number;
  disabled?: boolean;
  /** Print the I / O marks. */
  showLabels?: boolean;
  /** Show the two faceplate screws. */
  showScrews?: boolean;
  /** Show the small status LED. */
  showLed?: boolean;
  /** Click felt when you flip the switch. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const TILT = 11; // degrees at full flip
const PERSPECTIVE = 520;

// ---- colour helpers --------------------------------------------------------
function rgbOf(c: string): [number, number, number] {
  let h = c.trim();
  if (h.startsWith("#")) {
    h = h.slice(1);
    if (h.length === 3) h = h.split("").map((x) => x + x).join("");
    if (h.length >= 6) {
      const n = parseInt(h.slice(0, 6), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
  }
  const m = c.match(/\d+(\.\d+)?/g);
  if (m && m.length >= 3) return [Number(m[0]), Number(m[1]), Number(m[2])];
  return [240, 237, 228];
}
const clamp = (v: number, a: number, b: number) => {
  "worklet";
  return Math.min(Math.max(v, a), b);
};
function mix(c: string, target: number, amt: number, alpha = 1) {
  const [r, g, b] = rgbOf(c);
  const f = (x: number) => Math.round(x + (target - x) * amt);
  return `rgba(${f(r)},${f(g)},${f(b)},${alpha})`;
}
function lum(c: string) {
  const [r, g, b] = rgbOf(c);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
const rgba = (r: number, g: number, b: number, a: number) => `rgba(${r},${g},${b},${a})`;

export function RockerSwitch({
  value,
  defaultValue = false,
  onChange,
  onColor = "#22c55e",
  offColor = "#f3f0e8",
  housingColor = "#e8e4d9",
  ledColor,
  size = 112,
  disabled = false,
  showLabels = true,
  showScrews = true,
  showLed = true,
  haptics = true,
  style,
}: RockerSwitchProps) {
  const buzz = useHaptics(haptics);
  const [inner, setInner] = useState(defaultValue);
  const on = value ?? inner;
  const onRef = useRef(on);
  onRef.current = on;

  const t = useSharedValue(on ? 1 : -1); // -1 = top out / 1 = top pressed in (on)
  const press = useSharedValue(0);
  const pressHalf = useSharedValue(-1); // -1 top, 1 bottom
  const touch = useRef({ active: false, fired: false, y0: 0, ly0: 0 });
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const target = on ? 1 : -1;
    t.value = withSequence(
      // quick ease-in press down to just past the detent...
      withTiming(target * 1.08, { duration: 85, easing: Easing.in(Easing.cubic) }),
      // ...then a clamped settle, never swings back through the target.
      withSpring(target, { damping: 30, stiffness: 620, mass: 0.5, overshootClamping: true }),
    );
  }, [on, t]);

  const toggle = useCallback(() => {
    const next = !onRef.current;
    buzz("medium");
    if (value === undefined) setInner(next);
    onChange?.(next);
  }, [value, onChange, buzz]);

  // ---- geometry -------------------------------------------------------------
  const s = size;
  const W = s;
  const H = Math.round(s * 1.5);
  const m = Math.round(s * 0.14); // canvas margin for the outer shadow
  const plateR = s * 0.085;
  const bx = Math.round(s * 0.14);
  const by = Math.round(s * 0.15);
  const bw = W - bx * 2;
  const bh = H - by * 2;
  const bezelR = s * 0.06;
  const gap = Math.max(2, Math.round(s * 0.03));
  const rw = bw - gap * 2;
  const rh = bh - gap * 2;
  const rr = s * 0.042;
  const c = rh / 2;

  // ---- colour palette -------------------------------------------------------
  const plateLight = lum(housingColor) > 0.5;
  const rockLight = lum(offColor) > 0.5;
  const led = ledColor ?? onColor;
  const plateTop = mix(housingColor, 255, plateLight ? 0.35 : 0.1);
  const plateBot = mix(housingColor, 0, plateLight ? 0.07 : 0.3);
  const bezelTop = mix(housingColor, 0, 0.78);
  const bezelBot = mix(housingColor, 0, 0.55);
  const slabTop = mix(offColor, 255, rockLight ? 0.45 : 0.1);
  const slabMid = mix(offColor, 255, 0);
  const slabBot = mix(offColor, 0, rockLight ? 0.09 : 0.35);
  const print = rockLight ? rgba(40, 38, 34, 0.45) : rgba(255, 255, 255, 0.38);
  const printEdge = rockLight ? rgba(255, 255, 255, 0.8) : rgba(0, 0, 0, 0.55);
  const shine = rockLight ? 1 : 0.55; // highlight strength multiplier
  const litBar = mix(onColor, 255, 0.4);

  // ---- derived values for Skia ---------------------------------------------
  const topDark = useDerivedValue(() => clamp(t.value, 0, 1));
  const botDark = useDerivedValue(() => clamp(-t.value, 0, 1));
  const topEdge = useDerivedValue(() => clamp(-t.value * 1.2, 0, 1));
  const botEdge = useDerivedValue(() => clamp(t.value * 1.2, 0, 1));
  const pressTop = useDerivedValue(() => press.value * (pressHalf.value < 0 ? 1 : 0));
  const pressBot = useDerivedValue(() => press.value * (pressHalf.value > 0 ? 1 : 0));
  const sheenT = useDerivedValue(() => [{ translateY: t.value * rh * 0.27 }]);
  const sheenO = useDerivedValue(() => 0.2 + 0.6 * Math.min(Math.abs(t.value), 1));
  const onAmt = useDerivedValue(() => clamp((t.value + 0.15) / 1.15, 0, 1));
  const topShadowO = useDerivedValue(() => clamp(-t.value, 0, 1) * 0.85);
  const botShadowO = useDerivedValue(() => clamp(t.value, 0, 1) * 0.85);
  const dim = useDerivedValue(() => 1 - clamp((t.value + 0.15) / 1.15, 0, 1));

  const rockerStyle = useAnimatedStyle(() => {
    const tt = t.value - pressHalf.value * press.value * 0.17;
    return { transform: [{ perspective: PERSPECTIVE }, { rotateX: `${tt * TILT}deg` }] };
  });

  // ---- touch ---------------------------------------------------------------
  const onStart = (e: GestureResponderEvent) => {
    if (disabled) return;
    const n = e.nativeEvent;
    touch.current = { active: true, fired: false, y0: n.pageY, ly0: n.locationY };
    pressHalf.value = n.locationY < H / 2 ? -1 : 1;
    press.value = withTiming(1, { duration: 70, easing: Easing.out(Easing.quad) });
  };
  const release = () => {
    press.value = withTiming(0, { duration: 110, easing: Easing.out(Easing.quad) });
  };
  const onMove = (e: GestureResponderEvent) => {
    const tc = touch.current;
    if (!tc.active || tc.fired || disabled) return;
    const dy = e.nativeEvent.pageY - tc.y0;
    const crossed = (tc.ly0 < H / 2 && tc.ly0 + dy >= H / 2) || (tc.ly0 >= H / 2 && tc.ly0 + dy < H / 2);
    if (crossed && Math.abs(dy) > s * 0.06) {
      tc.fired = true;
      release();
      toggle();
    }
  };
  const onEnd = () => {
    const tc = touch.current;
    if (!tc.active) return;
    tc.active = false;
    release();
    if (!tc.fired) toggle();
  };
  const onCancel = () => {
    touch.current.active = false;
    release();
  };

  const canvasBack = StyleSheet.flatten([
    StyleSheet.absoluteFill,
    { left: -m, top: -m, right: undefined, bottom: undefined, width: W + m * 2, height: H + m * 2 },
  ]);
  const hFade = (y: number, h: number, peak: string, x0 = 0, w = rw) => (
    <Rect x={x0} y={y} width={w} height={h}>
      <LinearGradient start={vec(x0, 0)} end={vec(x0 + w, 0)} colors={["rgba(255,255,255,0)", peak, "rgba(255,255,255,0)"]} />
    </Rect>
  );

  // marks
  const barW = Math.max(3, s * 0.04);
  const barH = s * 0.15;
  const ringR = s * 0.048;
  const ringW = Math.max(1.6, s * 0.016);
  const yI = rh * 0.2;
  const yO = rh * 0.8;
  const cx = rw / 2;

  // screws / led
  const screwR = Math.max(2, s * 0.03);
  const screwY = by / 2;
  const ledX = W - bx - s * 0.02;
  const ledY = H - by / 2;
  const ledR = Math.max(1.6, s * 0.02);

  return (
    <View
      style={[{ width: W, height: H, opacity: disabled ? 0.5 : 1 }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onCancel}
      accessible
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled }}
      onAccessibilityTap={disabled ? undefined : toggle}
    >
      {/* Faceplate, bezel, cast shadows, screws, LED. */}
      <Canvas pointerEvents="none" style={canvasBack}>
        <Group transform={[{ translateX: m }, { translateY: m }]}>
          {/* outer drop shadow on the wall */}
          <RoundedRect x={1} y={s * 0.05} width={W - 2} height={H - 2} r={plateR} color="rgba(0,0,0,0.38)">
            <BlurMask blur={s * 0.06} style="normal" />
          </RoundedRect>
          <RoundedRect x={0} y={s * 0.012} width={W} height={H} r={plateR} color="rgba(0,0,0,0.25)">
            <BlurMask blur={1.2} style="normal" />
          </RoundedRect>
          {/* plate */}
          <RoundedRect x={0} y={0} width={W} height={H} r={plateR}>
            <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={[plateTop, housingColor, plateBot]} positions={[0, 0.35, 1]} />
          </RoundedRect>
          {/* bevel: lit top edge, shaded bottom edge */}
          <RoundedRect x={0.75} y={0.75} width={W - 1.5} height={H - 1.5} r={plateR - 0.75} style="stroke" strokeWidth={1.5}>
            <LinearGradient
              start={vec(0, 0)}
              end={vec(0, H)}
              colors={[rgba(255, 255, 255, plateLight ? 0.95 : 0.22), rgba(255, 255, 255, 0.0), rgba(0, 0, 0, plateLight ? 0.18 : 0.5)]}
              positions={[0, 0.5, 1]}
            />
          </RoundedRect>
          <RoundedRect x={0.25} y={0.25} width={W - 0.5} height={H - 0.5} r={plateR} style="stroke" strokeWidth={0.5} color="rgba(0,0,0,0.28)" />

          {/* lip around the cutout: dark above, light below */}
          <RoundedRect x={bx - 1} y={by - 1} width={bw + 2} height={bh + 2} r={bezelR + 1} style="stroke" strokeWidth={1.5}>
            <LinearGradient
              start={vec(0, by)}
              end={vec(0, by + bh)}
              colors={[rgba(0, 0, 0, 0.3), rgba(0, 0, 0, 0.1), rgba(255, 255, 255, plateLight ? 0.9 : 0.2)]}
              positions={[0, 0.55, 1]}
            />
          </RoundedRect>
          {/* recessed bezel */}
          <RoundedRect x={bx} y={by} width={bw} height={bh} r={bezelR}>
            <LinearGradient start={vec(0, by)} end={vec(0, by + bh)} colors={[bezelTop, bezelBot]} />
          </RoundedRect>
          {/* inner top shadow of the recess */}
          <Group clip={rrect(rect(bx, by, bw, bh), bezelR, bezelR)}>
            <Rect x={bx} y={by} width={bw} height={bh * 0.12}>
              <LinearGradient start={vec(0, by)} end={vec(0, by + bh * 0.12)} colors={["rgba(0,0,0,0.55)", "rgba(0,0,0,0)"]} />
            </Rect>
            {/* shadow cast by the raised edge onto the bezel */}
            <Group opacity={topShadowO}>
              <RoundedRect x={bx + gap * 2} y={by + gap * 0.2} width={bw - gap * 4} height={gap * 3} r={gap} color="rgba(0,0,0,0.95)">
                <BlurMask blur={gap * 1.4} style="normal" />
              </RoundedRect>
            </Group>
            <Group opacity={botShadowO}>
              <RoundedRect x={bx + gap * 2} y={by + bh - gap * 3.2} width={bw - gap * 4} height={gap * 3} r={gap} color="rgba(0,0,0,0.95)">
                <BlurMask blur={gap * 1.4} style="normal" />
              </RoundedRect>
            </Group>
          </Group>

          {/* screws */}
          {showScrews ? (
            <>
              {[screwY, H - screwY].map((y, i) => (
                <Group key={i}>
                  <Circle cx={W / 2} cy={y + 0.8} r={screwR + 0.4} color={plateLight ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.15)"} />
                  <Circle cx={W / 2} cy={y} r={screwR}>
                    <LinearGradient
                      start={vec(W / 2, y - screwR)}
                      end={vec(W / 2, y + screwR)}
                      colors={[mix(housingColor, 255, 0.25), mix(housingColor, 0, 0.28)]}
                    />
                  </Circle>
                  <Circle cx={W / 2} cy={y} r={screwR} style="stroke" strokeWidth={0.6} color="rgba(0,0,0,0.35)" />
                  <Rect
                    x={W / 2 - screwR * 0.7}
                    y={y - 0.5}
                    width={screwR * 1.4}
                    height={1}
                    color="rgba(0,0,0,0.55)"
                    transform={[{ rotate: i === 0 ? -0.5 : 0.35 }]}
                    origin={vec(W / 2, y)}
                  />
                </Group>
              ))}
            </>
          ) : null}

          {/* status LED on the plate */}
          {showLed ? (
            <>
              <Circle cx={ledX} cy={ledY + 0.7} r={ledR + 0.9} color={plateLight ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.12)"} />
              <Circle cx={ledX} cy={ledY} r={ledR + 0.7} color="rgba(0,0,0,0.5)" />
              <Circle cx={ledX} cy={ledY} r={ledR} color={mix(led, 0, 0.72)} />
              <Group opacity={onAmt}>
                <Circle cx={ledX} cy={ledY} r={ledR * 3.2} color={led} opacity={0.55}>
                  <BlurMask blur={ledR * 2.2} style="normal" />
                </Circle>
                <Circle cx={ledX} cy={ledY} r={ledR} color={led} />
                <Circle cx={ledX - ledR * 0.3} cy={ledY - ledR * 0.3} r={ledR * 0.38} color="rgba(255,255,255,0.85)" />
              </Group>
            </>
          ) : null}
        </Group>
      </Canvas>

      {/* The rocker slab, pivoting about its horizontal centre line. */}
      <Animated.View
        pointerEvents="none"
        style={[{ position: "absolute", left: bx + gap, top: by + gap, width: rw, height: rh }, rockerStyle]}
      >
        <Canvas
          pointerEvents="none"
          style={StyleSheet.flatten([{ position: "absolute", left: 0, top: 0, width: rw, height: rh }])}
        >
          <Group clip={rrect(rect(0, 0, rw, rh), rr, rr)}>
            {/* base plastic */}
            <Rect x={0} y={0} width={rw} height={rh}>
              <LinearGradient start={vec(0, 0)} end={vec(0, rh)} colors={[slabTop, slabMid, slabBot]} positions={[0, 0.45, 1]} />
            </Rect>
            {/* soft sideways falloff so the slab reads as slightly domed */}
            <Rect x={0} y={0} width={rw} height={rh}>
              <LinearGradient
                start={vec(0, 0)}
                end={vec(rw, 0)}
                colors={["rgba(0,0,0,0.10)", "rgba(0,0,0,0)", "rgba(0,0,0,0)", "rgba(0,0,0,0.10)"]}
                positions={[0, 0.18, 0.82, 1]}
              />
            </Rect>

            {/* half tilting away is darker, deepest at its outer edge */}
            <Group opacity={topDark}>
              <Rect x={0} y={0} width={rw} height={c}>
                <LinearGradient start={vec(0, 0)} end={vec(0, c)} colors={["rgba(20,18,14,0.26)", "rgba(20,18,14,0.08)"]} />
              </Rect>
            </Group>
            <Group opacity={botDark}>
              <Rect x={0} y={c} width={rw} height={c}>
                <LinearGradient start={vec(0, c)} end={vec(0, rh)} colors={["rgba(20,18,14,0.08)", "rgba(20,18,14,0.26)"]} />
              </Rect>
            </Group>

            {/* sheen on the half tilting toward you, sweeps as the slab flips */}
            <Group transform={sheenT} opacity={sheenO}>
              <Rect x={0} y={c - rh * 0.22} width={rw} height={rh * 0.44}>
                <LinearGradient
                  start={vec(0, c - rh * 0.22)}
                  end={vec(0, c + rh * 0.22)}
                  colors={["rgba(255,255,255,0)", `rgba(255,255,255,${0.55 * shine})`, "rgba(255,255,255,0)"]}
                />
              </Rect>
            </Group>

            {/* press darkening on the half under the finger */}
            <Group opacity={pressTop}>
              <Rect x={0} y={0} width={rw} height={c} color="rgba(20,18,14,0.16)" />
            </Group>
            <Group opacity={pressBot}>
              <Rect x={0} y={c} width={rw} height={c} color="rgba(20,18,14,0.16)" />
            </Group>

            {/* leading edge speculars on the raised half */}
            <Group opacity={topEdge}>
              {hFade(1.2, 1.6, `rgba(255,255,255,${0.95 * shine})`, rw * 0.06, rw * 0.88)}
              <Rect x={0} y={rr * 0.5} width={rw} height={rh * 0.1}>
                <LinearGradient start={vec(0, 0)} end={vec(0, rh * 0.1)} colors={[`rgba(255,255,255,${0.35 * shine})`, "rgba(255,255,255,0)"]} />
              </Rect>
            </Group>
            <Group opacity={botEdge}>
              {hFade(rh - 2.8, 1.6, `rgba(255,255,255,${0.95 * shine})`, rw * 0.06, rw * 0.88)}
              <Rect x={0} y={rh - rh * 0.1 - rr * 0.5} width={rw} height={rh * 0.1}>
                <LinearGradient start={vec(0, rh - rh * 0.1)} end={vec(0, rh)} colors={["rgba(255,255,255,0)", `rgba(255,255,255,${0.3 * shine})`]} />
              </Rect>
            </Group>

            {/* pivot: sharp specular with a dark crease below */}
            {hFade(c - 0.9, 1.3, `rgba(255,255,255,${0.9 * shine})`)}
            <Rect x={0} y={c + 0.4} width={rw} height={1.2}>
              <LinearGradient
                start={vec(0, 0)}
                end={vec(rw, 0)}
                colors={["rgba(0,0,0,0)", "rgba(20,18,14,0.22)", "rgba(0,0,0,0)"]}
              />
            </Rect>

            {/* printed marks */}
            {showLabels ? (
              <>
                {/* I bar */}
                <RoundedRect x={cx - barW / 2} y={yI - barH / 2 + 1} width={barW} height={barH} r={barW / 2} color={printEdge} />
                <RoundedRect x={cx - barW / 2} y={yI - barH / 2} width={barW} height={barH} r={barW / 2} color={print} />
                <Group opacity={onAmt}>
                  <RoundedRect x={cx - barW} y={yI - barH * 0.75} width={barW * 2} height={barH * 1.5} r={barW} color={onColor} opacity={0.5}>
                    <BlurMask blur={s * 0.035} style="normal" />
                  </RoundedRect>
                  <RoundedRect x={cx - barW / 2} y={yI - barH / 2} width={barW} height={barH} r={barW / 2} color={litBar} />
                </Group>
                {/* O ring */}
                <Circle cx={cx} cy={yO + 1} r={ringR} style="stroke" strokeWidth={ringW} color={printEdge} />
                <Group opacity={dim}>
                  <Circle cx={cx} cy={yO} r={ringR} style="stroke" strokeWidth={ringW} color={print} />
                </Group>
                <Group opacity={onAmt}>
                  <Circle cx={cx} cy={yO} r={ringR} style="stroke" strokeWidth={ringW} color={print} opacity={0.55} />
                </Group>
              </>
            ) : null}
          </Group>
          {/* rim: dark outline and a light inner rim along the top */}
          <RoundedRect x={0.5} y={0.5} width={rw - 1} height={rh - 1} r={rr} style="stroke" strokeWidth={1} color="rgba(20,18,14,0.3)" />
          <RoundedRect x={1.5} y={1.5} width={rw - 3} height={rh - 3} r={rr - 1} style="stroke" strokeWidth={1}>
            <LinearGradient
              start={vec(0, 0)}
              end={vec(0, rh)}
              colors={[`rgba(255,255,255,${0.7 * shine})`, "rgba(255,255,255,0)", "rgba(255,255,255,0)", `rgba(255,255,255,${0.25 * shine})`]}
              positions={[0, 0.2, 0.8, 1]}
            />
          </RoundedRect>
        </Canvas>
      </Animated.View>
    </View>
  );
}
