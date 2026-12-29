// Gitea Light and Dark palettes (MIT, https://github.com/go-gitea/gitea) mapped to Paseo theme tokens.
import type { PluginThemeContribution } from "@getpaseo/plugin";

export const giteaLightTheme: PluginThemeContribution = {
  id: "gitea-light",
  name: "Gitea Light",
  appearance: "light",
  colors: {
    background: "#ffffff",
    foreground: "#181c21",
    raised: "#ffffff",
    control: "#f1f3f5",
    border: "#d0d7de",
    accent: "#4183c4",
    mutedForeground: "#41464c",
    ring: "#4183c4",
    sidebar: "#f7f8f9",
    sidebarHover: "#eef0f2",
    sidebarSelected: "#e3e7ec",
    surface3: "#eef1f4",
    surface4: "#e2e6ea",
    foregroundExtraMuted: "#656d76",
  },
};

export const giteaDarkTheme: PluginThemeContribution = {
  id: "gitea-dark",
  name: "Gitea Dark",
  appearance: "dark",
  colors: {
    background: "#1e1f20",
    foreground: "#d3d4d5",
    raised: "#161718",
    control: "#27292d",
    border: "#3f4248",
    accent: "#4183c4",
    mutedForeground: "#acadb0",
    ring: "#4183c4",
    sidebar: "#18191b",
    sidebarHover: "#25272a",
    sidebarSelected: "#333435",
    surface3: "#2c2e33",
    surface4: "#383b41",
    foregroundExtraMuted: "#84878d",
  },
};
