"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { DashboardIcon, type DashboardSection } from "./navigation";
import { NavigationLink } from "./navigation-link";
import { closeDashboardSidebar, toggleDashboardSidebar } from "./dashboard-sidebar-state";

type Role = "CEO" | "Admin" | "HOD" | "Employee";
type NavItem = { key: string; label: string; href: string; icon: string };

export function DashboardFrame({
  role, section, links, brand, account, sidebarAccount, banner, greeting, focus, fullScreen, unreadMessageCount=0, children,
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
  children: ReactNode;
}) {
  const [sidebar, setSidebar] = useState({ collapsed: false, mobileOpen: false });
  const [mobile, setMobile] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const brandToggleRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const expanded = mobile ? sidebar.mobileOpen : !sidebar.collapsed;

  useEffect(() => {
    const mobileMedia = window.matchMedia("(max-width: 44rem)");
    const tabletMedia = window.matchMedia("(min-width: 44.01rem) and (max-width: 68rem)");
    const update = () => {
      setMobile(mobileMedia.matches);
      setSidebar((current) => ({
        ...current,
        collapsed: tabletMedia.matches ? true : mobileMedia.matches ? current.collapsed : false,
        mobileOpen: mobileMedia.matches ? false : current.mobileOpen,
      }));
    };
    update();
    mobileMedia.addEventListener("change", update);
    tabletMedia.addEventListener("change", update);
    return () => {
      mobileMedia.removeEventListener("change", update);
      tabletMedia.removeEventListener("change", update);
    };
  }, []);

  useEffect(() => {
    const title=unreadMessageCount>0?`(${unreadMessageCount}) EBA Hub`:"EBA Hub";
    document.title=title;
    if("setAppBadge" in navigator && unreadMessageCount>0) void navigator.setAppBadge(unreadMessageCount).catch(()=>{});
    else if("clearAppBadge" in navigator && unreadMessageCount===0) void navigator.clearAppBadge().catch(()=>{});
  },[unreadMessageCount]);

  useEffect(() => {
    if (!mobile || !sidebar.mobileOpen) return;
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
      requestAnimationFrame(() => toggleRef.current?.focus());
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
  }, [mobile, sidebar.mobileOpen]);

  const toggle = () => setSidebar((current) => toggleDashboardSidebar(current, mobile));
  const closeMobile = (restoreFocus = false) => {
    setSidebar((current) => closeDashboardSidebar(current, mobile));
    if (restoreFocus && mobile) requestAnimationFrame(() => toggleRef.current?.focus());
  };
  const toggleFromBrand = () => {
    if (mobile) closeMobile(true);
    else {
      setSidebar((current) => toggleDashboardSidebar(current, false));
      requestAnimationFrame(() => brandToggleRef.current?.focus());
    }
  };
  const toggleLabel = mobile
    ? sidebar.mobileOpen ? "Close dashboard navigation" : "Open dashboard navigation"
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
    <span>{mobile ? sidebar.mobileOpen ? "Close menu" : "Open menu" : sidebar.collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
  </button>;

  return (
    <div
      className="eba-dashboard"
      data-section={section}
      data-role={role.toLowerCase()}
      data-full-screen={fullScreen || undefined}
      data-sidebar-collapsed={sidebar.collapsed || undefined}
      data-mobile-open={sidebar.mobileOpen || undefined}
    >
      <aside ref={sidebarRef} id="dashboard-sidebar" className="eba-dashboard__sidebar" aria-label="Dashboard navigation" role={mobile && sidebar.mobileOpen ? "dialog" : undefined} aria-modal={mobile && sidebar.mobileOpen ? true : undefined}>
        <div className="eba-dashboard__brand">
          <div className="eba-dashboard__brand-content">{brand}</div>
          <button ref={brandToggleRef} className="eba-dashboard__brand-toggle" type="button" onClick={toggleFromBrand} aria-expanded={expanded} aria-controls="dashboard-sidebar" aria-label={mobile ? "Close dashboard navigation" : sidebar.collapsed ? "Expand dashboard sidebar" : "Collapse dashboard sidebar"} title={mobile ? "Close navigation" : sidebar.collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            <span className="eba-dashboard__brand-toggle-logo" aria-hidden="true">E</span>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {mobile ? <path d="m6 6 12 12M18 6 6 18"/> : <><path d="M4 6h16M4 12h16M4 18h16"/>{sidebar.collapsed ? <path d="m9 8 4 4-4 4"/> : <path d="m15 8-4 4 4 4"/>}</>}
            </svg>
          </button>
        </div>
        <nav aria-label="Dashboard">
          {links.map(({ key, label, href, icon }) => (
            <NavigationLink
              key={key}
              className="eba-dashboard__overview"
              href={href}
              aria-label={label}
              title={sidebar.collapsed && !mobile ? label : undefined}
              data-tooltip={sidebar.collapsed && !mobile ? label : undefined}
              aria-current={section === key ? "page" : undefined}
              onClick={() => closeMobile(true)}
            >
              <DashboardIcon path={icon} />
              <span className="eba-dashboard__nav-label">{label}</span>
              {key==="connect"&&unreadMessageCount>0&&<span className="eba-dashboard__nav-unread" aria-label={`${unreadMessageCount} unread messages`}>{unreadMessageCount>99?"99+":unreadMessageCount}</span>}
            </NavigationLink>
          ))}
        </nav>
        <div className="eba-dashboard__sidebar-account" aria-label="Account controls">{sidebarAccount}</div>
      </aside>
      {mobile && sidebar.mobileOpen && (
        <button className="eba-dashboard__sidebar-overlay" type="button" aria-label="Close dashboard navigation" tabIndex={-1} onClick={() => closeMobile(true)} />
      )}
      <div ref={workspaceRef} className="eba-dashboard__workspace">
        <div className="eba-dashboard__masthead">
          <header className="eba-dashboard__topbar">
            <div className="eba-dashboard__topbar-heading">
              <div className="eba-dashboard__mobile-menu-control">{mobileMenuControl}</div>
              <Image className="eba-dashboard__wordmark eba-dashboard__wordmark--header" src="/images/eba-hub-wordmark.png" alt="EBA Hub" width={1877} height={713} priority />
            </div>
            <div className="eba-dashboard__account">{account}</div>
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
