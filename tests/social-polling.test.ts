import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { setTimeout as sleep } from "node:timers/promises";

test("15 overview and acknowledged saves use only summary; concurrent refreshes coalesce", async () => {
  const bundle = await build({
    entryPoints: ["tests/fixtures/social-polling.tsx"],
    bundle: true,
    write: false,
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const dom = new JSDOM('<div id="root"></div><pre id="result">RUNNING</pre>', {
    url: "https://lock-in-cs5.test",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  try {
    Object.assign(dom.window, {
      Response,
      Headers,
      structuredClone,
      TextEncoder,
      TextDecoder,
    });
    dom.window.eval(bundle.outputFiles[0].text);
    const result = dom.window.document.getElementById("result")!;
    for (let i = 0; i < 100 && result.textContent === "RUNNING"; i++)
      await sleep(40);
    assert.equal(result.textContent, "PASS");
  } finally {
    dom.window.close();
  }
});
