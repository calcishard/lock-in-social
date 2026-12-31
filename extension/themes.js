export const themes = [
  "Sakura",
  "Lime",
  "Violet",
  "Ocean",
  "Mint",
  "Ember",
  "Honey",
  "Graphite",
];
export const validTheme = (theme) => themes.includes(theme);
export const themeName = (theme) => (validTheme(theme) ? theme : "Sakura");
export const themeLogo = (theme) =>
  "assets/themes/" + themeName(theme) + "/lock-in.svg";
export const themeIcons = (theme) =>
  Object.fromEntries(
    [16, 32, 48, 128].map((size) => [
      size,
      "assets/themes/" + themeName(theme) + "/icon-" + size + ".png",
    ]),
  );
