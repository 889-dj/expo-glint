import { useEffect, useState } from "react";
import { BackHandler, Platform, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Home } from "./showcase/Home";
import { DemoScreen, NATIVE_ONLY, NativeOnlyNote } from "./showcase/DemoScreen";
import { DEMOS } from "./showcase/demos";
import { colors } from "./showcase/theme";

// On the web, `?demo=<id>` renders just that demo, full screen. The docs site embeds it.
function standaloneId(): string | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("demo");
}

export default function App() {
  const standalone = standaloneId();
  const [openId, setOpenId] = useState<string | null>(null);
  const demo = DEMOS.find((d) => d.id === openId) ?? null;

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

  if (standalone) {
    const only = DEMOS.find((d) => d.id === standalone);
    return (
      <SafeAreaProvider>
        <View style={styles.root}>{only ? (NATIVE_ONLY.includes(only.id) ? <NativeOnlyNote /> : only.render()) : null}</View>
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
