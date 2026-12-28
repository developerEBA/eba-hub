import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: "EBA Hub",
    short_name: "EBA Hub",
    description: "Your EBA workspace, wherever you work.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    related_applications: [{ platform: "webapp", url: "/manifest.webmanifest", id: "https://eba-hub.vercel.app/dashboard" }],
    prefer_related_applications: false,
    orientation: "any",
    background_color: "#052d24",
    theme_color: "#052d24",
    icons: [
      { src: "/eba-hub-launch-192-20261228.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/eba-hub-launch-512-20261228.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/eba-hub-launch-maskable-192-20261228.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/eba-hub-launch-maskable-512-20261228.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
