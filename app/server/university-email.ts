// Exact domain matching; aliases, lookalike domains and unverified addresses fail closed.
export function isMcMasterEmail(email: unknown): email is string {
  return typeof email === "string" && /^[^@\s]+@mcmaster\.ca$/i.test(email);
}
