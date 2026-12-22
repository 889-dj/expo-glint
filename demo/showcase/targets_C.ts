import { TiltCard } from "../components/glint/tilt-card";
import { SpotlightCard } from "../components/glint/spotlight-card";
import { RippleButton } from "../components/glint/ripple-button";
import { HoldButton } from "../components/glint/hold-button";
import { SlideConfirm } from "../components/glint/slide-confirm";
import { StarRating } from "../components/glint/star-rating";
import { Sparkles } from "../components/glint/sparkles";
import { Meteors } from "../components/glint/meteors";
import { PulseRings } from "../components/glint/pulse-rings";
import { ClickSpark } from "../components/glint/click-spark";
import { Balloon } from "../components/glint/balloon";

export const TARGETS_C: Record<string, unknown> = {
  "tilt-card": TiltCard,
  "spotlight-card": SpotlightCard,
  "ripple-button": RippleButton,
  "hold-button": HoldButton,
  "slide-confirm": SlideConfirm,
  "star-rating": StarRating,
  sparkles: Sparkles,
  meteors: Meteors,
  "pulse-rings": PulseRings,
  "click-spark": ClickSpark,
  balloon: Balloon,
};
