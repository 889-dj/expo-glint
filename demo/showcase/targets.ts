import { LoadingDots } from "../components/glint/loading-dots";
import { SplitText } from "../components/glint/split-text";
import { BorderBeam } from "../components/glint/border-beam";
import { TARGETS_A } from "./targets_A";
import { TARGETS_B } from "./targets_B";
import { TARGETS_C } from "./targets_C";
import { TARGETS_D } from "./targets_D";

/**
 * The component each demo is built around, so the docs Customize panel can change its props.
 * The matching controls live in registry/controls.json.
 */
export const TARGETS: Record<string, unknown> = {
  "loading-dots": LoadingDots,
  "split-text": SplitText,
  "border-beam": BorderBeam,
  ...TARGETS_A,
  ...TARGETS_B,
  ...TARGETS_C,
  ...TARGETS_D,
};
