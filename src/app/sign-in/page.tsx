import type { Metadata } from "next";
import { PwaInstallExperience } from "../dashboard/pwa-install";
import Link from "next/link";
import { StaffSignInForm } from "./staff-sign-in-form";
import { EbaWordmark } from "../eba-wordmark";

export const metadata: Metadata = {
  title: "Sign in | EBA Hub",
};

export default function StaffSignIn() {
  return (
    <main className="eba-office eba-access">
      <section className="eba-access__panel eba-access__panel--staff" aria-labelledby="staff-sign-in-title">
        <EbaWordmark />
        <h1 id="staff-sign-in-title">Sign in to EBA Hub</h1>
        <StaffSignInForm />
        <div className="eba-web-install"><PwaInstallExperience userId="public" /></div>

        <nav className="eba-access__links" aria-label="Staff sign-in navigation">
          <Link href="/">Back to home</Link>
        </nav>
      </section>
    </main>
  );
}
