import {
  COMPANION_CONTRACT,
  COMPANION_PROTOCOL,
} from "@/extension/release-contract";

export function companionRelease(origin = process.env.LOCK_IN_ORIGIN) {
  try {
    const url = new URL(origin || "");
    if (
      url.protocol !== "https:" ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      url.username ||
      url.password
    )
      return null;
    return {
      protocol: COMPANION_PROTOCOL,
      contract: COMPANION_CONTRACT,
      origin: url.origin,
    };
  } catch {
    return null;
  }
}

export function compatibleCompanion(
  requestUrl: string,
  claim: { contract?: unknown; origin?: unknown },
  configured = process.env.LOCK_IN_ORIGIN,
) {
  const release = companionRelease(configured);
  return (
    !!release &&
    claim.contract === release.contract &&
    claim.origin === release.origin &&
    new URL(requestUrl).origin === release.origin
  );
}
