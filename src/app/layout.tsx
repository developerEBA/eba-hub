import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EBA Hub",
  description: "EBA Hub dashboard",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "EBA Hub", statusBarStyle: "default" },
  icons: { icon: [{ url: "/eba-hub-icon-192.png", sizes: "192x192", type: "image/png" }, { url: "/eba-hub-icon-512.png", sizes: "512x512", type: "image/png" }], apple: [{ url: "/eba-hub-icon-192.png", sizes: "192x192", type: "image/png" }] },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#173f30",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
