import type { ReactNode } from "react";
import Link from "next/link";
import { navigationForRole, type DashboardSection } from "./navigation";
import { DashboardFrame } from "./dashboard-frame";
import { OfficeQuote } from "./office-quote";
import { NotificationBell } from "./notifications/bell";
import { AnnouncementPrompt } from "./announcements/prompt";
import { EbaAssistant } from "./assistant/assistant";
import Image from "next/image";
import { accountActor, profileAdmin, profilePhotoPath } from "../../lib/account-profile/server";
import { createStaffClient, getEmployeeCalendarAccess } from "../../lib/staff-auth";
import { LogoutControl } from "./logout-control";
import { PushAccountGuard } from "./settings/desktop-notifications";
import { PwaInstallExperience } from "./pwa-install";
import { GoodVibesDashboardEntry } from "./good-vibes";

async function DashboardAccount({ role }: { role: "CEO" | "Admin" | "HOD" | "Employee" }) {
  const actor = await accountActor();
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

export async function DashboardShell({ role, section, banner, focus, fullScreen, greeting, unreadMessageCount: providedUnreadMessageCount, employeeCalendarAvailable: providedCalendarAvailable, children }: {
  role: "CEO" | "Admin" | "HOD" | "Employee";
  section: DashboardSection;
  banner?: ReactNode;
  focus?: ReactNode;
  fullScreen?: boolean;
  greeting?: ReactNode;
  unreadMessageCount?: number | null;
  employeeCalendarAvailable?: boolean;
  children: ReactNode;
}) {
  let employeeCalendarAvailable = providedCalendarAvailable ?? false;
  let unreadMessageCount = typeof providedUnreadMessageCount === "number" ? providedUnreadMessageCount : 0;
  let userId: string | undefined;
  try {
    const client = await createStaffClient();
    if (client) {
      const { data: authData } = await client.auth.getUser();
      userId = authData.user?.id;
      if (typeof providedUnreadMessageCount !== "number") {
        const { data } = await client.rpc("connect_unread_counts");
        unreadMessageCount = ((data ?? []) as { unread_count: number }[]).reduce((sum: number, row: { unread_count: number }) => sum + Number(row.unread_count || 0), 0);
      }
    }
  } catch { unreadMessageCount = 0; }
  if (role === "Employee" && providedCalendarAvailable === undefined) {
    try {
      const client = await createStaffClient();
      const { data, error } = client ? await client.auth.getUser() : { data: { user: null }, error: new Error("No session") };
      if (!error && data.user) employeeCalendarAvailable = (await getEmployeeCalendarAccess(client!, data.user)) === "Employee";
    } catch {
      employeeCalendarAvailable = false;
    }
  }
  return <>
    <DashboardFrame
      role={role}
      unreadMessageCount={unreadMessageCount}
      section={section}
      links={navigationForRole(role, employeeCalendarAvailable)}
      fullScreen={fullScreen}
      brand={<Image className="eba-dashboard__wordmark eba-dashboard__wordmark--sidebar" src="/images/eba-hub-wordmark.png" alt="EBA Hub" width={1877} height={713} priority />}
      account={<NotificationBell role={role} unreadMessageCount={unreadMessageCount}/>}
      sidebarAccount={<DashboardAccount role={role}/>}
      banner={banner}
      greeting={greeting ?? <><h1 id="dashboard-welcome">Welcome to EBA Hub</h1><OfficeQuote /></>}
      focus={focus}
    >{children}</DashboardFrame>
    <AnnouncementPrompt />
    {userId&&<PushAccountGuard userId={userId}/>}
    {userId&&<PwaInstallExperience userId={userId}/>}
    {userId&&<GoodVibesDashboardEntry userId={userId}/>}
    <EbaAssistant role={role} employeeCalendarAvailable={employeeCalendarAvailable}/>
  </>;
}
