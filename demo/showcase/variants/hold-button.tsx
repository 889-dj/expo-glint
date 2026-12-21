import type { ReactNode } from "react";
import { Text } from "react-native";
import { HoldButtonFuse } from "../../components/glint/hold-button-fuse";
import { HoldButtonGauge } from "../../components/glint/hold-button-gauge";
import { HoldButtonPane } from "../../components/glint/hold-button-pane";
import { Stage } from "../ui";

const hint = { color: "#71717a", fontSize: 13, marginTop: 12 } as const;

/** Alternative versions of this component, shown as chips on its demo screen. */
export const VARIANTS: { label: string; node: ReactNode }[] = [
  {
    label: "Fuse",
    node: (
      <Stage>
        <HoldButtonFuse />
        <Text style={hint}>Hold to light the fuse. Let go and it snuffs out.</Text>
      </Stage>
    ),
  },
  {
    label: "Pressure Gauge",
    node: (
      <Stage>
        <HoldButtonGauge />
        <Text style={hint}>Hold to build pressure until the glass blows.</Text>
      </Stage>
    ),
  },
  {
    label: "Glass Pane",
    node: (
      <Stage>
        <HoldButtonPane />
        <Text style={hint}>Press and hold your thumb on the glass to break it.</Text>
      </Stage>
    ),
  },
];
