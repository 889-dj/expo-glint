import { AuroraBackground } from "../components/glint/aurora-background";
import { PlasmaBackground } from "../components/glint/plasma-background";
import { StarfieldBackground } from "../components/glint/starfield-background";
import { OrbsBackground } from "../components/glint/orbs-background";
import { ParticlesBackground } from "../components/glint/particles-background";
import { DotGrid } from "../components/glint/dot-grid";
import { MeshGradient } from "../components/glint/mesh-gradient";
import { GrainOverlay } from "../components/glint/grain-overlay";
import { RippleWater } from "../components/glint/ripple-water";
import { Fireflies } from "../components/glint/fireflies";

export const TARGETS_A: Record<string, unknown> = {
  "aurora-background": AuroraBackground,
  "plasma-background": PlasmaBackground,
  "starfield-background": StarfieldBackground,
  "orbs-background": OrbsBackground,
  "particles-background": ParticlesBackground,
  "dot-grid": DotGrid,
  "mesh-gradient": MeshGradient,
  "grain-overlay": GrainOverlay,
  "ripple-water": RippleWater,
  "fireflies": Fireflies,
};
