"use client";

import { Suspense, use, useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { DashboardIcon, type DashboardSection } from "./navigation";
import { NavigationLink } from "./navigation-link";
import { closeDashboardSidebar, dashboardViewportMode, guideSidebarEvent, resetDashboardSidebarForViewport, toggleDashboardSidebar } from "./dashboard-sidebar-state";
import { useThemePreference, setThemePreference } from "./theme-preference";

type Role = "CEO" | "Admin" | "HOD" | "Employee";
type NavItem = { key: string; label: string; href: string; icon: string };

function UnreadBadge({count}:{count:number}) {
  return count>0?<span className="eba-dashboard__nav-unread" aria-label={`${count} unread messages`}>{count>99?"99+":count}</span>:null;
}
function DeferredUnreadBadge({count}:{count:Promise<number>}) { return <UnreadBadge count={use(count)}/>; }
function UnreadTitle({count}:{count:number}) {
  useEffect(()=>{document.title=count>0?`(${count}) EBA Hub`:"EBA Hub";},[count]);
  return null;
}
function DeferredUnreadTitle({count}:{count:Promise<number>}) { return <UnreadTitle count={use(count)}/>; }
function DeferredCalendarNav({eligibility,children}:{eligibility:Promise<boolean>;children:ReactNode}) {
  return use(eligibility)?children:null;
}

export function DashboardFrame({
  role, section, links, brand, account, sidebarAccount, banner, greeting, focus, fullScreen, unreadMessageCount=0, unreadMessageCountPromise, employeeCalendarAvailablePromise, children,
}: {
  role: Role;
  section: DashboardSection;
  links: readonly NavItem[];
  brand: ReactNode;
  account: ReactNode;
  sidebarAccount: ReactNode;
  banner?: ReactNode;
  greeting?: ReactNode;
  focus?: ReactNode;
  fullScreen?: boolean;
  unreadMessageCount?: number;
  unreadMessageCountPromise?:Promise<number>;
  employeeCalendarAvailablePromise?:Promise<boolean>;
  children: ReactNode;
}) {
  const [sidebar, setSidebar] = useState({ collapsed: false, drawerOpen: false });
  const [guideSidebarRequested, setGuideSidebar] = useState(false);
  const guideSidebar = section === "overview" && guideSidebarRequested;
  const theme = useThemePreference();
  const [viewport, setViewport] = useState({ phone: false, drawer: false });
  const toggleRef = useRef<HTMLButtonElement>(null);
  const brandToggleRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const drawerMode = viewport.drawer;
  const drawerOpen = drawerMode && (sidebar.drawerOpen || guideSidebar);
  const expanded = drawerMode ? drawerOpen : guideSidebar || !sidebar.collapsed;
  const modalDrawer = drawerOpen && !guideSidebar;

  useEffect(() => {
    const onGuideSidebar = (event: Event) => {
      setGuideSidebar(section === "overview" && (event as CustomEvent<boolean>).detail === true);
    };
    window.addEventListener(guideSidebarEvent, onGuideSidebar);
    return () => window.removeEventListener(guideSidebarEvent, onGuideSidebar);
  }, [section]);

  useEffect(() => {
    const phoneMedia = window.matchMedia("(max-width: 44rem), (max-height: 30rem) and (max-width: 56.25rem)");
    const drawerMedia = window.matchMedia("(max-width: 68rem)");
    const update = () => {
      const { phone, drawer } = dashboardViewportMode(window.innerWidth, window.innerHeight);
      setViewport({ phone, drawer });
      setSidebar(resetDashboardSidebarForViewport(drawer));
    };
    update();
    phoneMedia.addEventListener("change", update);
    drawerMedia.addEventListener("change", update);
    return () => {
      phoneMedia.removeEventListener("change", update);
      drawerMedia.removeEventListener("change", update);
    };
  }, []);


  useEffect(() => {
    if (!drawerMode || !modalDrawer) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const workspace = workspaceRef.current;
    const previousInert = workspace?.inert ?? false;
    if (workspace) workspace.inert = true;
    requestAnimationFrame(() => brandToggleRef.current?.focus());
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setSidebar((current) => closeDashboardSidebar(current, true));
      requestAnimationFrame(() => (viewport.phone ? toggleRef.current : brandToggleRef.current)?.focus());
    };
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !sidebarRef.current) return;
      const candidates = Array.from(sidebarRef.current.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getClientRects().length > 0);
      if (!candidates.length) return;
      const first = candidates[0];
      const last = candidates[candidates.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("keydown", trapFocus);
    return () => {
      document.body.style.overflow = previousOverflow;
      if (workspace) workspace.inert = previousInert;
      document.removeEventListener("keydown", escape);
      document.removeEventListener("keydown", trapFocus);
    };
  }, [drawerMode, modalDrawer, viewport.phone]);

  const toggle = () => setSidebar((current) => toggleDashboardSidebar(current, drawerMode));
  const closeDrawer = (restoreFocus = false) => {
    setSidebar((current) => closeDashboardSidebar(current, drawerMode));
    if (restoreFocus && drawerMode) requestAnimationFrame(() => (viewport.phone ? toggleRef.current : brandToggleRef.current)?.focus());
  };
  const toggleFromBrand = () => {
    if (drawerMode) {
      setSidebar((current) => toggleDashboardSidebar(current, true));
      requestAnimationFrame(() => brandToggleRef.current?.focus());
    }
    else {
      setSidebar((current) => toggleDashboardSidebar(current, false));
      requestAnimationFrame(() => brandToggleRef.current?.focus());
    }
  };
  const toggleLabel = drawerMode
    ? drawerOpen ? "Close dashboard navigation" : "Open dashboard navigation"
    : sidebar.collapsed ? "Expand dashboard sidebar" : "Collapse dashboard sidebar";
  const mobileMenuControl = <button
    ref={toggleRef}
    className="eba-dashboard__sidebar-toggle"
    type="button"
    aria-expanded={expanded}
    aria-controls="dashboard-sidebar"
    aria-label={toggleLabel}
    onClick={toggle}
  >
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      {expanded ? <><path d="M4 6h16M4 12h16M4 18h16" /></> : <><path d="M4 6h16M4 12h16M4 18h16" /><path d="m9 8 4 4-4 4" /></>}
    </svg>
    <span>{drawerMode ? drawerOpen ? "Close menu" : "Open menu" : sidebar.collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
  </button>;

  return (
    <div
      className="eba-dashboard"
      data-section={section}
      data-role={role.toLowerCase()}
      data-full-screen={fullScreen || undefined}
      data-sidebar-collapsed={sidebar.collapsed && !guideSidebar || undefined}
      data-tour-sidebar-open={guideSidebar || undefined}
      data-drawer-mode={drawerMode || undefined}
      data-drawer-open={drawerOpen || undefined}
      data-mobile-open={viewport.phone && drawerOpen || undefined}
    >
      {unreadMessageCountPromise ? <Suspense fallback={<UnreadTitle count={0}/>}><DeferredUnreadTitle count={unreadMessageCountPromise}/></Suspense> : <UnreadTitle count={unreadMessageCount}/>}
      <aside ref={sidebarRef} id="dashboard-sidebar" className="eba-dashboard__sidebar" aria-label="Dashboard navigation" role={modalDrawer ? "dialog" : undefined} aria-modal={modalDrawer ? true : undefined}>
        <div className="eba-dashboard__brand">
          <div className="eba-dashboard__brand-content">{brand}</div>
          <button ref={brandToggleRef} className="eba-dashboard__brand-toggle" type="button" onClick={toggleFromBrand} aria-expanded={expanded} aria-controls="dashboard-sidebar" aria-label={drawerMode ? drawerOpen ? "Close dashboard navigation" : "Open dashboard navigation" : sidebar.collapsed ? "Expand dashboard sidebar" : "Collapse dashboard sidebar"} title={drawerMode ? drawerOpen ? "Close navigation" : "Open navigation" : sidebar.collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            <span className="eba-dashboard__brand-toggle-logo" aria-hidden="true">E</span>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {drawerMode ? drawerOpen ? <path d="m6 6 12 12M18 6 6 18"/> : <><path d="M4 6h16M4 12h16M4 18h16"/><path d="m9 8 4 4-4 4"/></> : <><path d="M4 6h16M4 12h16M4 18h16"/>{sidebar.collapsed ? <path d="m9 8 4 4-4 4"/> : <path d="m15 8-4 4 4 4"/>}</>}
            </svg>
          </button>
        </div>
        <nav aria-label="Dashboard">
          {links.map(({ key, label, href, icon }) => {
            const link=<NavigationLink
              key={key}
              className="eba-dashboard__overview"
              href={href}
              aria-label={label}
              data-tour-nav={key}
              title={sidebar.collapsed && !drawerOpen ? label : undefined}
              data-tooltip={sidebar.collapsed && !drawerOpen ? label : undefined}
              aria-current={section === key ? "page" : undefined}
              onClick={() => closeDrawer(true)}
            >
              <DashboardIcon path={icon} />
              <span className="eba-dashboard__nav-label">{label}</span>
              {key==="connect"&&(unreadMessageCountPromise?<Suspense fallback={null}><DeferredUnreadBadge count={unreadMessageCountPromise}/></Suspense>:<UnreadBadge count={unreadMessageCount}/>)}
            </NavigationLink>;
            return role==="Employee"&&key==="calendar"&&employeeCalendarAvailablePromise
              ? <Suspense key={key} fallback={null}><DeferredCalendarNav eligibility={employeeCalendarAvailablePromise}>{link}</DeferredCalendarNav></Suspense>
              : link;
          })}
        </nav>
        <div className="eba-dashboard__sidebar-account" data-tour-nav="account" aria-label="Account controls">{sidebarAccount}</div>
      </aside>
      {modalDrawer && (
        <button className="eba-dashboard__sidebar-overlay" type="button" aria-label="Close dashboard navigation" tabIndex={-1} onClick={() => closeDrawer(true)} />
      )}
      <div ref={workspaceRef} className="eba-dashboard__workspace">
        <div className="eba-dashboard__masthead">
          <header className="eba-dashboard__topbar">
            <div className="eba-dashboard__topbar-heading">
              <div className="eba-dashboard__mobile-menu-control">{mobileMenuControl}</div>
              <Image className="eba-dashboard__wordmark eba-dashboard__wordmark--header" src="/images/eba-hub-wordmark.webp" alt="EBA Hub" width={480} height={182} sizes="(max-width: 48rem) 22vw, 136px" unoptimized fetchPriority="high" />
            </div>
            <div className="eba-dashboard__account">{account}</div>
            <button className="eba-theme-toggle" type="button" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} title={`Theme: ${theme}`} onClick={() => setThemePreference(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? "☀" : "☾"}</button>
          </header>
          {section !== "overview" && banner && <div className="eba-dashboard__section-banner">{banner}</div>}
        </div>
        <main className="eba-dashboard__main">
          {section === "overview" && (
            <section className="eba-dashboard__banner" aria-labelledby="dashboard-welcome">
              <div className="eba-dashboard__overview-layout">
                <div className="eba-dashboard__overview-title">
                  <div className="eba-dashboard__greeting">
                    <p>EBA HUB</p>
                    {greeting ?? <h1 id="dashboard-welcome">Welcome to EBA Hub</h1>}
                  </div>
                </div>
                <div className="eba-dashboard__overview-side">
                  {focus}
                </div>
              </div>
            </section>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
