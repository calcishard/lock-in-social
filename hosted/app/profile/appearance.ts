export const palettes = {
  Sakura: "#ff66aa",
  Lime: "#cede55",
  Violet: "#bb94ff",
  Ocean: "#70bbff",
  Mint: "#5fe0bc",
  Ember: "#ff875e",
  Honey: "#ffcd58",
  Graphite: "#d9dce2",
};
export type Theme = keyof typeof palettes;
export const isTheme = (name: unknown): name is Theme =>
  typeof name === "string" && Object.hasOwn(palettes, name);
export type Photo = "banner" | "avatar";
export type Appearance = {
  theme: Theme;
  banner: string | null;
  avatar: string | null;
  position: number;
  revision: number;
};
export const original: Appearance = {
  theme: "Sakura",
  banner: null,
  avatar: null,
  position: 48,
  revision: 0,
};
export const photoURL = (profile: Appearance, photo: Photo, handle?: string) =>
  profile[photo] && /^art[0-5]$/.test(profile[photo]!)
    ? "/art/" + photo + "-" + profile[photo]!.slice(3) + ".webp"
    : profile[photo]
      ? "/api/appearance?image=" +
        photo +
        "&v=" +
        profile[photo] +
        (handle ? "&handle=" + encodeURIComponent(handle) : "")
      : photo === "banner"
        ? "/banner.svg"
        : "/avatar.svg";
