import { useEffect, useState } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Home } from "./showcase/Home";
import { DemoScreen } from "./showcase/DemoScreen";
import { DEMOS } from "./showcase/demos";
import { colors } from "./showcase/theme";

export default function App() {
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
