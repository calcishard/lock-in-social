import { createHash } from "node:crypto";

export function accountNamespace(owner: string) {
  return createHash("sha256")
    .update("lock-in-account:" + owner)
    .digest("hex");
}
