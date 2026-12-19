import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

/**
 * Accordion — stacked sections that open with a springy height and a turning chevron.
 * Content height is measured once, so any content works.
 *
 * Dependencies: react-native-reanimated
 */

export type AccordionItem = {
  title: string;
  /** A string, or any React Native content. */
  content: ReactNode;
};

export type AccordionProps = {
  items: readonly AccordionItem[];
  /** Index that starts open. -1 for none. */
  defaultOpen?: number;
  /** Let more than one section stay open. */
  multiple?: boolean;
  textColor?: string;
  mutedColor?: string;
  lineColor?: string;
  style?: StyleProp<ViewStyle>;
};

type RowProps = {
  item: AccordionItem;
  open: boolean;
  onToggle: () => void;
  textColor: string;
  mutedColor: string;
  lineColor: string;
};

function Row({ item, open, onToggle, textColor, mutedColor, lineColor }: RowProps) {
  const measured = useSharedValue(0);
  const progress = useSharedValue(open ? 1 : 0);

  useEffect(() => {
    progress.value = withSpring(open ? 1 : 0, { damping: 18, stiffness: 170, mass: 0.8 });
  }, [open, progress]);

  const body = useAnimatedStyle(() => ({
    height: measured.value * Math.max(progress.value, 0),
    opacity: Math.min(1, Math.max(progress.value, 0) * 1.4),
  }));
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${progress.value * 90}deg` }] }));

  return (
    <View style={[styles.row, { borderBottomColor: lineColor }]}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.head}>
        <Text style={[styles.title, { color: textColor }]}>{item.title}</Text>
        <Animated.Text style={[styles.chevron, { color: mutedColor }, chevron]}>›</Animated.Text>
      </Pressable>
      <Animated.View style={[{ overflow: "hidden" }, body]}>
        <View
          style={styles.measure}
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (Math.abs(h - measured.value) > 0.5) measured.value = h;
          }}
        >
          {typeof item.content === "string" ? (
            <Text style={[styles.text, { color: mutedColor }]}>{item.content}</Text>
          ) : (
            item.content
          )}
        </View>
      </Animated.View>
    </View>
  );
}

export function Accordion({
  items,
  defaultOpen = 0,
  multiple = false,
  textColor = "#fafafa",
  mutedColor = "#a1a1aa",
  lineColor = "#27272a",
  style,
}: AccordionProps) {
  const [openSet, setOpenSet] = useState<number[]>(defaultOpen >= 0 ? [defaultOpen] : []);

  const toggle = (i: number) =>
    setOpenSet((cur) => {
      if (cur.includes(i)) return cur.filter((x) => x !== i);
      return multiple ? [...cur, i] : [i];
    });

  return (
    <View style={[{ width: "100%" }, style]}>
      {items.map((item, i) => (
        <Row
          key={item.title}
          item={item}
          open={openSet.includes(i)}
          onToggle={() => toggle(i)}
          textColor={textColor}
          mutedColor={mutedColor}
          lineColor={lineColor}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { borderBottomWidth: StyleSheet.hairlineWidth },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 18 },
  title: { fontSize: 16, fontWeight: "700", flex: 1, paddingRight: 12 },
  chevron: { fontSize: 24, lineHeight: 24, fontWeight: "300" },
  // Positioned absolutely so its height is its natural height, whatever the wrapper is animating to.
  measure: { position: "absolute", left: 0, right: 0, top: 0, paddingBottom: 18 },
  text: { fontSize: 14.5, lineHeight: 22 },
});
