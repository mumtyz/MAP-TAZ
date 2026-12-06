import type { Metadata, Viewport } from "next";
import "@fontsource-variable/schibsted-grotesk";
import "./globals.css";
import { BRAND } from "@/config/brand";

export const metadata: Metadata = {
  title: { default: `${BRAND.name} · Digital survey and GIS workspace`, template: `%s · ${BRAND.short}` },
  description: BRAND.description,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets the layout extend under phone system bars; safe-area insets are applied in the shell.
  viewportFit: "cover",
  themeColor: "#0f4c4a",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
