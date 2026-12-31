import { copyFile } from "node:fs/promises";
await copyFile(
  "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  "public/pdf.worker.min.mjs",
);
