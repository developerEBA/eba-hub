import type { ReactNode } from "react";
import "./dashboard.css";
import "./workspace-dark-contrast.css";
import "./approvals/department-approval-form.css";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="eba-dashboard-backdrop">
      {children}
    </div>
  );
}
