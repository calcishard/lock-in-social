import {
  cp,
  mkdir,
  readFile,
  writeFile,
  readdir,
  rm,
  mkdtemp,
} from "node:fs/promises";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  COMPANION_PROTOCOL,
  COMPANION_CONTRACT,
} from "../extension/release-contract.js";

const placeholder = "https://lock-in.example.invalid";
const input = process.argv[2] || process.env.LOCK_IN_ORIGIN;
function siteOrigin(value) {
  if (!value)
    throw new Error("Set LOCK_IN_ORIGIN to the release HTTPS origin.");
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    /(?:^|\.)(?:invalid|localhost|example)$/.test(url.hostname) ||
    /(?:^|\.)example\.(?:com|org|net)$/.test(url.hostname) ||
    /^(?:your-domain|your-project)\.vercel\.app$/.test(url.hostname) ||
    /(^|\.)(?:mcmaster\.ca|cllmcmaster\.ca|childsmath\.ca)$/.test(url.hostname)
  )
    throw new Error(
      "Supply the Lock In HTTPS origin, not a placeholder, portal, or path.",
    );
  return url.origin;
}
const origin = siteOrigin(input);
if (
  process.env.LOCK_IN_ORIGIN &&
  siteOrigin(process.env.LOCK_IN_ORIGIN) !== origin
)
  throw new Error("CLI origin does not match LOCK_IN_ORIGIN.");
const root = resolve("outputs");
const output = join(root, "extension");
const archive = join(root, "Lock-In-Companion.zip");
const metadataPath = join(root, "Lock-In-Companion.build.json");
const packageInfo = JSON.parse(await readFile("package.json", "utf8"));
const sourceManifest = JSON.parse(
  await readFile("extension/manifest.json", "utf8"),
);
const portalPermissions = [
  "https://avenue.cllmcmaster.ca/*",
  "https://avenue.mcmaster.ca/*",
  "https://csprd.mcmaster.ca/*",
  "https://mosaic.mcmaster.ca/*",
  "https://timetabletooutlook.mcmaster.ca/*",
  "https://mytimetable.mcmaster.ca/*",
  "https://www.childsmath.ca/*",
  "https://childsmath.ca/*",
];
const sameSet = (a, b) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
function command(name, args, options = {}) {
  const result = spawnSync(name, args, { encoding: "utf8", ...options });
  if (result.status !== 0)
    throw Error(name + " failed: " + (result.stderr ?? result.error));
  return result.stdout?.trim();
}
function validateManifest(manifest, site) {
  if (
    manifest.version !== packageInfo.version ||
    !sameSet(manifest.host_permissions, [...portalPermissions, site + "/*"]) ||
    !sameSet(manifest.permissions, ["storage", "alarms", "scripting"]) ||
    manifest.optional_host_permissions?.length ||
    manifest.optional_permissions?.length ||
    manifest.content_scripts?.length ||
    manifest.background?.service_worker !== "worker.js" ||
    manifest.action?.default_popup !== "popup.html"
  )
    throw Error(
      "Website/extension versions, permissions or entry points do not match release config.",
    );
}
validateManifest(sourceManifest, placeholder);
async function files(dir, prefix = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  const lists = await Promise.all(
    entries.map((e) =>
      e.isDirectory()
        ? files(join(dir, e.name), prefix + e.name + "/")
        : [prefix + e.name],
    ),
  );
  return lists.flat().sort();
}
const scratch = await mkdtemp(join(tmpdir(), "lock-in-package-"));
try {
  const staged = join(scratch, "extension");
  await cp("extension", staged, { recursive: true });
  for (const name of ["site-config.js", "manifest.json", "popup.html"]) {
    const path = join(staged, name),
      content = await readFile(path, "utf8");
    if (content.split(placeholder).length !== 2)
      throw Error("Missing or duplicate origin placeholder: " + name);
    await writeFile(path, content.replace(placeholder, origin));
  }
  async function verify(dir) {
    const read = (name) => readFile(join(dir, name), "utf8");
    validateManifest(JSON.parse(await read("manifest.json")), origin);
    const contract = await import(
      pathToFileURL(join(dir, "release-contract.js")).href
    );
    if (
      contract.COMPANION_PROTOCOL !== COMPANION_PROTOCOL ||
      contract.COMPANION_CONTRACT !== COMPANION_CONTRACT
    )
      throw Error("Package contract does not match website build contract.");
    if (
      !(await read("site-config.js")).includes(
        "export const SITE = " + JSON.stringify(origin) + ";",
      ) ||
      !(await read("popup.html")).includes('href="' + origin + '/"') ||
      !(await read("worker.js")).includes(
        'import { SITE } from "./site-config.js"',
      ) ||
      !(await read("site-bridge.js")).includes('credentials: "same-origin"')
    )
      throw Error("Site config, popup, worker or bridge origin mismatch.");
    for (const name of await files(dir)) {
      if (!/\.(?:js|json|html|css|md)$/.test(name)) continue;
      const code = await read(name);
      if (/\.(?:js|json|html)$/.test(name)) {
        const allowed = new Set([
          origin,
          ...portalPermissions.map((p) => new URL(p).origin),
        ]);
        for (const match of code.matchAll(/https?:\/\/[a-z0-9.-]+(?::\d+)?/gi))
          if (!allowed.has(match[0]))
            throw Error("Unexpected origin in " + name + ": " + match[0]);
      }
      if (
        code.includes(placeholder) ||
        /https?:\/\/[^\s"'<>]+\.invalid(?:[\s"'<>/]|$)/i.test(code)
      )
        throw Error("Unresolved origin placeholder in " + name);
    }
  }
  await verify(staged);
  const stagedArchive = join(scratch, "release.zip");
  command("zip", ["-q", "-r", stagedArchive, ...(await readdir(staged))], {
    cwd: staged,
  });
  const extracted = join(scratch, "extracted");
  await mkdir(extracted);
  command("unzip", ["-q", stagedArchive, "-d", extracted]);
  await verify(extracted);
  const names = await files(staged);
  if (JSON.stringify(names) !== JSON.stringify(await files(extracted)))
    throw Error("ZIP file list differs.");
  for (const name of names)
    if (
      sha(await readFile(join(staged, name))) !==
      sha(await readFile(join(extracted, name)))
    )
      throw Error("ZIP contents differ: " + name);
  await mkdir(root, { recursive: true });
  await rm(output, { recursive: true, force: true });
  await cp(extracted, output, { recursive: true });
  await cp(stagedArchive, archive);
  const bytes = await readFile(archive);
  const metadata = {
    websiteVersion: packageInfo.version,
    extensionVersion: sourceManifest.version,
    protocol: COMPANION_PROTOCOL,
    contract: COMPANION_CONTRACT,
    origin,
    testOrigin: new URL(origin).hostname.endsWith(".test"),
    sha256: sha(bytes),
    bytes: bytes.length,
    files: names.length,
    node: process.version,
    commit: command("git", ["rev-parse", "HEAD"]),
    dirty: !!command("git", ["status", "--porcelain"]),
    builtAt: new Date().toISOString(),
  };
  await writeFile(metadataPath, JSON.stringify(metadata, null, 2) + "\n");
  console.log(
    "Load unpacked from",
    output,
    "\nPackaged",
    archive,
    "\n",
    JSON.stringify(metadata, null, 2),
  );
} finally {
  await rm(scratch, { recursive: true, force: true });
}
