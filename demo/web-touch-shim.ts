// Web only. The components read touch positions from `e.nativeEvent.pageX / locationX`, which React
// Native provides but browsers do not, and desktop browsers send mouse events instead of touches.
// This adds those fields to real touch events and turns mouse drags into touch events.

type Pt = { clientX: number; clientY: number; pageX: number; pageY: number; identifier?: number };

function define(e: Event, key: string, value: unknown) {
  try {
    Object.defineProperty(e, key, { value, configurable: true });
  } catch {
    // Already defined and locked; leave it.
  }
}

function decorate(e: Event, pt: Pt, target: Element) {
  const rect = target.getBoundingClientRect();
  define(e, "pageX", pt.pageX);
  define(e, "pageY", pt.pageY);
  define(e, "locationX", pt.clientX - rect.left);
  define(e, "locationY", pt.clientY - rect.top);
}

export function installTouchShim() {
  if (typeof document === "undefined") return;

  let lastTouch = 0;
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
    window.addEventListener(
      type,
      (e) => {
        lastTouch = Date.now();
        const te = e as TouchEvent;
        const t = te.touches[0] ?? te.changedTouches[0];
        if (t && e.target instanceof Element) decorate(e, t, e.target);
      },
      true,
    );
  }

  let pressed: Element | null = null;
  const fire = (type: string, e: MouseEvent, target: Element) => {
    const pt: Pt & Record<string, unknown> = {
      identifier: 0,
      target,
      screenX: e.screenX,
      screenY: e.screenY,
      clientX: e.clientX,
      clientY: e.clientY,
      pageX: e.pageX,
      pageY: e.pageY,
      force: 0,
    };
    const ev = new Event(type, { bubbles: true, cancelable: true });
    decorate(ev, pt, target);
    const list = type === "touchend" ? [] : [pt];
    define(ev, "touches", list);
    define(ev, "changedTouches", [pt]);
    define(ev, "targetTouches", list);
    define(ev, "__glint", true);
    target.dispatchEvent(ev);
  };

  // React handles the synthetic touches on the root. Stop them there so React Native Web's own
  // document-level listeners don't also treat them as a second, real touch next to the mouse.
  const root = document.getElementById("root") ?? document.body;
  for (const type of ["touchstart", "touchmove", "touchend"]) {
    root.addEventListener(type, (e) => {
      if ((e as unknown as { __glint?: boolean }).__glint) e.stopPropagation();
    });
  }

  window.addEventListener(
    "mousedown",
    (e) => {
      if (e.button !== 0 || Date.now() - lastTouch < 800 || !(e.target instanceof Element)) return;
      pressed = e.target;
      fire("touchstart", e, pressed);
    },
    true,
  );
  window.addEventListener(
    "mousemove",
    (e) => {
      if (pressed) fire("touchmove", e, pressed);
    },
    true,
  );
  window.addEventListener(
    "mouseup",
    (e) => {
      if (!pressed) return;
      fire("touchend", e, pressed);
      pressed = null;
    },
    true,
  );
}
