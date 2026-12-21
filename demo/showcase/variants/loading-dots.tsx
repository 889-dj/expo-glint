import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { LoadingDotsBounce } from "../../components/glint/loading-dots-bounce";
import { LoadingDotsMarble } from "../../components/glint/loading-dots-marble";
import { LoadingDotsSand } from "../../components/glint/loading-dots-sand";
import { Stage } from "../ui";

const label = { color: "#a1a1aa", fontSize: 15, marginTop: 14, letterSpacing: 0.3 } as const;

/** Alternative versions of this component, shown as chips on its demo screen. */
export const VARIANTS: { label: string; node: ReactNode }[] = [
  {
    label: "Marble Run",
    node: (
      <Stage>
        <View style={{ alignItems: "center" }}>
          <LoadingDotsMarble />
          <Text style={label}>Thinking…</Text>
        </View>
      </Stage>
    ),
  },
  {
    label: "Squash & Bounce",
    node: (
      <Stage>
        <View style={{ alignItems: "center" }}>
          <LoadingDotsBounce />
          <Text style={label}>Thinking…</Text>
        </View>
      </Stage>
    ),
  },
  {
    label: "Sand",
    node: (
      <Stage>
        <View style={{ alignItems: "center" }}>
          <LoadingDotsSand size={72} />
          <Text style={label}>Thinking…</Text>
        </View>
      </Stage>
    ),
  },
];
