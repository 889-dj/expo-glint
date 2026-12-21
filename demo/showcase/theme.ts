export const colors = {
  bg: "#07070c",
  surface: "#10101a",
  border: "rgba(255,255,255,0.08)",
  text: "#f5f5fa",
  muted: "rgba(245,245,250,0.62)",
  faint: "rgba(245,245,250,0.38)",
};

// Deliberately neutral: the showcase chrome stays quiet so the components stand out.
export const categories = {
  Backgrounds: { color: "#d4d4d8" },
  Text: { color: "#d4d4d8" },
  Cards: { color: "#d4d4d8" },
  Media: { color: "#d4d4d8" },
  Buttons: { color: "#d4d4d8" },
  Loaders: { color: "#d4d4d8" },
  Touch: { color: "#d4d4d8" },
  Test: { color: "#fbbf24" },
} as const;

export type Category = keyof typeof categories;
export const CATEGORY_LIST = Object.keys(categories) as Category[];

/** "#rrggbb" + alpha (0–1) -> rgba() string. */
export function alpha(hex: string, a: number) {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
