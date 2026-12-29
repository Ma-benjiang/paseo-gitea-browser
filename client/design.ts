import type { PluginHostProps } from "@getpaseo/plugin/client";
import type { Tone } from "../shared/helpers";

type Theme = PluginHostProps["theme"];

export const RADIUS = {
  xs: 6,
  sm: 8,
  md: 10,
  lg: 12,
  pill: 999,
} as const;

export type SemanticTone = "default" | "good" | "bad" | "warn" | "muted" | "accent";

export interface SoftColorSet {
  fg: string;
  bg: string;
  border: string;
}

export function parseColorRgb(color: string): [number, number, number] | null {
  const trimmed = color.trim();
  const hex6 = /^#([0-9a-f]{6})$/i.exec(trimmed);
  if (hex6) {
    const raw = hex6[1];
    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
    ];
  }
  const hex3 = /^#([0-9a-f]{3})$/i.exec(trimmed);
  if (hex3) {
    const raw = hex3[1];
    return [
      parseInt(raw[0] + raw[0], 16),
      parseInt(raw[1] + raw[1], 16),
      parseInt(raw[2] + raw[2], 16),
    ];
  }
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(trimmed);
  if (rgbMatch) {
    return [
      Math.min(255, Number(rgbMatch[1])),
      Math.min(255, Number(rgbMatch[2])),
      Math.min(255, Number(rgbMatch[3])),
    ];
  }
  return null;
}

export function withAlpha(color: string, alpha: number): string {
  const rgb = parseColorRgb(color);
  if (!rgb) return color;
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamped})`;
}

function blendRgb(
  base: [number, number, number],
  target: [number, number, number],
  ratio: number,
): string {
  const mix = (a: number, b: number) => Math.round(a + (b - a) * ratio);
  return `rgb(${mix(base[0], target[0])}, ${mix(base[1], target[1])}, ${mix(base[2], target[2])})`;
}

export function isDarkTheme(theme: Theme): boolean {
  if (theme.appearance === "dark") return true;
  if (theme.appearance === "light") return false;
  const rgb = parseColorRgb(theme.colors.surface0);
  if (!rgb) return true;
  const lum = rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114;
  return lum < 128;
}

export function hairline(theme: Theme): string {
  return withAlpha(theme.colors.border, isDarkTheme(theme) ? 0.55 : 0.72);
}

export function borderAccent(theme: Theme): string {
  return withAlpha(theme.colors.border, isDarkTheme(theme) ? 0.92 : 1);
}

export function hoverFill(theme: Theme): string {
  return withAlpha(theme.colors.foreground, isDarkTheme(theme) ? 0.055 : 0.045);
}

export function pressedFill(theme: Theme): string {
  return withAlpha(theme.colors.foreground, isDarkTheme(theme) ? 0.095 : 0.08);
}

export function selectedFill(theme: Theme): string {
  return withAlpha(theme.colors.accent, isDarkTheme(theme) ? 0.14 : 0.1);
}

export function softToneColors(theme: Theme, tone: SemanticTone): SoftColorSet {
  const dark = isDarkTheme(theme);
  const bgAlpha = dark ? 0.14 : 0.11;

  switch (tone) {
    case "good":
      return {
        fg: theme.colors.statusSuccess,
        bg: withAlpha(theme.colors.statusSuccess, bgAlpha),
        border: "transparent",
      };
    case "bad":
      return {
        fg: theme.colors.statusDanger,
        bg: withAlpha(theme.colors.statusDanger, bgAlpha),
        border: "transparent",
      };
    case "warn":
      return {
        fg: theme.colors.statusWarning,
        bg: withAlpha(theme.colors.statusWarning, bgAlpha),
        border: "transparent",
      };
    case "accent":
      return {
        fg: theme.colors.accent,
        bg: withAlpha(theme.colors.accent, bgAlpha),
        border: "transparent",
      };
    case "default":
      return {
        fg: theme.colors.foreground,
        bg: theme.colors.surface2,
        border: hairline(theme),
      };
    case "muted":
      return {
        fg: theme.colors.foregroundMuted,
        bg: theme.colors.surface2,
        border: hairline(theme),
      };
  }
}

export function softStateColors(theme: Theme, tone: Tone): SoftColorSet {
  switch (tone) {
    case "open":
      return softToneColors(theme, "good");
    case "merged":
      return softToneColors(theme, "accent");
    case "closed":
      return softToneColors(theme, "bad");
    case "draft":
      return softToneColors(theme, "muted");
  }
}

export function softLabelColors(
  hexColor: string,
  theme: Theme,
): { dot: string; bg: string; border: string; fg: string } {
  const clean = hexColor.replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    const dot = `#${clean}`;
    const rgb: [number, number, number] = [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
    const dark = isDarkTheme(theme);
    return {
      dot,
      bg: withAlpha(dot, dark ? 0.16 : 0.11),
      border: withAlpha(dot, dark ? 0.34 : 0.26),
      fg: dark ? blendRgb(rgb, [255, 255, 255], 0.55) : blendRgb(rgb, [24, 28, 33], 0.45),
    };
  }
  return {
    dot: theme.colors.foregroundMuted,
    bg: theme.colors.surface2,
    border: hairline(theme),
    fg: theme.colors.foreground,
  };
}

export function isHovered(state: { pressed: boolean }): boolean {
  return Boolean((state as { pressed: boolean; hovered?: boolean }).hovered);
}
