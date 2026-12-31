// ChildsMath course information components are ordinary read-only links.
// A selected course/term is still required in the portal session when opened.
export function validPortalQuery(url, source) {
  const entries = [...url.searchParams];
  if (source === "ChildsMath") {
    return (
      /^\/childsa\/forms\/[a-z0-9]+stuff\/announce\.php$/i.test(url.pathname) &&
      entries.length <= 1 &&
      entries.every(([k, v]) => k === "comp" && /^(?:\d{1,3}|dates)$/.test(v))
    );
  }
  return entries.every(
    ([k, v]) =>
      /^(ou|id|file|module|page|assign)$/i.test(k) && /^\d{1,12}$/.test(v),
  );
}
