// Prevent an old tab saving its form into a different account after a sign-out.
let expected = "";
export function bindAccount(handle: string) {
  expected = handle;
}
export async function api(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  if (expected) headers.set("X-Lock-Account", expected);
  const response = await fetch(path, { ...options, headers });
  if (expected && response.status === 401) location.reload();
  return response;
}
