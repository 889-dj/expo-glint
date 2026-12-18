// Web only (Metro picks this file over web-boot.ts for the browser bundle).
import { installTouchShim } from "./web-touch-shim";
import { LoadSkiaWeb } from "@shopify/react-native-skia/lib/module/web";

/** Loads Skia's WebAssembly build first, then starts the app. */
export function boot(start: () => void) {
  installTouchShim();
  // Relative to the page, so the build works from any folder or URL prefix.
  LoadSkiaWeb({ locateFile: () => new URL("canvaskit.wasm", document.baseURI).href }).then(start);
}
