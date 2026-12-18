export type DashboardSidebarState = { collapsed: boolean; mobileOpen: boolean };

export function toggleDashboardSidebar(state: DashboardSidebarState, mobile: boolean): DashboardSidebarState {
  return mobile
    ? { ...state, mobileOpen: !state.mobileOpen }
    : { collapsed: !state.collapsed, mobileOpen: false };
}

export function closeDashboardSidebar(state: DashboardSidebarState, mobile: boolean): DashboardSidebarState {
  return mobile ? { ...state, mobileOpen: false } : state;
}
