import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import { setTimeout as sleep } from "node:timers/promises";

test(
  "official presets populate fresh setup, preserve customized existing settings and allow fallback",
  {
    timeout: 15000,
  },
  async () => {
    const bundle = await build({
      entryPoints: ["tests/fixtures/calendar-preset.tsx"],
      bundle: true,
      write: false,
      platform: "browser",
      define: { "process.env.NODE_ENV": '"production"' },
      // Stub only the external auth provider. The planner, form, hook and React DOM are real.
      plugins: [
        {
          name: "fixture-auth",
          setup(builder) {
            builder.onResolve({ filter: /^@clerk\/nextjs$/ }, () => ({
              path: "auth",
              namespace: "fixture",
            }));
            builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
              contents:
                "export const useClerk = () => ({signOut: async () => {}});",
            }));
          },
        },
      ],
    });
    const dom = new JSDOM(
      '<div id="root"></div><pre id="result">RUNNING</pre>',
      {
        url: "https://lock-in-fixture.invalid",
        runScripts: "outside-only",
        pretendToBeVisual: true,
      },
    );
    try {
      // The fixture supplies fetch itself. Response and Headers are standard Node web APIs.
      Object.assign(dom.window, {
        Response,
        Headers,
        structuredClone,
        TextEncoder,
        TextDecoder,
        matchMedia: () => ({
          matches: false,
          addEventListener() {},
          removeEventListener() {},
        }),
      });
      dom.window.eval(bundle.outputFiles[0].text);
      const result = dom.window.document.getElementById("result")!;
      for (let i = 0; i < 160 && result.textContent === "RUNNING"; i++)
        await sleep(40);
      assert.equal(result.textContent, "PASS");
    } finally {
      dom.window.close();
    }
  },
);
