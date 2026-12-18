import { Suspense } from "react";
import { requireOverviewAccess } from "../access";
import { DashboardShell } from "../dashboard-shell";
import DashboardLoading from "../loading";
import { GoogleConnectionCard } from "./google-connection-card";
import { notices, type Notice } from "../../../lib/google-organizer/server";
import "./settings.css";
import {StaffAccessCard} from "./staff-access-card";
import "./staff-access.css";
import { AccountProfileForm } from "../../account/profile/profile-form";
import "../../account/profile/profile.css";
import { DesktopNotifications } from "./desktop-notifications";
import { ManualInstallButton } from "../pwa-install";
import { GoodVibesPreference, GoodVibesTimingSettings } from "../good-vibes";

async function SettingsContent({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const { role, user } = await requireOverviewAccess();
  const { google } = await searchParams;
  const pushPublicKey=process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY??"";
  const senderPublicKey=process.env.WEB_PUSH_VAPID_PUBLIC_KEY??"";
  const privateKey=process.env.WEB_PUSH_VAPID_PRIVATE_KEY??"";
  const subject=process.env.WEB_PUSH_VAPID_SUBJECT??"";
  const pushDiagnostics={browserPublicKeyPresent:Boolean(pushPublicKey),senderPublicKeyMatches:Boolean(pushPublicKey&&pushPublicKey===senderPublicKey),privateKeyPresent:Boolean(privateKey),subjectPresent:Boolean(subject)};
  const pushSetupAvailable=pushDiagnostics.browserPublicKeyPresent&&pushDiagnostics.senderPublicKeyMatches
    &&Buffer.from(senderPublicKey,"base64url").length===65&&Buffer.from(privateKey,"base64url").length===32
    &&/^(mailto:|https:\/\/)/.test(subject);
  if(role==="Admin"&&!pushSetupAvailable)console.warn("[web-push] Settings setup diagnostics",pushDiagnostics);
  const push=<DesktopNotifications userId={user.id} publicKey={pushPublicKey} setupAvailable={pushSetupAvailable}/>;

  const message = google && google !== "connected" && Object.hasOwn(notices, google) ? notices[google as Notice] : undefined;
  if (role === "Employee") return <DashboardShell role={role} section="settings">
    <section className="eba-settings" aria-labelledby="settings-title">
      <p className="eba-settings__eyebrow">Personal account</p><h1 id="settings-title">Settings</h1>
      <p>Manage your own profile and account details.</p><AccountProfileForm/><section className="eba-pwa-settings"><div><h2>Install EBA Hub</h2><p>Add EBA Hub to this device for a standalone app experience.</p></div><ManualInstallButton/></section><GoodVibesPreference/>{push}
    </section>
  </DashboardShell>;
  return <DashboardShell role={role} section="settings">
    <section className="eba-settings" aria-labelledby="settings-title">
      <p className="eba-settings__eyebrow">Workspace preferences</p>
      <h1 id="settings-title">Settings</h1>
      <p>{role === "HOD" ? "Manage your personal workspace profile." : "Keep your team’s tools connected and ready."}</p>
      <AccountProfileForm/>
      <section className="eba-pwa-settings"><div><h2>Install EBA Hub</h2><p>Add EBA Hub to this device for a standalone app experience.</p></div><ManualInstallButton/></section>
      <GoodVibesPreference/>
      {(role === "Admin" || role === "CEO") && <GoodVibesTimingSettings/>}
      {push}
      {role !== "HOD" && <><GoogleConnectionCard role={role} message={message}/><StaffAccessCard role={role}/></>}
    </section>
  </DashboardShell>;
}
export default function SettingsPage(props: { searchParams: Promise<{ google?: string }> }) {
  return <Suspense fallback={<DashboardLoading/>}><SettingsContent {...props}/></Suspense>;
}
