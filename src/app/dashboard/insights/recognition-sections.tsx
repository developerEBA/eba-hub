import Image from "next/image";
import Link from "next/link";
import { departmentNames } from "../connect/model";
import { recognitionPath } from "./recognition";
import { RecognitionMonthSelector } from "./recognition-month-selector";

export type RecognitionTab = "month" | "department" | "history";
export type PublicRecognitionResult = {
  award_type: "employee_month" | "best_department";
  period_start: string;
  outcome: "winner" | "no_award";
  result_label: string;
  public_reason: string;
};
export type WinnerProfile = { user_id: string; display_name: string; avatar_path: string | null; departments: string[] };

export function RecognitionPageHeader({ view, role }: { view: RecognitionTab; role: string }) {
  const description = role === "CEO" || role === "Admin"
    ? "Celebrate documented contributions and publish agreed monthly and quarterly awards."
    : "Explore published awards and take part in monthly employee recognition.";
  const tabs: [RecognitionTab, string][] = [
    ["month", "Employee of the Month"], ["department", "Best Department"], ["history", "Past Winners"],
  ];
  return <header className="recognition-page-heading">
    <div>
      <h1 id="recognition-title">Employee Recognition</h1>
      <p className="recognition-subtitle">{description}</p>
      <nav className="recognition-nav" aria-label="Recognition awards">
        {tabs.map(([key, label]) => <Link key={key} href={{ pathname: recognitionPath, query: { view: key } }} aria-current={view === key ? "page" : undefined}>{label}</Link>)}
      </nav>
    </div>
  </header>;
}

export function MonthNavigation({ period, current, periods }: { period: string; current: string; periods: string[] }) {
  const index = periods.indexOf(period);
  const previous = periods[index + 1];
  const next = periods[index - 1];
  return <nav className="recognition-period-control" aria-label="Monthly award period">
    {previous ? <Link aria-label="Previous month" href={{ pathname: recognitionPath, query: { view: "month", period: previous } }}>‹</Link> : <span aria-hidden="true">‹</span>}
    <div><RecognitionMonthSelector period={period} periods={periods} />{period === current && <small>Current month</small>}</div>
    {next && next <= current ? <Link aria-label="Next month" href={{ pathname: recognitionPath, query: { view: "month", period: next } }}>›</Link> : <span aria-hidden="true">›</span>}
  </nav>;
}

export function RecognitionSummary({ nominations, votes, review, employeeView = false, nominationStatus = "Open" }: { nominations: string | number; votes: string | number; review: string; employeeView?: boolean; nominationStatus?: string }) {
  const cards = employeeView ? [
    ["Monthly nomination", nominationStatus, "Choose one eligible colleague."],
    ["Employee votes", "Private", "Individual ballots are confidential."],
    ["Review status", review, "Management review details stay private."],
  ] : [
    ["Evidence nominations", String(nominations), "Submitted for this month."],
    ["Employee votes", String(votes), "Recorded confidential ballots."],
    ["Review status", review, "Independent CEO and Admin decisions."],
  ];
  return <section className="recognition-summary" aria-label="Monthly award summary">
    {cards.map(([label, value, detail]) => <article key={label}><p>{label}</p><strong>{value}</strong><small>{detail}</small></article>)}
  </section>;
}

export function PublishedWinner({ result, profiles, profileUnavailable, unavailable = false }: { result: PublicRecognitionResult | null; profiles: WinnerProfile[]; profileUnavailable: boolean; unavailable?: boolean }) {
  if (!result) return <section className="recognition-winner-empty" aria-labelledby="recognition-winner-title">
    <div className="recognition-winner-empty__mark" aria-hidden="true">✦</div><div><p className="recognition-kicker">Monthly award</p><h2 id="recognition-winner-title">{unavailable ? "Published result unavailable" : "No winner published yet"}</h2><p>{unavailable ? "The published Employee of the Month result could not be loaded." : "The winner showcase will appear here after an agreed result is published."}</p></div>
  </section>;
  if (result.outcome === "no_award") return <section className="recognition-winner-empty" aria-labelledby="recognition-winner-title">
    <div className="recognition-winner-empty__mark" aria-hidden="true">—</div><div><p className="recognition-kicker">{result.period_start.slice(0, 7)} · Monthly award</p><h2 id="recognition-winner-title">No award published for this month</h2><p>{result.public_reason}</p></div>
  </section>;
  return <section className="recognition-winner-showcase" aria-labelledby="recognition-winner-title">
    <div className="recognition-winner-showcase__eyebrow"><span aria-hidden="true">✦</span><p className="recognition-kicker">Employee of the Month</p><span>{result.period_start.slice(0, 7)}</span></div>
    {profiles.length ? <div className="recognition-winner-showcase__people">{profiles.map((person) => <article key={person.user_id}>
      {person.avatar_path ? <Image src={person.avatar_path} alt={`${person.display_name}`} width={104} height={104} unoptimized /> : <span className="recognition-winner-showcase__initials" aria-hidden="true">{person.display_name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>}
      <div><p className="recognition-kicker">Monthly award recipient</p><h2 id="recognition-winner-title">{person.display_name}</h2><p>{person.departments.length ? person.departments.map((department) => departmentNames[department] ?? department).join(", ") : "Department not assigned"}</p><strong>{result.period_start.slice(0, 7)}</strong></div>
    </article>)}</div> : <div><h2 id="recognition-winner-title">{profileUnavailable ? result.result_label : "Winner profile unavailable"}</h2><p>{profileUnavailable ? "Winner details are temporarily unavailable." : "The published result is available, but no winner profile was returned."}</p></div>}
    <blockquote>{result.public_reason}</blockquote>
  </section>;
}

export function RecognitionHistory({ results, years, year, month, award, error }: {
  results: PublicRecognitionResult[]; years: number[]; year: number; month: string; award: string; error: boolean;
}) {
  return <section className="recognition-history" aria-labelledby="recognition-history-title">
    <div className="recognition-section-heading"><div><p className="recognition-kicker">Published results</p><h2 id="recognition-history-title">Past Winners</h2></div><p>Published monthly and quarterly awards.</p></div>
    <form className="recognition-history__filters" method="get" action={recognitionPath}>
      <input type="hidden" name="view" value="history" />
      <label>Year<select name="year" defaultValue={String(year)}>{years.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label>Month<select name="month" defaultValue={month}><option value="all">All months</option>{Array.from({ length: 12 }, (_, index) => { const value = String(index + 1).padStart(2, "0"); return <option key={value} value={value}>{new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2020, index, 1)))}</option>; })}</select></label>
      <label>Award type<select name="award" defaultValue={award}><option value="all">All awards</option><option value="employee_month">Employee of the Month</option><option value="best_department">Best Department</option></select></label>
      <button type="submit">Apply filters</button>
    </form>
    {error ? <p role="alert">Published history is temporarily unavailable.</p> : !results.length ? <div className="recognition-history__empty"><span aria-hidden="true">✧</span><h3>No published results match these filters</h3><p>Try another year, month or award type.</p></div> : <div className="recognition-history__grid">{results.map((result) => <article key={`${result.award_type}-${result.period_start}`}>
      <p className="recognition-kicker">{result.award_type === "employee_month" ? "Employee of the Month" : "Best Department"}</p>
      <h3>{result.outcome === "no_award" ? "No award published" : result.result_label}</h3>
      <strong>{result.award_type === "employee_month" ? new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${result.period_start}T00:00:00Z`)) : `Q${Math.floor((Number(result.period_start.slice(5, 7)) - 1) / 3) + 1} ${result.period_start.slice(0, 4)}`}</strong>
      <p>{result.public_reason}</p>
    </article>)}</div>}
  </section>;
}
