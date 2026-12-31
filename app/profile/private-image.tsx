import type { ComponentProps } from "react";

// These URLs are access-controlled (or browser-local object URLs). Passing
// them through the image optimizer can cache a private photo or fail to read a
// browser-only preview. Keep the request on the signed-in browser.
export function PrivateImage({
  alt,
  ...props
}: ComponentProps<"img"> & { alt: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- private, authenticated or blob URL
  return <img alt={alt} decoding="async" {...props} />;
}
