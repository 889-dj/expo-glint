import { LoadingDotsBounce } from "../components/glint/loading-dots-bounce";
import { LoadingDotsMarble } from "../components/glint/loading-dots-marble";
import { LoadingDotsSand } from "../components/glint/loading-dots-sand";
import { ShimmerBlueprint } from "../components/glint/shimmer-blueprint";
import { ShimmerFlashlight } from "../components/glint/shimmer-flashlight";

export const TARGETS_V2: Record<string, unknown> = {
  "loading-dots-marble": LoadingDotsMarble,
  "loading-dots-bounce": LoadingDotsBounce,
  "loading-dots-sand": LoadingDotsSand,
  "shimmer-flashlight": ShimmerFlashlight,
  "shimmer-blueprint": ShimmerBlueprint,
};
