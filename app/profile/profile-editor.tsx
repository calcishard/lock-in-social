import { PrivateImage } from "@/app/profile/private-image";
import { api } from "@/app/client";
import {
  isTheme,
  original,
  palettes,
  photoURL,
  type Appearance,
  type Photo,
  type Theme,
} from "@/app/profile/appearance";
import { brandColors, brandFiles } from "@/app/profile/brand";
import { Camera, Check, ImagePlus, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function useAppearance() {
  const [profile, setProfile] = useState(() => {
    const theme =
      typeof document !== "undefined" && document.documentElement.dataset.theme;
    return isTheme(theme) ? { ...original, theme } : original;
  });
  const [preview, setPreview] = useState<Theme | null>(null);
  const [saving, setSaving] = useState(false);
  const theme = preview ?? profile.theme;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.setProperty("--highlight", palettes[theme]);
    document.documentElement.style.setProperty("--brand", brandColors[theme]);
    const files = brandFiles(theme);
    for (const [rel, href] of Object.entries({
      icon: files.icon,
      "apple-touch-icon": files.apple,
      manifest: files.manifest,
    })) {
      const link = document.head.querySelector<HTMLLinkElement>(
        'link[rel="' + rel + '"]',
      );
      if (link && link.getAttribute("href") !== href) link.href = href;
    }
    document.head
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", brandColors[theme]);
  }, [theme]);
  useEffect(() => {
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const res = await api("/api/appearance", { cache: "no-store" });
        if (!res.ok) return;
        const data: Appearance = await res.json();
        setProfile((old) => (data.revision > old.revision ? data : old));
      } catch {
        /* Keep the previous appearance while offline. */
      }
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return { profile, setProfile, setPreview, saving, setSaving };
}

// Re-encode locally to remove camera metadata and keep full-size phone photos off the server.
async function resize(file: File, photo: Photo) {
  if (file.size > 25 * 1024 * 1024) throw Error("Choose a photo under 25 MB.");
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml")
    throw Error("Choose a photo such as a JPEG, PNG or WebP.");
  const image = new Image();
  const src = URL.createObjectURL(file);
  try {
    image.src = src;
    await image.decode().catch(() => {
      throw Error("Couldn’t open that image. Try a JPEG, PNG or WebP.");
    });
    const canvas = document.createElement("canvas");
    const w = image.naturalWidth,
      h = image.naturalHeight;
    const width = photo === "avatar" ? Math.min(w, h) : w;
    const height = photo === "avatar" ? width : h;
    const scale = Math.min(
      1,
      (photo === "avatar" ? 640 : 2240) / width,
      1440 / height,
    );
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Couldn’t resize this photo.");
    ctx.fillStyle = "#242326";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      image,
      (w - width) / 2,
      (h - height) / 2,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const limit = photo === "avatar" ? 600_000 : 2_200_000;
    for (const quality of [0.85, 0.72, 0.58, 0.45]) {
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(Error("Try another photo."))),
          "image/jpeg",
          quality,
        ),
      );
      if (blob.size <= limit) return blob;
    }
    throw Error("Try a smaller photo.");
  } finally {
    URL.revokeObjectURL(src);
  }
}

function usePhoto(initial: Appearance, photo: Photo) {
  const input = useRef<HTMLInputElement>(null);
  const [value, set] = useState<Blob | "keep" | "default">("keep");
  const [preview, setPreview] = useState<{ value: Blob; url: string } | null>(
    null,
  );
  useEffect(() => {
    if (typeof value === "string") return;
    const src = URL.createObjectURL(value);
    const id = setTimeout(() => setPreview({ value, url: src }), 0);
    return () => {
      clearTimeout(id);
      URL.revokeObjectURL(src);
    };
  }, [value]);
  return {
    input,
    value,
    set,
    url:
      (preview?.value === value ? preview.url : "") ||
      photoURL(value === "default" ? original : initial, photo),
    custom: value === "keep" ? !!initial[photo] : value !== "default",
  };
}

export function ProfileEditor({
  appearance,
  close,
  done,
}: {
  appearance: ReturnType<typeof useAppearance>;
  close: () => void;
  done: () => void;
}) {
  const { profile, setProfile, setPreview, saving, setSaving } = appearance;
  const [initial] = useState(profile);
  const [theme, choose] = useState(initial.theme);
  const [position, move] = useState(initial.position);
  const [error, warn] = useState("");
  const [busy, working] = useState(false);
  const banner = usePhoto(initial, "banner"),
    avatar = usePhoto(initial, "avatar");
  useEffect(() => () => setPreview(null), [setPreview]);
  const locked = busy || saving;
  const stale = initial.revision !== profile.revision;
  function picker(photo: Photo, label: string) {
    const current = photo === "banner" ? banner : avatar;
    return (
      <>
        <input
          type="file"
          hidden
          ref={current.input}
          accept="image/*"
          aria-label={label}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            working(true);
            warn("");
            try {
              current.set(await resize(file, photo));
              if (photo === "banner") move(50);
            } catch (err) {
              warn(err instanceof Error ? err.message : "Try another photo.");
            } finally {
              working(false);
            }
          }}
        />
        <button
          type="button"
          disabled={locked}
          onClick={() => current.input.current?.click()}
        >
          {photo === "banner" ? <ImagePlus size={16} /> : <Camera size={16} />}
          {label}
        </button>
        {current.custom && (
          <button
            className="undoPhoto"
            disabled={locked}
            type="button"
            title={"Reset " + photo}
            aria-label={"Reset " + photo}
            onClick={() => {
              current.set("default");
              if (photo === "banner") move(original.position);
              warn("");
            }}
          >
            <RotateCcw size={15} />
          </button>
        )}
      </>
    );
  }
  async function save() {
    if (locked || stale) return;
    setSaving(true);
    warn("");
    try {
      const body = new FormData();
      body.set("revision", String(initial.revision));
      body.set("theme", theme);
      body.set("position", String(position));
      body.set("banner", banner.value);
      body.set("avatar", avatar.value);
      const result = await api("/api/appearance", {
        method: "POST",
        headers: { "x-lock-in": "profile" },
        body,
      });
      if (result.status === 409) {
        setProfile(await result.json());
        return;
      }
      if (!result.ok) {
        warn(
          result.status === 413
            ? "Try a smaller photo."
            : "Couldn’t save the profile. Please try again.",
        );
        return;
      }
      setProfile(await result.json());
      done();
    } catch {
      warn("Couldn’t save the profile. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="appearanceEditor">
      <div className="profileSample">
        <div
          className="sampleCover"
          style={{
            backgroundImage: 'url("' + banner.url + '")',
            backgroundPosition: "50% " + position + "%",
          }}
        >
          <div className="photoTools">{picker("banner", "Change banner")}</div>
        </div>
        <div className="photoTools sampleBar">
          <PrivateImage
            width={96}
            height={96}
            src={avatar.url}
            alt="Profile picture preview"
          />
          {picker("avatar", "Change picture")}
        </div>
      </div>
      <label className="cropSlider">
        Banner position
        <input
          type="range"
          min="0"
          max="100"
          value={position}
          disabled={locked}
          onChange={(e) => move(+e.target.value)}
        />
      </label>
      <div className="themeHeading">
        <strong>Colour theme</strong>
        <button
          type="button"
          disabled={locked}
          onClick={() => {
            move(original.position);
            choose(original.theme);
            setPreview(original.theme);
            banner.set("default");
            avatar.set("default");
            warn("");
          }}
        >
          Reset all
        </button>
      </div>
      <div className="paletteOptions">
        {(Object.keys(palettes) as Theme[]).map((t) => (
          <button
            type="button"
            disabled={locked}
            key={t}
            aria-pressed={theme === t}
            onClick={() => {
              choose(t);
              setPreview(t);
            }}
          >
            <span style={{ backgroundColor: palettes[t] }}>
              {theme === t && <Check size={16} aria-hidden="true" />}
            </span>
            {t}
          </button>
        ))}
      </div>
      {(stale || error) && (
        <p role="alert">
          {stale
            ? "Your profile changed on another device. Reopen this editor to load it."
            : error}
        </p>
      )}
      <div className="appearanceActions">
        <button type="button" disabled={saving} onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          disabled={locked || stale}
          onClick={save}
          className="primary"
        >
          {saving ? "Saving…" : busy ? "Preparing…" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
