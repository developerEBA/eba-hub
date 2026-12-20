import Link from "next/link";
import { Suspense } from "react";
import { requireOverviewAccess } from "../access";
import { DashboardShell } from "../dashboard-shell";
import DashboardLoading from "../loading";
import { GoogleConnectionCard } from "./google-connection-card";
import { notices, type Notice } from "../../../lib/google-organizer/server";
import "./settings.css";
import { StaffAccessCard } from "./staff-access-card";
import "./staff-access.css";
import { AccountProfileForm, AccountPasswordForm } from "../../account/profile/profile-form";
import "../../account/profile/profile.css";
import { BrowserAlertsPreference } from "./desktop-notifications";
import { GoodVibesPreference, GoodVibesTimingSettings } from "../good-vibes";
import { ThemeSettings } from "./theme-settings";

type SettingsSection = "profile" | "appearance" | "security" | "notifications" | "integrations" | "staff";
const sectionNames: Record<SettingsSection, string> = {
  profile: "My Profile", appearance: "Appearance", security: "Security",
  notifications: "Notifications", integrations: "Integrations", staff: "Staff Management",
};
const personalSections: SettingsSection[] = ["profile", "appearance", "security", "notifications"];

async function SettingsContent({ searchParams }: { searchParams: Promise<{ google?: string; section?: string }> }) {
  const { role, user } = await requireOverviewAccess();
  const params = await searchParams;
  const canManageWorkspace = role === "Admin" || role === "CEO";
  const sections = canManageWorkspace ? [...personalSections, "integrations", "staff"] as SettingsSection[] : personalSections;
  const requested = params.section as SettingsSection | undefined;
  const section = requested && sections.includes(requested) ? requested : params.google && canManageWorkspace ? "integrations" : "profile";
  const pushPublicKey = process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY ?? "";
  const senderPublicKey = process.env.WEB_PUSH_VAPID_PUBLIC_KEY ?? "";
  const privateKey = process.env.WEB_PUSH_VAPID_PRIVATE_KEY ?? "";
  const subject = process.env.WEB_PUSH_VAPID_SUBJECT ?? "";
  const pushDiagnostics = { browserPublicKeyPresent: Boolean(pushPublicKey), senderPublicKeyMatches: Boolean(pushPublicKey && pushPublicKey === senderPublicKey), privateKeyPresent: Boolean(privateKey), subjectPresent: Boolean(subject) };
  const pushSetupAvailable = pushDiagnostics.browserPublicKeyPresent && pushDiagnostics.senderPublicKeyMatches
    && Buffer.from(senderPublicKey, "base64url").length === 65 && Buffer.from(privateKey, "base64url").length === 32
    && /^(mailto:|https:\/\/)/.test(subject);
  if (role === "Admin" && !pushSetupAvailable) console.warn("[web-push] Settings setup diagnostics", pushDiagnostics);
  const notificationControl = <BrowserAlertsPreference userId={user.id} publicKey={pushPublicKey} setupAvailable={pushSetupAvailable} />;
  const message = params.google && params.google !== "connected" && Object.hasOwn(notices, params.google) ? notices[params.google as Notice] : undefined;

  return <DashboardShell role={role} section="settings">
    <section className="eba-settings" aria-labelledby="settings-title">
      <header className="eba-settings__header"><div><p className="eba-settings__eyebrow">{canManageWorkspace ? "Workspace preferences" : "Personal account"}</p><h1 id="settings-title">Settings</h1><p>Manage your account and workspace preferences.</p></div></header>
      <nav className="eba-settings__nav" aria-label="Settings sections">
        {sections.map((id) => <Link key={id} href={`/dashboard/settings?section=${id}`} aria-current={section === id ? "page" : undefined}>{sectionNames[id]}</Link>)}
      </nav>
      <div className="eba-settings__content" key={section}>
        {section === "profile" && <AccountProfileForm />}
        {section === "appearance" && <ThemeSettings />}
        {section === "security" && <AccountPasswordForm />}
        {section === "notifications" && <>
          <section className="settings-group"><h2>Browser alerts</h2><p>Choose whether this browser can show EBA Hub alerts.</p>{notificationControl}</section>
          <section className="settings-group"><h2>Work notifications</h2><p>Task, project, approval and message updates continue to follow your existing workspace and account permissions.</p></section>
          <section className="settings-group"><h2>Games notifications</h2><p>Optional encouragement and playful challenges.</p><GoodVibesPreference /></section>
          {canManageWorkspace && <section className="settings-group"><h2>Automated reminders</h2><p>Configure the existing Good Vibes notification schedule and working hours.</p><GoodVibesTimingSettings /></section>}
          <section className="settings-group"><h2>Notification timings and working hours</h2><p>{canManageWorkspace ? "The schedule controls above apply in Africa/Lagos time." : "Reminder timing is managed by workspace administrators."}</p></section>
        </>}
        {section === "integrations" && canManageWorkspace && <GoogleConnectionCard role={role as "CEO" | "Admin"} message={message} />}
        {section === "staff" && canManageWorkspace && <StaffAccessCard role={role as "CEO" | "Admin"} />}
      </div>
    </section>
  </DashboardShell>;
}
export default function SettingsPage(props: { searchParams: Promise<{ google?: string; section?: string }> }) {
  return <Suspense fallback={<DashboardLoading />}><SettingsContent {...props} /></Suspense>;
}
