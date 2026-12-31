import { cp, mkdir, readFile, writeFile, readdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const input = process.argv[2] || process.env.LOCK_IN_ORIGIN;
if (!input)
  throw new Error(
    "Usage: npm run extension:package -- https://your-domain.vercel.app",
  );
const url = new URL(input);
if (
  url.protocol !== "https:" ||
  url.username ||
  url.password ||
  url.pathname !== "/" ||
  url.search ||
  url.hash ||
  url.hostname.endsWith(".invalid")
)
  throw new Error(
    "Supply the final HTTPS site origin, without a path or query.",
  );
const origin = url.origin;
const output = resolve("outputs/extension");
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp("extension", output, { recursive: true, force: true });
for (const name of ["site-config.js", "manifest.json", "popup.html"]) {
  const path = resolve(output, name);
  const source = await readFile(path, "utf8");
  await writeFile(
    path,
    source.replaceAll("https://lock-in.example.invalid", origin),
  );
}
console.log("Load unpacked from", output);
const archive = resolve("outputs/Lock-In-Companion.zip");
await rm(archive, { force: true });
const zip = spawnSync(
  "zip",
  ["-q", "-r", archive, ...(await readdir(output))],
  { cwd: output, stdio: "inherit" },
);
if (zip.status === 0) console.log("Packaged", archive);
else throw new Error("Extension ZIP creation failed.");
