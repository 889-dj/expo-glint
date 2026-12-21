import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { MarqueeLights } from "../../components/glint/marquee-lights";
import { MarqueeTape } from "../../components/glint/marquee-tape";
import { MarqueeMatrix } from "../../components/glint/marquee-matrix";
import { Stage } from "../ui";

const hint = { color: "#71717a", fontSize: 13, marginTop: 12 } as const;

const MONO = { fontFamily: "Menlo, Consolas, 'Courier New', monospace" } as const;

const SHOWS = ["Expo", "Reanimated", "Skia", "Haptics", "Router"];
const TICKS: [string, string, boolean][] = [
  ["GLNT", "128.40", true],
  ["SKIA", "64.12", true],
  ["RNGH", "9.80", false],
  ["EXPO", "211.07", true],
  ["HERMES", "42.55", false],
  ["REAN", "87.31", true],
];

const styles = StyleSheet.create({
  bill: {
    color: "#ffe9b8",
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: 3,
    marginRight: 28,
    paddingVertical: 10,
    textShadowColor: "rgba(255,170,60,0.7)",
    textShadowRadius: 10,
    textShadowOffset: { width: 0, height: 0 },
  },
  tick: { flexDirection: "row", alignItems: "baseline", gap: 8, paddingVertical: 8, marginRight: 30 },
  sym: { ...MONO, color: "#2b2118", fontSize: 18, fontWeight: "800", letterSpacing: 1 },
  px: { ...MONO, color: "#4a3b2a", fontSize: 18 },
  chg: { ...MONO, fontSize: 15, fontWeight: "700" },
});

/** Alternative versions of this component, shown as chips on its demo screen. */
export const VARIANTS: { label: string; node: ReactNode }[] = [
  {
    label: "Theatre Lights",
    node: (
      <Stage>
        <View style={{ alignSelf: "stretch", marginHorizontal: -8 }}>
          <MarqueeLights speed={46}>
            {SHOWS.map((t) => (
              <Text key={t} style={styles.bill}>
                {"★ "}
                {t.toUpperCase()}
              </Text>
            ))}
          </MarqueeLights>
        </View>
        <Text style={hint}>Hold the sign to freeze the chase, drag to scroll</Text>
      </Stage>
    ),
  },
  {
    label: "Ticker Tape",
    node: (
      <Stage>
        <View style={{ alignSelf: "stretch", marginHorizontal: -24 }}>
          <MarqueeTape speed={70}>
            {TICKS.map(([sym, px, up]) => (
              <View key={sym} style={styles.tick}>
                <Text style={styles.sym}>{sym}</Text>
                <Text style={styles.px}>{px}</Text>
                <Text style={[styles.chg, { color: up ? "#2f6b3a" : "#a3321f" }]}>{up ? "▲ 1.2" : "▼ 0.8"}</Text>
              </View>
            ))}
          </MarqueeTape>
        </View>
        <Text style={hint}>Pinch the tape to stop it, fling it to speed it up</Text>
      </Stage>
    ),
  },
  {
    label: "LED Matrix",
    node: (
      <Stage>
        <View style={{ alignSelf: "stretch", gap: 16 }}>
          <MarqueeMatrix text="NOW BOARDING  GATE 7  -  ALL ABOARD!" color="amber" speed={70} />
          <MarqueeMatrix text="0123456789 .,!?-+:'/*#$%&()=@" color="green" speed={52} reverse pitch={9} />
        </View>
        <Text style={hint}>Touch the board and the dots scatter</Text>
      </Stage>
    ),
  },
];
