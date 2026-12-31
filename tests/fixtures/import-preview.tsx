import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Importer } from "@/app/sync/importer";
import { empty } from "@/app/model";

const root = document.getElementById("root")!;
const result = document.getElementById("result")!;
const cancellation = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:fixture",
  "DTSTART:20270115T100000",
  "DTEND:20270115T110000",
  "SUMMARY:COMPSCI 1DM3 Lecture",
  "STATUS:CANCELLED",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

function Fixture() {
  const [excluded, setExcluded] = useState<number[]>([]);
  return (
    <>
      <button onClick={() => setExcluded([0])}>Exclude course</button>
      <Importer
        data={{
          ...empty,
          courses: ["COMPSCI 1DM3"],
          start: "2027-01-04",
          finish: "2027-04-22",
          zone: "America/Toronto",
          excluded,
        }}
        save={() => {
          throw Error("Unexpected save");
        }}
      />
    </>
  );
}
const wait = () => new Promise<void>((r) => setTimeout(r, 30));
const button = (label: string) =>
  [...root.querySelectorAll("button")].find((b) => b.textContent === label);
async function until(test: () => unknown, label: string) {
  for (let i = 0; i < 80; i++) {
    if (test()) return;
    await wait();
  }
  throw Error("Timed out: " + label);
}
async function run() {
  createRoot(root).render(<Fixture />);
  await until(() => root.querySelector("textarea"), "importer");
  const select = root.querySelector<HTMLSelectElement>("select")!;
  const choose = (value: string) => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  choose("Mosaic");
  await wait();
  const input = root.querySelector("textarea")!;
  Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!.call(input, cancellation);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await wait();
  button("Find items")!.click();
  await until(() => button("Import 0 items"), "cancellation-only preview");
  choose("Avenue");
  await wait();
  if (button("Import 0 items"))
    throw Error("Old cancellation remained after source switch");
  choose("Mosaic");
  await wait();
  button("Find items")!.click();
  await until(() => button("Import 0 items"), "second cancellation preview");
  button("Exclude course")!.click();
  await wait();
  if (button("Import 0 items"))
    throw Error("Old cancellation remained after course exclusion");
  result.textContent = "PASS";
}
void run().catch((e) => {
  result.textContent = String(e);
});
