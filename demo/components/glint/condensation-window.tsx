import { useCallback, useEffect, useMemo, useRef, type ComponentRef, type ReactNode } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Path,
  Points,
  RadialGradient,
  Rect,
  RoundedRect,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";

/**
 * CondensationWindow — a cold window pane, fogged over from the inside. Behind
 * the haze you can only make out soft colour. Drag a finger across the glass
 * and it wipes clear with a soft, slightly feathered edge, showing the scene
 * behind sharp; wipe long enough and a few fresh drips collect along the edge
 * of your stroke and run down. The fog does not stay away: the wiped patches
 * slowly close in from their edges and mist over again. Meanwhile tiny
 * droplets bead on the fog, swell, and every so often one gets heavy enough to
 * let go and run down the glass, leaving a thin clear trail behind it.
 *
 * Pass anything as `children` for what is behind the glass. The default is a
 * rainy city at night, full of bokeh.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type CondensationWindowProps = {
  /** What is behind the glass. */
  children?: ReactNode;
  /** Colour of the fog. */
  fogColor?: string;
  /** Seconds a wiped patch takes to fog over again. */
  regrow?: number;
  /** How many water droplets sit on the glass. */
  droplets?: number;
  width?: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
};

const MAX_DABS = 380;
const DAB_STRIDE = 3; // x, y, t0
const MAX_TRAIL = 520;
const TRAIL_STRIDE = 4; // x, y, t0, r
const MAX_DROPS = 60;
const DS = 9; // x, y, r, vy, run, rc, wait, alive, immune
const FRAME = 9;

function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number; locationX?: number; locationY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  const x = n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0;
  const y = n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0;
  return { x, y, lx: n.locationX ?? t?.locationX, ly: n.locationY ?? t?.locationY };
}

function CityScene({ w, h }: { w: number; h: number }) {
  const s = useMemo(() => {
    const r = rng(907);
    // skyline
    let sky = `M0 ${h}`;
    const wins: string[] = ["", "", ""];
    let x = 0;
    while (x < w) {
      const bw = 26 + r() * 34;
      const bh = h * (0.26 + r() * 0.34);
      const top = h * 0.82 - bh;
      sky += `L${x} ${top.toFixed(1)}L${(x + bw).toFixed(1)} ${top.toFixed(1)}`;
      for (let wy = top + 8; wy < h * 0.8; wy += 10) {
        for (let wx = x + 5; wx < x + bw - 6; wx += 9) {
          if (r() < 0.42) wins[Math.floor(r() * 3)] += `M${wx.toFixed(1)} ${wy.toFixed(1)}h4.5v5h-4.5z`;
        }
      }
      x += bw + 3;
    }
    sky += `L${w} ${h}Z`;
    const bokeh = [
      { c: "255,190,90", n: 20 },
      { c: "255,120,110", n: 12 },
      { c: "120,190,255", n: 12 },
      { c: "255,240,200", n: 10 },
    ].map((g) => {
      let fill = "";
      let big = "";
      for (let i = 0; i < g.n; i++) {
        const cx = r() * w;
        const cy = h * (0.35 + r() * 0.6);
        const rr = 6 + r() * 20;
        const d = `M${cx - rr} ${cy}a${rr} ${rr} 0 1 0 ${rr * 2} 0a${rr} ${rr} 0 1 0 ${-rr * 2} 0`;
        if (rr > 15) big += d;
        else fill += d;
      }
      return { c: g.c, fill, big };
    });
    return { sky, wins, bokeh };
  }, [w, h]);
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Rect x={0} y={0} width={w} height={h}>
        <LinearGradient start={vec(0, 0)} end={vec(0, h)} colors={["#0a0f2c", "#1d1a45", "#4a2350", "#a14a4a"]} positions={[0, 0.4, 0.75, 1]} />
      </Rect>
      <Circle cx={w * 0.7} cy={h * 0.82} r={w * 0.7}>
        <RadialGradient c={vec(w * 0.7, h * 0.82)} r={w * 0.7} colors={["rgba(255,160,80,0.5)", "rgba(255,160,80,0)"]} />
      </Circle>
      <Path path={s.sky} color="#0b0c1e" />
      <Path path={s.wins[0]} color="#ffd27a" />
      <Path path={s.wins[1]} color="#ffb05a" />
      <Path path={s.wins[2]} color="#bfe0ff" />
      {s.bokeh.map((g, i) => (
        <Group key={i}>
          <Path path={g.fill} color={`rgba(${g.c},0.5)`} />
          <Path path={g.big} color={`rgba(${g.c},0.28)`} />
          <Path path={g.big} style="stroke" strokeWidth={1.2} color={`rgba(${g.c},0.55)`} />
        </Group>
      ))}
    </Canvas>
  );
}

export function CondensationWindow({
  children,
  fogColor = "#c3d4e5",
  regrow = 9,
  droplets = 34,
  width = 300,
  height = 400,
  style,
}: CondensationWindowProps) {
  const w = Math.max(80, width);
  const h = Math.max(120, height);
  const regrowS = Math.max(1, regrow);
  const nDrops = Math.max(0, Math.min(MAX_DROPS, Math.round(droplets)));
  const R = Math.max(14, Math.min(w, h) * 0.07);
  const soft = 2.4 + R * 0.09;

  const dabs = useSharedValue<number[]>(new Array(MAX_DABS * DAB_STRIDE).fill(0));
  const trail = useSharedValue<number[]>(new Array(MAX_TRAIL * TRAIL_STRIDE).fill(0));
  const dr = useSharedValue<number[]>(new Array(MAX_DROPS * DS).fill(0));
  const now = useSharedValue(Date.now() / 1000);
  const down = useSharedValue(0);
  const fx = useSharedValue(0);
  const fy = useSharedValue(0);
  const nSV = useSharedValue(nDrops);
  const wSV = useSharedValue(w);
  const hSV = useSharedValue(h);
  const regSV = useSharedValue(regrowS);
  const RSV = useSharedValue(R);
  const dripT = useSharedValue(0);
  const trHead = useSharedValue(0);
  const seeded = useSharedValue(0);

  useEffect(() => {
    nSV.value = nDrops;
    wSV.value = w;
    hSV.value = h;
    regSV.value = regrowS;
    RSV.value = R;
  }, [nDrops, w, h, regrowS, R, nSV, wSV, hSV, regSV, RSV]);

  // JS-side ring buffer position for wipe dabs
  const head = useRef(0);
  const last = useRef<{ x: number; y: number } | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const active = useRef(false);
  const boxRef = useRef<ComponentRef<typeof View>>(null);

  useFrameCallback((info) => {
    const dt = Math.min(0.05, (info.timeSincePreviousFrame ?? 16) / 1000);
    const t = Date.now() / 1000;
    now.value = t;
    const W = wSV.value;
    const H = hSV.value;
    const rb = RSV.value;
    const reg = regSV.value;
    const want = nSV.value;
    const dd = dabs.value;

    const onFog = (x: number, y: number) => {
      "worklet";
      for (let i = 0; i < MAX_DABS; i++) {
        const o = i * DAB_STRIDE;
        const t0 = dd[o + 2];
        if (t0 <= 0) continue;
        const k = (t - t0) / reg;
        if (k >= 1) continue;
        const k2 = Math.max(0, (k - 0.12) / 0.88);
        const r = rb * Math.pow(1 - k2, 0.7) + 2;
        const ex = dd[o] - x;
        const ey = dd[o + 1] - y;
        if (ex * ex + ey * ey < r * r) return false;
      }
      return true;
    };

    dr.modify((a) => {
      "worklet";
      const spawn = (x: number, y: number, r: number, rc: number, wait: number, immune: number) => {
        for (let i = 0; i < MAX_DROPS; i++) {
          const o = i * DS;
          if (a[o + 7] === 0) {
            a[o] = x;
            a[o + 1] = y;
            a[o + 2] = r;
            a[o + 3] = 0;
            a[o + 4] = 0;
            a[o + 5] = rc;
            a[o + 6] = wait;
            a[o + 7] = 1;
            a[o + 8] = immune;
            return true;
          }
        }
        return false;
      };
      let alive = 0;
      for (let i = 0; i < MAX_DROPS; i++) if (a[i * DS + 7] === 1) alive++;
      // initial population
      if (seeded.value === 0) {
        seeded.value = 1;
        for (let k = 0; k < want; k++) {
          const r = 1.2 + Math.random() * Math.random() * 4.6;
          spawn(8 + Math.random() * (W - 16), 8 + Math.random() * (H - 16), r, 5 + Math.random() * 2.2, 0, 0);
        }
        alive = want;
      }
      // keep the population topped up: new beads form on the fog
      if (alive < want && Math.random() < dt * 2.2) {
        const x = 8 + Math.random() * (W - 16);
        const y = 8 + Math.random() * (H * 0.8);
        if (onFog(x, y)) spawn(x, y, 1 + Math.random() * 0.8, 4.6 + Math.random() * 2.4, 0, 0);
      }
      // fresh drips along a wipe
      if (down.value === 1) {
        dripT.value += dt;
        if (dripT.value > 0.22 && Math.random() < 0.5) {
          dripT.value = 0;
          const side = Math.random() < 0.5 ? -1 : 1;
          spawn(fx.value + side * rb * (0.7 + Math.random() * 0.5), fy.value + rb * (0.2 + Math.random() * 0.7), 2.6 + Math.random() * 2, 3.4, 0.5 + Math.random() * 2.5, 0.6);
        }
      }
      const tr = trail.value;
      for (let i = 0; i < MAX_DROPS; i++) {
        const o = i * DS;
        if (a[o + 7] !== 1) continue;
        if (a[o + 8] > 0) a[o + 8] -= dt;
        else {
          // wiped away?
          let hit = false;
          for (let j = 0; j < MAX_DABS; j++) {
            const q = j * DAB_STRIDE;
            const t0 = dd[q + 2];
            if (t0 <= 0 || t - t0 > 0.2) continue;
            const ex = dd[q] - a[o];
            const ey = dd[q + 1] - a[o + 1];
            if (ex * ex + ey * ey < rb * rb * 0.8) {
              hit = true;
              break;
            }
          }
          if (hit) {
            a[o + 7] = 0;
            continue;
          }
        }
        if (a[o + 4] === 0) {
          // beading: grow slowly, then let go
          a[o + 2] += dt * (0.1 + Math.random() * 0.12);
          a[o + 6] -= dt;
          if (a[o + 2] >= a[o + 5] && a[o + 6] <= 0) {
            a[o + 4] = 1;
            a[o + 3] = 8;
          }
        } else {
          // running: stick, slip, shed water
          const slip = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.3 + i * 1.9));
          const target = 26 + a[o + 2] * 7;
          a[o + 3] += (target * slip - a[o + 3]) * Math.min(1, dt * 3);
          const oy = a[o + 1];
          a[o + 1] += a[o + 3] * dt;
          a[o] += Math.sin(t * 3 + i * 2.2) * 2.2 * dt;
          a[o + 2] -= dt * 0.28;
          // clear trail behind the drop
          const steps = Math.floor((a[o + 1] - oy) / 1.6) + 1;
          for (let s2 = 0; s2 < steps; s2++) {
            const h0 = trHead.value;
            trHead.value = (h0 + 1) % MAX_TRAIL;
            const q = h0 * TRAIL_STRIDE;
            tr[q] = a[o];
            tr[q + 1] = oy + ((a[o + 1] - oy) * (s2 + 1)) / steps;
            tr[q + 2] = t;
            tr[q + 3] = Math.max(1.1, a[o + 2] * 0.55);
          }
          if (a[o + 2] < 1.3 || a[o + 1] > H + 8) a[o + 7] = 0;
        }
      }
      return a;
    });
  });

  const local = (e: GestureResponderEvent, first: boolean) => {
    const p = pt(e);
    if (first) {
      if (p.lx != null && p.ly != null) origin.current = { x: p.x - p.lx, y: p.y - p.ly };
      else boxRef.current?.measureInWindow((x, y) => (origin.current = { x, y }));
    }
    return { x: Math.max(0, Math.min(w, p.x - origin.current.x)), y: Math.max(0, Math.min(h, p.y - origin.current.y)) };
  };

  const dab = useCallback(
    (x: number, y: number) => {
      const i = head.current;
      head.current = (i + 1) % MAX_DABS;
      const t = Date.now() / 1000;
      dabs.modify((a) => {
        "worklet";
        a[i * DAB_STRIDE] = x;
        a[i * DAB_STRIDE + 1] = y;
        a[i * DAB_STRIDE + 2] = t;
        return a;
      });
    },
    [dabs],
  );

  const onStart = (e: GestureResponderEvent) => {
    const p = local(e, true);
    active.current = true;
    last.current = p;
    down.value = 1;
    fx.value = p.x;
    fy.value = p.y;
    dab(p.x, p.y);
  };
  const onMove = (e: GestureResponderEvent) => {
    if (!active.current) return;
    const p = local(e, false);
    fx.value = p.x;
    fy.value = p.y;
    const l = last.current;
    if (!l) return;
    const dx = p.x - l.x;
    const dy = p.y - l.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const spacing = Math.max(3, R * 0.4);
    if (d < spacing) return;
    const steps = Math.ceil(d / spacing);
    for (let i = 1; i <= steps; i++) dab(l.x + (dx * i) / steps, l.y + (dy * i) / steps);
    last.current = p;
  };
  const onEnd = () => {
    active.current = false;
    down.value = 0;
  };

  // ---- the holes in the fog ---------------------------------------------------
  const holes = useDerivedValue(() => {
    const t = now.value;
    const reg = regSV.value;
    const rb = RSV.value;
    const b0 = Skia.PathBuilder.Make();
    const b1 = Skia.PathBuilder.Make();
    const b2 = Skia.PathBuilder.Make();
    const a = dabs.value;
    for (let i = 0; i < MAX_DABS; i++) {
      const o = i * DAB_STRIDE;
      const t0 = a[o + 2];
      if (t0 <= 0) continue;
      const k = (t - t0) / reg;
      if (k >= 1) continue;
      const k2 = Math.max(0, (k - 0.12) / 0.88);
      const r = rb * Math.pow(1 - k2, 0.7);
      if (r < 1) continue;
      b0.addCircle(a[o], a[o + 1], r + soft * 2);
      b1.addCircle(a[o], a[o + 1], r + soft);
      b2.addCircle(a[o], a[o + 1], r);
    }
    const tr = trail.value;
    const ts = 1.2;
    for (let i = 0; i < MAX_TRAIL; i++) {
      const o = i * TRAIL_STRIDE;
      const t0 = tr[o + 2];
      if (t0 <= 0) continue;
      const k = (t - t0) / (reg * 0.55);
      if (k >= 1) continue;
      const r = tr[o + 3] * (1 - k * k);
      if (r < 0.5) continue;
      b0.addCircle(tr[o], tr[o + 1], r + ts * 2);
      b1.addCircle(tr[o], tr[o + 1], r + ts);
      b2.addCircle(tr[o], tr[o + 1], r);
    }
    // keep the paths non-empty
    b0.addCircle(-50, -50, 1);
    b1.addCircle(-50, -50, 1);
    b2.addCircle(-50, -50, 1);
    return [b0.build(), b1.build(), b2.build()];
  });
  const hole0 = useDerivedValue(() => holes.value[0]);
  const hole1 = useDerivedValue(() => holes.value[1]);
  const hole2 = useDerivedValue(() => holes.value[2]);

  // ---- droplets -----------------------------------------------------------------
  const drops = useDerivedValue(() => {
    const body = Skia.PathBuilder.Make();
    const rim = Skia.PathBuilder.Make();
    const hi = Skia.PathBuilder.Make();
    const sh = Skia.PathBuilder.Make();
    const a = dr.value;
    for (let i = 0; i < MAX_DROPS; i++) {
      const o = i * DS;
      if (a[o + 7] !== 1) continue;
      const x = a[o];
      const y = a[o + 1];
      const r = Math.max(0.6, a[o + 2]);
      const el = a[o + 4] === 1 ? 1.45 : 1;
      body.addOval(Skia.XYWHRect(x - r, y - r * el, r * 2, r * 2 * el));
      rim.addOval(Skia.XYWHRect(x - r, y - r * el, r * 2, r * 2 * el));
      sh.addOval(Skia.XYWHRect(x - r * 0.55 + r * 0.25, y - r * 0.3 * el + r * 0.55 * el, r * 1.1, r * 0.8 * el));
      hi.addCircle(x - r * 0.35, y - r * 0.4 * el, Math.max(0.4, r * 0.24));
    }
    return [body.build(), rim.build(), hi.build(), sh.build()];
  });
  const dBody = useDerivedValue(() => drops.value[0]);
  const dRim = useDerivedValue(() => drops.value[1]);
  const dHi = useDerivedValue(() => drops.value[2]);
  const dSh = useDerivedValue(() => drops.value[3]);

  // ---- fog texture --------------------------------------------------------------
  const tex = useMemo(() => {
    const r = rng(311);
    const n = Math.round((w * h) / 38);
    const mist = Array.from({ length: n }, () => vec(r() * w, r() * h));
    const fine = Array.from({ length: n }, () => vec(r() * w, r() * h));
    const dark = Array.from({ length: Math.round(n / 2) }, () => vec(r() * w, r() * h));
    let swirl = "";
    for (let i = 0; i < 16; i++) {
      const y = r() * h;
      const x = r() * w * 0.6;
      swirl += `M${x.toFixed(1)} ${y.toFixed(1)}q${(w * 0.2).toFixed(1)} ${(r() * 14 - 7).toFixed(1)} ${(w * (0.2 + r() * 0.4)).toFixed(1)} ${(r() * 8 - 4).toFixed(1)}`;
    }
    return { mist, fine, dark, swirl };
  }, [w, h]);

  const fogLayerColors = useMemo(() => [fogColor], [fogColor]);
  const canvasStyle = StyleSheet.flatten([StyleSheet.absoluteFill]);
  const A = 0.38; // each of the 3 layers
  const fogOpacity = A;

  return (
    <View ref={boxRef} style={[{ width: w, height: h }, style]} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      <View style={[StyleSheet.absoluteFill, styles.glass]} pointerEvents="none">
        {children ?? <CityScene w={w} h={h} />}
      </View>
      <Canvas style={canvasStyle} pointerEvents="none">
        <Group clip={hole0} invertClip>
          <Rect x={0} y={0} width={w} height={h} color={fogLayerColors[0]} opacity={fogOpacity} />
        </Group>
        <Group clip={hole1} invertClip>
          <Rect x={0} y={0} width={w} height={h} color={fogLayerColors[0]} opacity={fogOpacity} />
        </Group>
        <Group clip={hole2} invertClip>
          <Rect x={0} y={0} width={w} height={h} color={fogLayerColors[0]} opacity={fogOpacity} />
          {/* frost texture and beads live only on the fog */}
          <Rect x={0} y={0} width={w} height={h}>
            <LinearGradient start={vec(0, 0)} end={vec(w * 0.4, h)} colors={["rgba(255,255,255,0.22)", "rgba(255,255,255,0.02)", "rgba(190,215,240,0.18)"]} />
          </Rect>
          <Path path={tex.swirl} style="stroke" strokeWidth={9} strokeCap="round" color="rgba(255,255,255,0.05)" />
          <Points points={tex.mist} mode="points" style="stroke" strokeWidth={2.2} strokeCap="round" color="rgba(255,255,255,0.14)" />
          <Points points={tex.fine} mode="points" style="stroke" strokeWidth={1} color="rgba(255,255,255,0.3)" />
          <Points points={tex.dark} mode="points" style="stroke" strokeWidth={1} color="rgba(60,90,130,0.16)" />
        </Group>

        {/* droplets */}
        <Path path={dSh} color="rgba(30,50,80,0.22)" />
        <Path path={dBody} color="rgba(215,235,255,0.2)" />
        <Path path={dRim} style="stroke" strokeWidth={0.8} color="rgba(35,60,95,0.5)" />
        <Path path={dHi} color="rgba(255,255,255,0.95)" />

        {/* glass sheen and frame */}
        <Rect x={0} y={0} width={w} height={h}>
          <LinearGradient start={vec(0, 0)} end={vec(w, h * 0.5)} colors={["rgba(255,255,255,0.1)", "rgba(255,255,255,0)", "rgba(255,255,255,0.05)"]} positions={[0, 0.45, 1]} />
        </Rect>
        <RoundedRect x={FRAME / 2} y={FRAME / 2} width={w - FRAME} height={h - FRAME} r={6} style="stroke" strokeWidth={FRAME} color="#e9e5dc" />
        <RoundedRect x={FRAME + 0.5} y={FRAME + 0.5} width={Math.max(0, w - FRAME * 2 - 1)} height={Math.max(0, h - FRAME * 2 - 1)} r={3} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.18)" />
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  glass: { overflow: "hidden", borderRadius: 6, backgroundColor: "#0a0f2c" },
});
