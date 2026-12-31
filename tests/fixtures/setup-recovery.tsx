import { createRoot } from "react-dom/client";
import Planner from "@/app/planner";
import { bindAccount } from "@/app/client";
import { empty } from "@/app/model";
import { applyDelta } from "@/app/planner/delta";

const viewer = { handle: "fixture_student" };
let saved = structuredClone(empty);
let revision = 0;
let attempts = 0;
let rejectSave: (error: Error) => void = () => {};
let acknowledge: () => void = () => {};
let rejectStatus: (status: number) => void = () => {};
let deferRead = false;
let completeRead: (() => void) | undefined;
window.confirm = () => true;
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });
window.fetch = async (input, init) => {
  const path = String(input);
  if (path === "/api/semester" && init?.method === "PUT") {
    attempts++;
    const draft = JSON.parse(String(init.body));
    if (attempts === 1)
      return new Promise<Response>((_, reject) => {
        rejectSave = reject;
      });
    return new Promise<Response>((resolve) => {
      rejectStatus = (status) => resolve(response({}, status));
      acknowledge = () => {
        const next = applyDelta(saved, draft.patch);
        if (!next || draft.revision !== revision)
          throw Error("Invalid retry payload");
        saved = next;
        revision++;
        resolve(response({ revision }));
      };
    });
  }
  if (path.startsWith("/api/semester")) {
    if (deferRead)
      return new Promise<Response>((resolve) => {
        completeRead = () => resolve(response({ revision, data: saved }));
      });
    return response({ revision, data: saved });
  }
  if (path === "/api/feeds") return response([]);
  if (path === "/api/friends")
    return response({
      me: { handle: viewer.handle, awards: {}, share: false },
      incoming: [],
      outgoing: [],
      blocked: [],
      friends: [],
      invites: 0,
    });
  return response({}, 503);
};

const root = document.getElementById("root")!;
const result = document.getElementById("result")!;
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 35));
async function until(predicate: () => unknown, label: string) {
  for (let i = 0; i < 60; i++) {
    if (predicate()) return;
    await pause();
  }
  throw Error("Timed out: " + label + " / " + root.textContent!.slice(0, 350));
}
const term = () => root.querySelector<HTMLInputElement>('input[name="term"]');
const button = (label: string) =>
  Array.from(root.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === label,
  );
function check(condition: unknown, label: string) {
  if (!condition) throw Error(label);
}

async function run() {
  bindAccount(viewer.handle);
  createRoot(root).render(<Planner viewer={viewer} />);
  await until(term, "initial zero-course form");
  const original = term()!;
  original.value = "Winter 2027 recovery fixture";
  const form = original.form!;
  form.requestSubmit();
  await until(() => attempts === 1, "initial PUT");
  await pause();
  const remainedWhileSaving = term() === original;
  const prematureSuccess = /Planner updated\./.test(root.textContent!);
  const pairingBeforeAck = root.textContent!.includes("Import your courses");
  rejectSave(Error("Simulated connection loss"));
  await pause();
  await pause();
  check(remainedWhileSaving, "Setup form unmounted during unacknowledged save");
  check(!prematureSuccess, "Reported success before acknowledgement");
  check(!pairingBeforeAck, "Pairing exposed before acknowledgement");
  check(term() === original, "Failed save unmounted the setup form");
  check(
    term()?.value === "Winter 2027 recovery fixture",
    "Entered term was lost",
  );
  check(button("Retry"), "Retry control is missing after failed initial save");
  check(button("Download draft"), "Draft recovery is missing");
  check(
    !root.textContent!.includes("Import your courses"),
    "Failed save enabled pairing",
  );
  button("Retry")!.click();
  await until(() => attempts === 2, "retry PUT");
  check(revision === 0, "Retry was treated as acknowledged");
  check(
    !root.textContent!.includes("Import your courses"),
    "Retry enabled pairing before ack",
  );
  acknowledge();
  await until(
    () => root.textContent!.includes("Import your courses"),
    "acknowledged pairing",
  );
  check(
    saved.term === "Winter 2027 recovery fixture",
    "Retry saved incorrect term",
  );
  check(saved.courses.length === 0, "Unexpected manual course");
  check(revision === 1 && attempts === 2, "Incorrect number of saves");
  check(
    root.textContent!.includes("Planner updated."),
    "No acknowledged save feedback",
  );

  for (const [status, message] of [
    [400, "server rejected"],
    [413, "storage limit"],
    [401, "Sign-in expired"],
  ] as const) {
    const entered = "Fixture retry " + status;
    const field = term()!;
    const before = attempts;
    field.value = entered;
    field.form!.requestSubmit();
    await until(() => attempts === before + 1, "rejected save");
    await pause();
    check(
      !root.textContent!.includes("Planner updated."),
      "Success shown before acknowledgement",
    );
    rejectStatus(status);
    await until(() => button("Retry"), "recovery buttons");
    check(
      term() === field && field.value === entered,
      "Rejected save lost inputs",
    );
    check(
      root.textContent!.includes(message),
      "Missing specific save error: " + status,
    );
    check(button("Download draft"), "Missing draft download");
    button("Retry")!.click();
    await until(() => attempts === before + 2, "retry after rejection");
    acknowledge();
    await until(
      () => root.textContent!.includes("Planner updated."),
      "retry acknowledged",
    );
    check(saved.term === entered, "Retry did not persist entered term");
  }

  // Another device edits the same term before the server receives this draft.
  const field = term()!;
  field.value = "Conflicting local term";
  const before = attempts;
  field.form!.requestSubmit();
  await until(() => attempts === before + 1, "conflicting PUT");
  saved = { ...saved, term: "Different server term" };
  revision++;
  rejectStatus(409);
  await until(
    () => root.textContent!.includes("Another device edited"),
    "conflict shown",
  );
  check(
    term() === field && field.value === "Conflicting local term",
    "Conflict lost draft",
  );
  check(button("Download draft"), "Conflict lost export path");
  check(!button("Retry"), "Overlapping edit must not retry blindly");
  // Retain the draft until discard is acknowledged, and disable editing during the read.
  deferRead = true;
  button("Discard and reload")!.click();
  await until(() => completeRead, "discard read");
  await pause();
  check(
    term() === field && field.matches(":disabled"),
    "Discard allowed editing or lost draft early",
  );
  check(
    field.value === "Conflicting local term",
    "Discard cleared the form prematurely",
  );
  field.form!.requestSubmit();
  await pause();
  check(attempts === before + 1, "A late submit bypassed discard guard");
  deferRead = false;
  completeRead!();
  await until(
    () => term()?.value === "Different server term",
    "discard acknowledged",
  );
  check(
    !root.textContent!.includes("Planner updated."),
    "Discard falsely reported a save",
  );
  check(attempts === before + 1, "Unexpected duplicate PUT");
  result.textContent = "PASS";
}
void run().catch((error) => {
  result.textContent = "FAIL: " + error.message;
});
