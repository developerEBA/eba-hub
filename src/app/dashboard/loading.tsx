import Image from "next/image";
import { StartupE, mobileLaunchMedia } from "../mobile-startup";

export default function DashboardLoading({ contentArea = false }: { contentArea?: boolean } = {}) {
  const Wrapper = contentArea ? "section" : "main";
  return (
    <Wrapper className={`eba-dashboard-loading${contentArea ? " eba-dashboard-loading--content" : ""}`} role="status" aria-live="polite" aria-label={contentArea ? "Loading announcements" : undefined}>
      <div className="eba-dashboard-loading__mobile" aria-hidden="true"><StartupE/><span className="eba-startup__track"/></div>
      <div className="eba-dashboard-loading__robot" aria-hidden="true">
        <picture>
          <source media={mobileLaunchMedia} srcSet="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%201%201'/%3E"/>
          <Image src="/images/eba-assistant-robot.webp" alt="" width={352} height={352} unoptimized loading="eager" />
        </picture>
        <span className="eba-dashboard-loading__eyelid eba-dashboard-loading__eyelid--left" />
        <span className="eba-dashboard-loading__eyelid eba-dashboard-loading__eyelid--right" />
        <span className="eba-dashboard-loading__thought"><i /><i /><i /></span>
      </div>
      <p>{contentArea ? "Loading announcements…" : "Loading EBA Hub…"}</p>
    </Wrapper>
  );
}
