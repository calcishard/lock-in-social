import { ClerkProvider } from "@clerk/nextjs";
import { authConfigured } from "@/app/server/auth";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { isTheme, original, palettes } from "@/app/profile/appearance";
import { brandColors, brandFiles } from "@/app/profile/brand";
import { owner, secret } from "@/app/server/store";
import { PushCleanup } from "@/app/settings/push-cleanup";

// Layer order is deliberate. Base styles must precede theme and feature overrides.
import "@/app/styles/globals.css";
import "@/app/styles/profile.css";
import "@/app/styles/appearance.css";
import "@/app/styles/community.css";
import "@/app/styles/groups.css";
import "@/app/styles/rooms.css";
import "@/app/styles/pilot.css";
import "@/app/styles/review.css";

export const metadata: Metadata = {
  title: "Lock In! Social",
  description:
    "Plan your semester, collect medals and study alongside friends.",
};

// Render the saved badge on the loading screen, before the client fetches the planner.
export const dynamic = "force-dynamic";
async function savedTheme() {
  try {
    const id = await owner();
    const theme = id && (await secret("appearance:" + id))?.theme;
    if (isTheme(theme)) return theme;
  } catch {
    /* The loading screen also appears during connection failures. */
  }
  return original.theme;
}
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const theme = await savedTheme();
  const files = brandFiles(theme);
  return (
    <html
      lang="en"
      data-theme={theme}
      style={
        {
          "--brand": brandColors[theme],
          "--highlight": palettes[theme],
        } as CSSProperties
      }
    >
      <head>
        <link rel="icon" type="image/svg+xml" sizes="any" href={files.icon} />
        <link rel="apple-touch-icon" sizes="192x192" href={files.apple} />
        <link rel="manifest" href={files.manifest} />
        <meta name="theme-color" content={brandColors[theme]} />
      </head>
      <body className="antialiased">
        <PushCleanup />
        {authConfigured() ? (
          <ClerkProvider>{children}</ClerkProvider>
        ) : (
          children
        )}
      </body>
    </html>
  );
}
