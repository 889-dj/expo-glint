import { ThermometerFill } from "../components/glint/thermometer-fill";
import { NewtonsCradle } from "../components/glint/newtons-cradle";
import { DominoChain } from "../components/glint/domino-chain";
import { Hourglass } from "../components/glint/hourglass";
import { JellyButton } from "../components/glint/jelly-button";
import { MorphBlob } from "../components/glint/morph-blob";
import { SnowGlobe } from "../components/glint/snow-globe";
import { BubbleWrap } from "../components/glint/bubble-wrap";
import { TestTubeRack } from "../components/glint/test-tube-rack";
import { VenetianBlinds } from "../components/glint/venetian-blinds";

/** Batch D: demo targets for the docs Customize panel. Controls live in registry/controls_D.json. */
export const TARGETS_D: Record<string, unknown> = {
  "thermometer-fill": ThermometerFill,
  "newtons-cradle": NewtonsCradle,
  "domino-chain": DominoChain,
  hourglass: Hourglass,
  "jelly-button": JellyButton,
  "morph-blob": MorphBlob,
  "snow-globe": SnowGlobe,
  "bubble-wrap": BubbleWrap,
  "test-tube-rack": TestTubeRack,
  "venetian-blinds": VenetianBlinds,
};
