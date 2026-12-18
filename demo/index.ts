import { registerRootComponent } from "expo";
import { boot } from "./web-boot";

// On the web, boot() waits for Skia's WebAssembly before App is loaded.
boot(() => registerRootComponent(require("./App").default));
