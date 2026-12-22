import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ConfettiPopper } from "../../components/glint/confetti-popper";
import { ConfettiChampagne } from "../../components/glint/confetti-champagne";
import { ConfettiPinata } from "../../components/glint/confetti-pinata";
import { Stage } from "../ui";
import { useOverride } from "../overrides";

/** A pill button sitting at the bottom of a stage. */
function PillButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <View style={styles.btnWrap} pointerEvents="box-none">
      <Pressable onPress={onPress} style={styles.btn}>
        <Text style={styles.btnText}>{label}</Text>
      </Pressable>
    </View>
  );
}

function PopperDemo() {
  const [n, setN] = useState(0);
  return (
    <View style={{ flex: 1 }}>
      <Stage a="#5b3a6e" b="#2a3f5e">
        {null}
      </Stage>
      <View style={styles.area} pointerEvents="none">
        <ConfettiPopper trigger={n} {...useOverride("confetti-popper")} />
      </View>
      <PillButton label="Pop it" onPress={() => setN((x) => x + 1)} />
    </View>
  );
}

function ChampagneDemo() {
  const [n, setN] = useState(0);
  return (
    <View style={{ flex: 1 }}>
      <Stage a="#3b4a2a" b="#2a2f4a">
        {null}
      </Stage>
      <View style={styles.full} pointerEvents="none">
        <ConfettiChampagne trigger={n} origin={{ x: 0.5, y: 0.6 }} floorInset={120} {...useOverride("confetti-champagne")} />
      </View>
      <PillButton label="Pop the cork" onPress={() => setN((x) => x + 1)} />
    </View>
  );
}

function PinataDemo() {
  const [n, setN] = useState(0);
  return (
    <View style={{ flex: 1 }}>
      <Stage a="#6a3a4a" b="#2f3a5e">
        {null}
      </Stage>
      <View style={styles.full} pointerEvents="none">
        <ConfettiPinata trigger={n} floorInset={130} {...useOverride("confetti-pinata")} />
      </View>
      <PillButton label="Hit it" onPress={() => setN((x) => x + 1)} />
    </View>
  );
}

/** Alternative versions of this component, shown as chips on its demo screen. */
export const VARIANTS: { label: string; node: ReactNode }[] = [
  { label: "Party Popper", node: <PopperDemo /> },
  { label: "Champagne", node: <ChampagneDemo /> },
  { label: "Piñata", node: <PinataDemo /> },
];

const styles = StyleSheet.create({
  full: { position: "absolute", left: 0, right: 0, bottom: 0, top: 110 },
  area: { position: "absolute", left: 0, right: 0, top: 120, bottom: 120 },
  btnWrap: { position: "absolute", left: 0, right: 0, bottom: 44, alignItems: "center" },
  btn: {
    paddingHorizontal: 26,
    paddingVertical: 13,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.3)",
  },
  btnText: { color: "#fafafa", fontWeight: "600", fontSize: 16 },
});
