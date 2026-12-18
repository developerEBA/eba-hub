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
    orientation: "any",
    background_color: "#f7f6f0",
    theme_color: "#173f30",
    icons: [
      { src: "/eba-hub-icon-192-20261219.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/eba-hub-icon-512-20261219.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/eba-hub-icon-192-20261219.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/eba-hub-icon-512-20261219.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
