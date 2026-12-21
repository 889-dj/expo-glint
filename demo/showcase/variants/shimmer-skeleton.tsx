import type { ReactNode } from "react";
import { View } from "react-native";
import { ShimmerBlueprint } from "../../components/glint/shimmer-blueprint";
import { ShimmerFlashlight } from "../../components/glint/shimmer-flashlight";
import { Stage } from "../ui";

/** Alternative versions of this component, shown as chips on its demo screen. */
export const VARIANTS: { label: string; node: ReactNode }[] = [
  {
    label: "Flashlight",
    node: (
      <Stage>
        <View style={{ width: 320, gap: 12 }}>
          <ShimmerFlashlight height={150} />
          <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
            <ShimmerFlashlight width={52} height={52} borderRadius={26} beamSize={50} motes={5} />
            <View style={{ flex: 1, gap: 10 }}>
              <ShimmerFlashlight height={16} borderRadius={8} beamSize={55} motes={4} />
              <ShimmerFlashlight width="60%" height={16} borderRadius={8} beamSize={55} motes={4} />
            </View>
          </View>
        </View>
      </Stage>
    ),
  },
  {
    label: "Blueprint",
    node: (
      <Stage>
        <View style={{ width: 320, gap: 12 }}>
          <ShimmerBlueprint height={170} />
          <ShimmerBlueprint height={110} borderRadius={10} />
        </View>
      </Stage>
    ),
  },
];
