export type DashboardSidebarState = { collapsed: boolean; drawerOpen: boolean };

export function dashboardViewportMode(width: number, height: number): { phone: boolean; drawer: boolean } {
  const phone = width <= 44 * 16 || (height <= 30 * 16 && width <= 56.25 * 16);
  return { phone, drawer: width <= 68 * 16 };
}

export function resetDashboardSidebarForViewport(drawerMode: boolean): DashboardSidebarState {
  return { collapsed: drawerMode, drawerOpen: false };
}

export function toggleDashboardSidebar(state: DashboardSidebarState, drawerMode: boolean): DashboardSidebarState {
  return drawerMode
    ? { ...state, collapsed: true, drawerOpen: !state.drawerOpen }
    : { collapsed: !state.collapsed, drawerOpen: false };
}

export function closeDashboardSidebar(state: DashboardSidebarState, drawerMode: boolean): DashboardSidebarState {
  return drawerMode ? { ...state, collapsed: true, drawerOpen: false } : state;
}
