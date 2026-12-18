import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EBA Hub",
  description: "EBA Hub dashboard",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "EBA Hub", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/eba-hub-favicon-20261219.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
      { url: "/eba-hub-icon-16-20261219.png", sizes: "16x16", type: "image/png" },
      { url: "/eba-hub-icon-32-20261219.png", sizes: "32x32", type: "image/png" },
      { url: "/eba-hub-icon-48-20261219.png", sizes: "48x48", type: "image/png" },
      { url: "/eba-hub-icon-192-20261219.png", sizes: "192x192", type: "image/png" },
      { url: "/eba-hub-icon-512-20261219.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/eba-hub-apple-touch-20261219.png", sizes: "180x180", type: "image/png" }],
  },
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
