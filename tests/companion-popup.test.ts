import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { portalStatus } from "../extension/popup-status.js";

test("popup shows an active check before any previous sync result", () => {
  const results = [{ source: "Avenue", outcome: "partial", received: 3 }];
  assert.equal(
    portalStatus({ running: true, activeSource: "Avenue", results }, "Avenue")
      .label,
    "Checking…",
  );
  assert.equal(
    portalStatus({ results }, "Avenue").summary,
    "3 detected · 0 new",
  );
});

test("popup distinguishes no records, pending import review and login issues", () => {
  const results = [
    { source: "Avenue", outcome: "partial", received: 0 },
    { source: "Mosaic", outcome: "partial", received: 12, pending: 12 },
    { source: "ChildsMath", outcome: "sign_in" },
  ];
  assert.equal(
    portalStatus({ results }, "Avenue").label,
    "No matching records",
  );
  assert.equal(portalStatus({ results }, "Mosaic").label, "Awaiting review");
  assert.equal(
    portalStatus({ results }, "ChildsMath").label,
    "Sign in required",
  );
});

test("old connection tests do not appear as completed imports", () => {
  const results = [
    { source: "Avenue", outcome: "partial", diagnostic: true, received: 10 },
  ];
  assert.equal(portalStatus({ results }, "Avenue").label, "Not checked");
});

test("extension packages matching brand icons and only one sync action", () => {
  const root = new URL("../extension/", import.meta.url);
  const manifest = JSON.parse(
    readFileSync(new URL("manifest.json", root), "utf8"),
  );
  for (const name of Object.values(manifest.icons) as string[]) {
    assert.ok(existsSync(new URL(name, root)));
  }
  assert.deepEqual(manifest.action.default_icon, manifest.icons);
  const html = readFileSync(new URL("popup.html", root), "utf8");
  assert.match(html, /id="sync"/);
  assert.doesNotMatch(html, /id="test"|Test connections/i);
  assert.doesNotMatch(
    readFileSync(new URL("worker.js", root), "utf8"),
    /case "test":/,
  );
});

test("all companion palettes and logo assets match the website", async () => {
  const { palettes } = await import("../app/profile/appearance");
  const { themes, themeName, themeIcons, themeLogo } = await import(
    "../extension/themes.js"
  );
  assert.deepEqual(themes, Object.keys(palettes));
  assert.equal(themeName("../invalid"), "Sakura");
  const root = new URL("../extension/", import.meta.url);
  const css = readFileSync(new URL("themes.css", root), "utf8");
  for (const [theme, color] of Object.entries(palettes)) {
    assert.ok(css.includes(`[data-theme="${theme}"]`));
    assert.ok(css.includes(`--highlight: ${color}`));
    assert.deepEqual(
      readFileSync(new URL(themeLogo(theme), root)),
      readFileSync(
        new URL(`../public/brand/${theme}/lock-in.svg`, import.meta.url),
      ),
    );
    for (const icon of Object.values(themeIcons(theme)))
      assert.ok(existsSync(new URL(icon, root)));
  }
});

test("pending course discovery is visible even without coursework", () => {
  assert.equal(
    portalStatus(
      {
        results: [
          {
            source: "Avenue",
            outcome: "partial",
            pending: 0,
            detectedCourses: 2,
          },
        ],
      },
      "Avenue",
    ).summary,
    "2 courses detected · 0 records · Confirm in Lock In",
  );
});

test("an empty first-sync receipt does not masquerade as a ready import", () => {
  const status = portalStatus(
    {
      results: [
        {
          source: "Avenue",
          outcome: "partial",
          pending: 0,
          detectedCourses: 0,
        },
      ],
    },
    "Avenue",
  );
  assert.equal(status.label, "No matching records");
  assert.equal(status.tone, "warn");
});

test("incomplete and empty scans are not green success states", () => {
  assert.equal(
    portalStatus(
      {
        results: [
          {
            source: "Avenue",
            outcome: "partial",
            received: 2,
            incomplete: true,
          },
        ],
      },
      "Avenue",
    ).label,
    "Partial scan",
  );
  assert.equal(
    portalStatus(
      { results: [{ source: "Mosaic", outcome: "partial", received: 0 }] },
      "Mosaic",
    ).tone,
    "warn",
  );
});

test("12 popup redacts prior-account state until a current matching handshake", async () => {
  const { publicPopupState, releaseMatches } = await import(
    "../extension/pairing-status.js"
  );
  const saved = {
    handle: "private-user",
    device: "secret-device",
    theme: "Violet",
    results: [{ source: "Avenue", detail: "PRIVATE COURSE" }],
    pendingBatches: { secret: "data" },
    message: "PRIVATE COURSE",
  };
  const proof = {
    handle: saved.handle,
    device: saved.device,
    status: "verified",
    at: 100,
  };
  for (const status of [
    "offline",
    "signed_out",
    "incompatible",
    "unverified",
  ]) {
    const view = publicPopupState(saved, { ...proof, status }, false, 101);
    assert.equal(view.pairingStatus, status);
    assert.equal(view.handle, undefined);
    assert.ok(!JSON.stringify(view).includes("PRIVATE"));
    assert.ok(!JSON.stringify(view).includes("secret-device"));
  }
  assert.equal(publicPopupState(saved, proof, false, 16000).handle, undefined);
  assert.equal(
    publicPopupState(saved, { ...proof, device: "other" }, false, 101).handle,
    undefined,
  );
  const ready = publicPopupState(saved, proof, false, 101);
  assert.equal(ready.handle, saved.handle);
  assert.equal(ready.results, saved.results);
  assert.ok(!JSON.stringify(ready).includes("secret-device"));
  assert.ok(!JSON.stringify(ready).includes("pendingBatches"));
  assert.equal(
    releaseMatches(
      { protocol: 2, contract: "2.1", origin: "https://lock-in.test" },
      "https://lock-in.test",
    ),
    true,
  );
  assert.equal(
    releaseMatches(
      { protocol: 2, contract: "2.0", origin: "https://lock-in.test" },
      "https://lock-in.test",
    ),
    false,
  );
});
