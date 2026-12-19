import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

/**
 * AnimatedTabs — a segmented control with a pill that glides to the active tab.
 *
 * Works controlled (`index`) or uncontrolled (`defaultIndex`).
 *
 * Dependencies: react-native-reanimated
 */

export type AnimatedTabsProps = {
  tabs: readonly string[];
  index?: number;
  defaultIndex?: number;
  onChange?: (index: number) => void;
  width?: number;
  height?: number;
  trackColor?: string;
  pillColor?: string;
  activeColor?: string;
  inactiveColor?: string;
  style?: StyleProp<ViewStyle>;
};

export function AnimatedTabs({
  tabs,
  index,
  defaultIndex = 0,
  onChange,
  width = 300,
  height = 44,
  trackColor = "#18181b",
  pillColor = "#fafafa",
  activeColor = "#09090b",
  inactiveColor = "#a1a1aa",
  style,
}: AnimatedTabsProps) {
  const [inner, setInner] = useState(defaultIndex);
  const active = index ?? inner;
  const pad = 4;
  const segment = (width - pad * 2) / tabs.length;
  const x = useSharedValue(active * segment);

  useEffect(() => {
    x.value = withSpring(active * segment, { damping: 17, stiffness: 220, mass: 0.7 });
  }, [active, segment, x]);

  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View style={[{ width, height, borderRadius: height / 2, padding: pad, backgroundColor: trackColor }, style]}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.pill,
          { width: segment, height: height - pad * 2, borderRadius: (height - pad * 2) / 2, backgroundColor: pillColor },
          pill,
        ]}
      />
      <View style={styles.row}>
        {tabs.map((label, i) => (
          <Pressable
            key={label}
            accessibilityRole="tab"
            accessibilityState={{ selected: i === active }}
            style={styles.tab}
            onPress={() => {
              if (index === undefined) setInner(i);
              onChange?.(i);
            }}
          >
            <Text style={[styles.label, { color: i === active ? activeColor : inactiveColor }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { position: "absolute", left: 4, top: 4 },
  row: { flex: 1, flexDirection: "row" },
  tab: { flex: 1, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 14, fontWeight: "700" },
});
