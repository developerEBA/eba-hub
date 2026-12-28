import Image from "next/image";

export default function DashboardLoading({ contentArea = false }: { contentArea?: boolean } = {}) {
  const Wrapper = contentArea ? "section" : "main";
  return (
    <Wrapper className={`eba-dashboard-loading${contentArea ? " eba-dashboard-loading--content" : ""}`} role="status" aria-live="polite" aria-label={contentArea ? "Loading announcements" : undefined}>
      <div className="eba-dashboard-loading__robot" aria-hidden="true">
        <Image src="/images/eba-assistant-robot.webp" alt="" width={352} height={352} unoptimized loading="eager" />
        <span className="eba-dashboard-loading__eyelid eba-dashboard-loading__eyelid--left" />
        <span className="eba-dashboard-loading__eyelid eba-dashboard-loading__eyelid--right" />
        <span className="eba-dashboard-loading__thought"><i /><i /><i /></span>
      </div>
      <p>{contentArea ? "Loading announcements…" : "Loading EBA Hub…"}</p>
    </Wrapper>
  );
}
