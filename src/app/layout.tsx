import type { Metadata, Viewport } from "next";
import "./globals.css";
import { MobileStartupSplash, mobileStartupScript, mobileStartupStyles } from "./mobile-startup";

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
    apple: [{ url: "/eba-hub-launch-apple-180-20261228.png", sizes: "180x180", type: "image/png" }],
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
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{__html: mobileStartupStyles}}/>
        <script dangerouslySetInnerHTML={{__html: mobileStartupScript}}/>
        <script dangerouslySetInnerHTML={{ __html: `(()=>{try{const t=localStorage.getItem('eba-theme')||'system';document.documentElement.dataset.theme=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t}catch{document.documentElement.dataset.theme='light'}})();(()=>{const installed=()=>{try{localStorage.setItem('eba-pwa-install-confirmed:v1','true');localStorage.setItem('eba-pwa-install-offer-dismissed:v1','true')}catch{}try{sessionStorage.setItem('eba-pwa-install-confirmed:v1','true');sessionStorage.setItem('eba-pwa-install-offer-dismissed:v1','true')}catch{}window.__ebaHubInstallPrompt=undefined};if(matchMedia('(display-mode: standalone)').matches||navigator.standalone===true)installed();window.addEventListener('appinstalled',installed);window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();window.__ebaHubInstallPrompt=event;window.dispatchEvent(new Event('eba-hub-install-prompt'))})})()` }} />
      </head>
      <body className="min-h-full flex flex-col"><MobileStartupSplash/>{children}</body>
    </html>
  );
}
