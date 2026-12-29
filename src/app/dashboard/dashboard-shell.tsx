import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { DashboardIcon, navigationForRole, type DashboardSection } from "./navigation";
import { DashboardFrame } from "./dashboard-frame";
import { OfficeQuote } from "./office-quote";
import { NotificationBell } from "./notifications/bell";
import { AnnouncementPrompt } from "./announcements/prompt";
import { EbaAssistant } from "./assistant/assistant";
import Image from "next/image";
import { accountActor, profileAdmin, profilePhotoPath } from "../../lib/account-profile/server";
import { getEmployeeCalendarAccess } from "../../lib/staff-auth";
import { LogoutControl } from "./logout-control";
import { PwaInstallExperience } from "./pwa-install";
import { AutomaticNotificationSetup, PushAccountGuard } from "./settings/desktop-notifications";
import { MessageOfTheDayEntry } from "./good-vibes";
import { AppPresenceHeartbeat } from "./connect/app-presence";
import { AppRecovery } from "./app-recovery";

type DashboardRole = "CEO" | "Admin" | "HOD" | "Employee";
type DashboardActor = Awaited<ReturnType<typeof accountActor>>;

async function DashboardAccount({ role, actor }: { role: DashboardRole; actor: DashboardActor }) {
  let name = "";
  let avatar: string | null = null;
  if (actor && actor.role === role) {
    if (role !== "Employee") {
      const admin = profileAdmin();
      if (admin) {
        const { data } = await admin.from("connect_profiles").select("display_name,avatar_url").eq("user_id", actor.user.id).maybeSingle();
        name = data?.display_name?.trim() ?? "";
        if (data?.avatar_url === profilePhotoPath(actor.user.id)) avatar = data.avatar_url;
      }
    }
    name ||= typeof actor.user.user_metadata?.full_name === "string" ? actor.user.user_metadata.full_name.trim() : "";
    name ||= typeof actor.user.user_metadata?.name === "string" ? actor.user.user_metadata.name.trim() : "";
    name ||= role === "Employee" ? actor.user.email?.split("@")[0] ?? "" : "";
  }
  return <>
    <Link className="eba-dashboard__identity" href="/dashboard/settings" aria-label={`Account settings for ${name || "My account"}`} title={name || "My account"}>
      {avatar ? <Image className="eba-dashboard__avatar" src={avatar} alt="" width={34} height={34} unoptimized/> : <span className="eba-dashboard__avatar eba-dashboard__avatar--initials" aria-hidden="true">{(name || "My account").trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>}
      <span className="eba-dashboard__identity-labels">
        <span className="eba-dashboard__display-name">{name || "My account"}</span>
        <span className="eba-dashboard__role">{role}</span>
      </span>
    </Link>
    <div className="eba-dashboard__logout-form"><LogoutControl/></div>
  </>;
}

export async function DashboardShell({ role, section, banner, focus, fullScreen, greeting, unreadMessageCount: providedUnreadMessageCount, unreadMessageCountPromise, employeeCalendarAvailable: providedCalendarAvailable, employeeCalendarAvailablePromise, children }: {
  role: "CEO" | "Admin" | "HOD" | "Employee";
  section: DashboardSection;
  banner?: ReactNode;
  focus?: ReactNode;
  fullScreen?: boolean;
  greeting?: ReactNode;
  unreadMessageCount?: number | null;
  unreadMessageCountPromise?: Promise<number>;
  employeeCalendarAvailable?: boolean;
  employeeCalendarAvailablePromise?: Promise<boolean>;
  children: ReactNode;
}) {
  let employeeCalendarAvailable = providedCalendarAvailable ?? false;
  let unreadMessageCount = typeof providedUnreadMessageCount === "number" ? providedUnreadMessageCount : 0;
  let userId: string | undefined;
  const actor = await accountActor();
  try {
    if (actor?.role === role) {
      const { client, user } = actor;
      userId = user.id;
      if (providedUnreadMessageCount === undefined) {
        // Overview passes its shared query separately, so it never waits here.
        if (!unreadMessageCountPromise) {
          const { data } = await client.rpc("connect_unread_counts");
          unreadMessageCount = ((data ?? []) as { unread_count: number }[]).reduce((sum: number, row: { unread_count: number }) => sum + Number(row.unread_count || 0), 0);
        }
      }
    }
  } catch { unreadMessageCount = 0; }
  if (role === "Employee" && providedCalendarAvailable === undefined && !employeeCalendarAvailablePromise) {
    try {
      if (actor?.role === role) employeeCalendarAvailable = (await getEmployeeCalendarAccess(actor.client, actor.user)) === "Employee";
    } catch {
      employeeCalendarAvailable = false;
    }
  }
  const offerSetup = section === "overview";
  const onboarding = userId ? <div className="eba-dashboard__onboarding">
    {section==="settings"&&<PwaInstallExperience settings/>}
    <AutomaticNotificationSetup userId={userId} publicKey={process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY??""} setupAvailable={Boolean(process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY&&process.env.WEB_PUSH_VAPID_PUBLIC_KEY===process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY&&process.env.WEB_PUSH_VAPID_PRIVATE_KEY&&process.env.WEB_PUSH_VAPID_SUBJECT)} offer={offerSetup}/>
    {offerSetup&&<MessageOfTheDayEntry userId={userId}/>}
  </div> : null;

  return <>
    <DashboardFrame
      role={role}
      unreadMessageCount={unreadMessageCount}
      unreadMessageCountPromise={unreadMessageCountPromise}
      employeeCalendarAvailablePromise={employeeCalendarAvailablePromise}
      section={section}
      links={navigationForRole(role, employeeCalendarAvailablePromise ? true : employeeCalendarAvailable)}
      fullScreen={fullScreen}
      brand={<Image className="eba-dashboard__wordmark eba-dashboard__wordmark--sidebar" src="/images/eba-hub-wordmark.webp" alt="EBA Hub" width={480} height={182} sizes="160px" unoptimized loading="eager" />}
      account={<Suspense fallback={<button type="button" className="eba-notifications__trigger" disabled aria-label="Loading notifications"><DashboardIcon path="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9m-8 12a2 2 0 0 0 4 0"/></button>}>
        <NotificationBell role={role} unreadMessageCount={unreadMessageCount} actor={actor?.role === role ? actor : null} unreadMessageCountPromise={unreadMessageCountPromise}/>
      </Suspense>}
      sidebarAccount={<Suspense fallback={<>
        <Link className="eba-dashboard__identity" href="/dashboard/settings" prefetch={false} aria-label="Account settings"><span className="eba-dashboard__avatar eba-dashboard__avatar--initials" aria-hidden="true">…</span><span className="eba-dashboard__identity-labels"><span className="eba-dashboard__role">{role}</span></span></Link>
        <div className="eba-dashboard__logout-form"><LogoutControl/></div>
      </>}>
        <DashboardAccount role={role} actor={actor?.role === role ? actor : null}/>
      </Suspense>}
      banner={banner}
      greeting={greeting ?? <><h1 id="dashboard-welcome">Welcome to EBA Hub</h1><OfficeQuote /></>}
      focus={focus}
    >
      {offerSetup&&onboarding}
      {children}
      {!offerSetup&&onboarding}
    </DashboardFrame>
    <AnnouncementPrompt />
    <AppRecovery/>
    {userId&&<PushAccountGuard userId={userId}/>}
    {userId&&<AppPresenceHeartbeat userId={userId}/>}
    <EbaAssistant role={role} userId={userId} section={section} employeeCalendarAvailable={employeeCalendarAvailable} employeeCalendarAvailablePromise={employeeCalendarAvailablePromise}/>
  </>;
}
