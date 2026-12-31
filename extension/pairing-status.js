import { COMPANION_CONTRACT, COMPANION_PROTOCOL } from "./release-contract.js";
export function releaseMatches(payload, origin) {
  return (
    payload?.protocol === COMPANION_PROTOCOL &&
    payload?.contract === COMPANION_CONTRACT &&
    payload?.origin === origin
  );
}

// Only expose account-scoped state after a current server handshake. Never
// send the raw worker storage (batch payloads, remembered URLs or device ID).
export function publicPopupState(
  state,
  verification,
  running,
  now = Date.now(),
) {
  const pairedLocally = !!(state.handle && state.device);
  const matching =
    verification.handle === state.handle &&
    verification.device === state.device;
  const verified =
    pairedLocally &&
    matching &&
    verification.status === "verified" &&
    now - verification.at < 15000;
  const pairingStatus = verified
    ? "verified"
    : pairedLocally
      ? matching && verification.status !== "verified"
        ? verification.status
        : "unverified"
      : ["revoked", "incompatible", "signed_out", "offline"].includes(
            verification.status,
          )
        ? verification.status
        : "disconnected";
  return {
    pairedLocally,
    pairingStatus,
    automatic: state.automatic === true && state.automaticConsent === true,
    follow: state.follow,
    enabledSources: state.enabledSources,
    running,
    ...(verified
      ? {
          handle: state.handle,
          theme: state.theme,
          message: state.message,
          results: state.results,
          last: state.last,
          lastAttempt: state.lastAttempt,
          nextRetry: state.nextRetry,
          activeSource: state.activeSource,
        }
      : {}),
  };
}
