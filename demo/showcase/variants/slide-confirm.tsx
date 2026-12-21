import type { ReactNode } from "react";
import { Text } from "react-native";
import { SlideConfirmKey } from "../../components/glint/slide-confirm-key";
import { SlideConfirmLever } from "../../components/glint/slide-confirm-lever";
import { SlideConfirmRipcord } from "../../components/glint/slide-confirm-ripcord";
import { Stage } from "../ui";

const hint = { color: "#71717a", fontSize: 13, marginTop: 12 } as const;

/** Alternative versions of this component, shown as chips on its demo screen. */
export const VARIANTS: { label: string; node: ReactNode }[] = [
  {
    label: "Key & Lock",
    node: (
      <Stage>
        <SlideConfirmKey style={{ alignSelf: "stretch" }} />
        <Text style={hint}>Drag the key into the padlock to turn it.</Text>
      </Stage>
    ),
  },
  {
    label: "Ripcord",
    node: (
      <Stage>
        <SlideConfirmRipcord style={{ alignSelf: "stretch" }} />
        <Text style={hint}>Pull the grip until the cord snaps free.</Text>
      </Stage>
    ),
  },
  {
    label: "Rail Lever",
    node: (
      <Stage>
        <SlideConfirmLever style={{ alignSelf: "stretch" }} />
        <Text style={hint}>Push the lever through every notch to latch it.</Text>
      </Stage>
    ),
  },
];
