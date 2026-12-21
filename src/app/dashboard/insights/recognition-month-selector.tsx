"use client";

import { useRouter } from "next/navigation";

export function RecognitionMonthSelector({ period, periods }: { period: string; periods: string[] }) {
  const router = useRouter();
  return <label className="recognition-month-selector"><span className="sr-only">Recognition month</span>
    <select aria-label="Recognition month" value={period} onChange={(event) => router.push(`/dashboard/insights?${new URLSearchParams({ view: "month", period: event.target.value })}`)}>
      {periods.map((value) => <option key={value} value={value}>{new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`))}</option>)}
    </select>
  </label>;
}
