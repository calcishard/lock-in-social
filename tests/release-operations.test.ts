import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile, mkdtemp, cp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PreLoginNotices } from "@/app/settings/pre-login-notices";
import Notices from "@/app/notices/page";

test("01 pre-login notices use public policy links and explain mailbox eligibility", () => {
  const markup = renderToStaticMarkup(createElement(PreLoginNotices));
  for (const key of ["privacy", "terms", "support"])
    assert.ok(markup.includes("/notices#" + key));
  assert.match(markup, /not affiliated|not endorsed/);
  assert.match(markup, /does not establish enrolment/);
  const policy = renderToStaticMarkup(createElement(Notices));
  for (const key of ["privacy", "terms", "support"])
    assert.ok(policy.includes('id="' + key + '"'));
  assert.match(policy, /Clerk verifies/);
});
test("01 package validates exact permissions, origin and extracted ZIP", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lock-in-release-"));
  const origin = "https://lock-in-cs5.test";
  const script = resolve("scripts/package-extension.mjs");
  const run = (site: string, configured = site) =>
    spawnSync(process.execPath, [script, site], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, LOCK_IN_ORIGIN: configured },
    });
  try {
    await cp("extension", join(dir, "extension"), { recursive: true });
    await cp("package.json", join(dir, "package.json"));
    assert.equal(spawnSync("git", ["init", "-q"], { cwd: dir }).status, 0);
    await mkdir(join(dir, "outputs"));
    await writeFile(join(dir, ".gitignore"), "outputs/\n");
    assert.equal(spawnSync("git", ["add", "."], { cwd: dir }).status, 0);
    assert.equal(
      spawnSync(
        "git",
        [
          "-c",
          "user.name=Fixture",
          "-c",
          "user.email=fixture@localhost",
          "commit",
          "-qm",
          "fixture",
        ],
        { cwd: dir },
      ).status,
      0,
    );
    assert.notEqual(run("https://lock-in.example.invalid").status, 0);
    assert.notEqual(run(origin, "https://different.test").status, 0);
    assert.notEqual(run("https://mosaic.mcmaster.ca").status, 0);
    const good = run(origin);
    assert.equal(good.status, 0, good.stderr);
    const meta = JSON.parse(
      await readFile(join(dir, "outputs/Lock-In-Companion.build.json"), "utf8"),
    );
    const archive = await readFile(join(dir, "outputs/Lock-In-Companion.zip"));
    assert.equal(
      meta.sha256,
      createHash("sha256").update(archive).digest("hex"),
    );
    assert.equal(meta.origin, origin);
    assert.equal(meta.contract, "2.1");
    const contractFile = join(dir, "extension/release-contract.js");
    const contractCode = await readFile(contractFile, "utf8");
    await writeFile(contractFile, contractCode.replace("2.1", "99.0"));
    assert.notEqual(run(origin).status, 0);
    await writeFile(contractFile, contractCode);
    const config = await readFile(
      join(dir, "extension/site-config.js"),
      "utf8",
    );
    await writeFile(
      join(dir, "extension/site-config.js"),
      config.replace("https://lock-in.example.invalid", "https://wrong.test"),
    );
    assert.notEqual(run(origin).status, 0);
    await writeFile(join(dir, "extension/site-config.js"), config);
    const manifest = join(dir, "extension/manifest.json");
    const content = JSON.parse(await readFile(manifest, "utf8"));
    content.host_permissions.push("https://unrelated.test/*");
    await writeFile(manifest, JSON.stringify(content));
    assert.notEqual(run(origin).status, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("01/17 paired contract must match the deployed origin and the required scan token is documented", async () => {
  const { companionRelease, compatibleCompanion } = await import(
    "@/app/server/companion-release"
  );
  const origin = "https://lock-in-social.vercel.app";
  const claim = companionRelease(origin)!;
  assert.deepEqual(companionRelease(origin + "/"), claim);
  assert.equal(companionRelease(origin + "/wrong"), null);
  assert.equal(
    compatibleCompanion(origin + "/api/companion", claim, origin),
    true,
  );
  assert.equal(
    compatibleCompanion(
      origin + "/api/companion",
      { ...claim, contract: "2.0" },
      origin,
    ),
    false,
  );
  assert.equal(
    compatibleCompanion(
      origin + "/api/companion",
      { ...claim, origin: "https://wrong.test" },
      origin,
    ),
    false,
  );
  assert.equal(
    compatibleCompanion("https://wrong.test/api/companion", claim, origin),
    false,
  );
  assert.equal(
    compatibleCompanion(origin + "/api/companion", {}, origin),
    false,
  );
  const doc = await readFile("docs/companion-contract.md", "utf8");
  assert.match(doc, /Companion 0\.3\.0/);
  assert.match(doc, /"scanToken"/);
  assert.match(doc, /"contract": "2\.1"/);
});

test("01/17 bridge carries the same origin and contract on paired config and scan uploads", async () => {
  const { siteRequest } = await import("../extension/site-bridge.js");
  const { COMPANION_CONTRACT, COMPANION_PROTOCOL } = await import(
    "../extension/release-contract.js"
  );
  const old = globalThis.fetch;
  const requests: { path: string; options?: RequestInit }[] = [];
  globalThis.fetch = async (path, options) => {
    requests.push({ path: String(path), options });
    return Response.json({ ok: true });
  };
  try {
    const claim = {
      contract: COMPANION_CONTRACT,
      origin: "https://lock-in-social.vercel.app",
    };
    await siteRequest(
      "get",
      {
        ...claim,
        device: "fixture",
        authorize: true,
        source: "Avenue",
        scanId: "fixture-scan",
      },
      "fixture",
    );
    await siteRequest(
      "sync",
      {
        ...claim,
        protocol: COMPANION_PROTOCOL,
        device: "fixture",
        scanToken: "token",
        batch: {},
      },
      "fixture",
    );
    const params = new URL(requests[0].path, claim.origin).searchParams;
    assert.equal(params.get("contract"), claim.contract);
    assert.equal(params.get("origin"), claim.origin);
    assert.equal(params.get("authorize"), "1");
    assert.equal(params.get("source"), "Avenue");
    assert.equal(params.get("scanId"), "fixture-scan");
    const upload = JSON.parse(String(requests[1].options?.body));
    assert.equal(upload.contract, claim.contract);
    assert.equal(upload.origin, claim.origin);
    assert.equal(upload.scanToken, "token");
    assert.equal(upload.protocol, 2);
    assert.equal(requests[1].options?.credentials, "same-origin");
  } finally {
    globalThis.fetch = old;
  }
});

test("17 documents separate authorization shape and six archived scan receipts", async () => {
  const doc = await readFile("docs/companion-contract.md", "utf8");
  assert.match(
    doc,
    /authorization-only[^\n]*omit[^\n]*portalTerm[^\n]*portalStart/i,
  );
  assert.match(doc, /six recent archived final acknowledgements/i);
  assert.match(doc, /scan superseded/);
  assert.match(doc, /"scanGeneration"/);
});
