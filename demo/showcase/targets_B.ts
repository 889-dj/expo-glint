import { TypeText } from "../components/glint/type-text";
import { WaveText } from "../components/glint/wave-text";
import { GlitchText } from "../components/glint/glitch-text";
import { RotatingText } from "../components/glint/rotating-text";
import { ShuffleText } from "../components/glint/shuffle-text";
import { ElasticLettering } from "../components/glint/elastic-lettering";
import { Marquee } from "../components/glint/marquee";
import { SlotCounter } from "../components/glint/slot-counter";

/** Batch B: components the docs Customize panel can change. Controls: registry/controls_B.json. */
export const TARGETS_B: Record<string, unknown> = {
  "type-text": TypeText,
  "wave-text": WaveText,
  "glitch-text": GlitchText,
  "rotating-text": RotatingText,
  "shuffle-text": ShuffleText,
  "elastic-lettering": ElasticLettering,
  marquee: Marquee,
  "slot-counter": SlotCounter,
};
