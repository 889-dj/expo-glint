import { Platform } from "react-native";
import { registerRootComponent } from "expo";

// On the web, Skia needs its CanvasKit WebAssembly loaded before any Skia module is evaluated, so
// the app is required only after it has loaded. Native just registers the app.
if (Platform.OS === "web") {
  const { installTouchShim } = require("./web-touch-shim");
  installTouchShim();
  const { LoadSkiaWeb } = require("@shopify/react-native-skia/lib/module/web");
  // Relative to the page, so the build works from any folder or URL prefix.
  LoadSkiaWeb({ locateFile: () => new URL("canvaskit.wasm", document.baseURI).href }).then(() => {
    registerRootComponent(require("./App").default);
  });
} else {
  registerRootComponent(require("./App").default);
}
