import { HoldButtonFuse } from "../components/glint/hold-button-fuse";
import { HoldButtonGauge } from "../components/glint/hold-button-gauge";
import { HoldButtonPane } from "../components/glint/hold-button-pane";
import { SlideConfirmKey } from "../components/glint/slide-confirm-key";
import { SlideConfirmLever } from "../components/glint/slide-confirm-lever";
import { SlideConfirmRipcord } from "../components/glint/slide-confirm-ripcord";

export const TARGETS_V1: Record<string, unknown> = {
  "slide-confirm-key": SlideConfirmKey,
  "slide-confirm-ripcord": SlideConfirmRipcord,
  "slide-confirm-lever": SlideConfirmLever,
  "hold-button-fuse": HoldButtonFuse,
  "hold-button-gauge": HoldButtonGauge,
  "hold-button-pane": HoldButtonPane,
};
