/**
 * Apple system colors (Human Interface Guidelines, light and dark values).
 * Lists store the light hex; the card shows the dark variant in dark mode.
 */
export interface PaletteColor {
  name: string;
  light: string;
  dark: string;
}

export const PALETTE: PaletteColor[] = [
  { name: "red", light: "#FF383C", dark: "#FF4245" },
  { name: "orange", light: "#FF8D28", dark: "#FF9230" },
  { name: "yellow", light: "#FFCC00", dark: "#FFD600" },
  { name: "green", light: "#34C759", dark: "#30D158" },
  { name: "mint", light: "#00C8B3", dark: "#00DAC3" },
  { name: "teal", light: "#00C3D0", dark: "#00D2E0" },
  { name: "cyan", light: "#00C0E8", dark: "#3CD3FE" },
  { name: "blue", light: "#0088FF", dark: "#0091FF" },
  { name: "indigo", light: "#6155F5", dark: "#6D7CFF" },
  { name: "purple", light: "#CB30E0", dark: "#DB34F2" },
  { name: "pink", light: "#FF2D55", dark: "#FF375F" },
  { name: "brown", light: "#AC7F5E", dark: "#B78A66" },
  { name: "gray", light: "#8E8E93", dark: "#8E8E93" },
];

/** Older palette values (earlier iOS versions) that map to the same names. */
const LEGACY: Record<string, string> = {
  "#FF3B30": "red",
  "#FF9500": "orange",
  "#5AC8FA": "cyan",
  "#007AFF": "blue",
  "#5856D6": "indigo",
  "#AF52DE": "purple",
  "#A2845E": "brown",
};

export function paletteColor(hex: string): PaletteColor | undefined {
  const upper = hex.toUpperCase();
  const name = LEGACY[upper];
  return PALETTE.find((c) => c.light === upper || c.name === name);
}

/** Return the color to display for a stored list color. */
export function displayColor(hex: string, dark: boolean): string {
  const known = paletteColor(hex);
  if (!known) return hex;
  return dark ? known.dark : known.light;
}
