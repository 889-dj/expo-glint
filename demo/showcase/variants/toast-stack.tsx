import { useRef, type ReactNode } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { ToastCorkboard, type ToastCorkboardHandle } from "../../components/glint/toast-corkboard";
import { ToastToaster, type ToastToasterHandle } from "../../components/glint/toast-toaster";
import { Stage } from "../ui";
import { useOverride } from "../overrides";

/** Alternative versions of this component, shown as chips on its demo screen. */

const SAMPLES = [
  { title: "Welcome back", message: "Pinned for you", icon: "👋", color: "#60a5fa" },
  { title: "Upload complete", message: "3 photos synced", icon: "✓", color: "#4ade80" },
  { title: "New message", message: "Tap me to dismiss", icon: "✉", color: "#f472b6" },
  { title: "Coffee ready", message: "Fresh pot in the kitchen", icon: "☕", color: "#fbbf24" },
  { title: "Meeting at 3", message: "Room 4, bring notes", icon: "📅", color: "#a78bfa" },
  { title: "Build passed", message: "All 128 tests green", icon: "🚀", color: "#34d399" },
];

const DEFAULTS = SAMPLES.slice(0, 3).map((t, i) => ({ ...t, id: `s${i}`, duration: 0 }));

function AddButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.btn, pressed && { opacity: 0.7, transform: [{ scale: 0.96 }] }]}>
      <Text style={styles.btnText}>Add a toast</Text>
    </Pressable>
  );
}

function CorkboardDemo() {
  const ref = useRef<ToastCorkboardHandle>(null);
  const n = useRef(3);
  return (
    <Stage a="#5a4630" b="#3a2a18">
      <ToastCorkboard ref={ref} defaultToasts={DEFAULTS} duration={9000} {...useOverride("toast-corkboard")} />
      <AddButton onPress={() => ref.current?.show(SAMPLES[n.current++ % SAMPLES.length])} />
    </Stage>
  );
}

function ToasterDemo() {
  const ref = useRef<ToastToasterHandle>(null);
  const n = useRef(3);
  return (
    <Stage a="#4b4f66" b="#2b3a4e">
      <ToastToaster ref={ref} defaultToasts={DEFAULTS} duration={9000} {...useOverride("toast-toaster")} />
      <AddButton onPress={() => ref.current?.show(SAMPLES[n.current++ % SAMPLES.length])} />
    </Stage>
  );
}

export const VARIANTS: { label: string; node: ReactNode }[] = [
  { label: "Corkboard", node: <CorkboardDemo /> },
  { label: "Toaster", node: <ToasterDemo /> },
];

const styles = StyleSheet.create({
  btn: { paddingHorizontal: 22, paddingVertical: 11, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.12)", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.3)" },
  btnText: { color: "#fafafa", fontSize: 15, fontWeight: "700" },
});
