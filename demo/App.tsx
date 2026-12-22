import { useEffect, useState } from "react";
import { BackHandler, Platform, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Home } from "./showcase/Home";
import { DemoScreen, NATIVE_ONLY, NativeOnlyNote } from "./showcase/DemoScreen";
import { DEMOS } from "./showcase/demos";
import { colors } from "./showcase/theme";
import { VariantPicker } from "./showcase/ui";
import { applyProps, OverrideContext } from "./showcase/overrides";
import { TARGETS } from "./showcase/targets";
import { VARIANTS as V_SLIDE } from "./showcase/variants/slide-confirm";
import { VARIANTS as V_HOLD } from "./showcase/variants/hold-button";
import { VARIANTS as V_MARQUEE } from "./showcase/variants/marquee";
import { VARIANTS as V_SHIMMER } from "./showcase/variants/shimmer-skeleton";
import { VARIANTS as V_DOTS } from "./showcase/variants/loading-dots";
import { VARIANTS as V_CONFETTI } from "./showcase/variants/confetti-burst";
import { VARIANTS as V_TOAST } from "./showcase/variants/toast-stack";

// Dev only: `?lab=slide-confirm` shows just that group's alternative versions, on the web.
const LABS: Record<string, { label: string; node: React.ReactNode }[]> = {
  "slide-confirm": V_SLIDE,
  "hold-button": V_HOLD,
  marquee: V_MARQUEE,
  "shimmer-skeleton": V_SHIMMER,
  "loading-dots": V_DOTS,
  "confetti-burst": V_CONFETTI,
  "toast-stack": V_TOAST,
};
function labId(): string | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("lab");
}

// On the web, `?demo=<id>` renders just that demo, full screen. The docs site embeds it.
function standaloneId(): string | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("demo");
}

export default function App() {
  const lab = labId();
  const standalone = standaloneId();
  const [openId, setOpenId] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<{ target?: string; props: Record<string, unknown> }>({ props: {} });
  const demo = DEMOS.find((d) => d.id === openId) ?? null;

  // Docs site: the Customize panel posts prop values here, and we tell it when we are ready.
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined" || !standalone) return;
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; target?: string; props?: Record<string, unknown> } | null;
      if (d && d.type === "glint-props" && d.props) setOverrides({ target: d.target, props: d.props });
    };
    window.addEventListener("message", onMsg);
    window.parent?.postMessage({ type: "glint-ready", id: standalone }, "*");
    return () => window.removeEventListener("message", onMsg);
  }, [standalone]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (openId) {
        setOpenId(null);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [openId]);

  if (lab && LABS[lab] && LABS[lab].length) {
    return (
      <SafeAreaProvider>
        <View style={styles.root}>
          <VariantPicker items={LABS[lab]} />
        </View>
      </SafeAreaProvider>
    );
  }

  if (standalone) {
    const only = DEMOS.find((d) => d.id === standalone);
    return (
      <SafeAreaProvider>
        <View style={styles.root}>{only ? (NATIVE_ONLY.includes(only.id) ? <NativeOnlyNote /> : <OverrideContext.Provider value={overrides}>{applyProps(only.render(), TARGETS[overrides.target ?? only.id], overrides.props)}</OverrideContext.Provider>) : null}</View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <View style={styles.root}>
        <Home onOpen={setOpenId} />
        {demo ? <DemoScreen key={demo.id} demo={demo} onBack={() => setOpenId(null)} /> : null}
        <StatusBar style="light" />
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.bg } });
