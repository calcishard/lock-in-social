import { build } from "esbuild";
import {
  mkdirSync,
  copyFileSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
const dir = "dist/public/";
rmSync("dist", { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
for (const f of [
  "index.html",
  "sw.js",
  "facets.svg",
  "nunito.woff2",
  "avatar.svg",
  "banner.svg",
])
  copyFileSync(f, dir + f);
copyFileSync("schema.sql", "dist/schema.sql");
copyFileSync(
  "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  dir + "pdf.worker.min.mjs",
);
await build({
  entryPoints: ["main.tsx"],
  outdir: dir,
  bundle: true,
  jsx: "automatic",
  minify: true,
  format: "esm",
  splitting: true,
  external: ["/*.svg", "/*.woff2"],
  define: { "process.env.NODE_ENV": '"production"' },
});
await build({
  entryPoints: ["server.ts"],
  outfile: "dist/server.mjs",
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node24",
  packages: "external",
});
await build({
  entryPoints: ["brand.ts", "lettering.ts"],
  outdir: "dist",
  format: "esm",
  platform: "node",
  outExtension: { ".js": ".mjs" },
});
const { brandColors } = await import("./dist/brand.mjs"),
  { lettering } = await import("./dist/lettering.mjs");
for (const [name, color] of Object.entries(brandColors)) {
  const base = dir + "brand/" + name + "/";
  mkdirSync(base, { recursive: true });
  writeFileSync(
    base + "lock-in.svg",
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><circle cx="500" cy="500" r="475" fill="' +
      color +
      '" stroke="white" stroke-width="50"/><path transform="rotate(-9 500 500)" fill="white" d="' +
      lettering +
      '"/></svg>',
  );
  writeFileSync(
    base + "app.webmanifest",
    JSON.stringify({
      name: "Lock In!",
      short_name: "Lock In",
      start_url: "/",
      display: "standalone",
      theme_color: color,
      background_color: "#1b171a",
      icons: [{ src: "lock-in.svg", sizes: "any", type: "image/svg+xml" }],
    }),
  );
}
