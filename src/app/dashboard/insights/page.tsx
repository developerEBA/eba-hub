import { Suspense } from "react";
import { requireOverviewAccess } from "../access";
import { DashboardShell } from "../dashboard-shell";
import DashboardLoading from "../loading";
import { BestDepartmentPanel } from "./best-department-panel";
import { EmployeeMonthVoteCard } from "./employee-month-vote-card";
import { PeriodAward } from "./period-award";
import { getAwardDecision } from "./award-decision";
import {
  isRecognitionPeriod,
  nextRecognitionPeriod,
  recognitionPeriodClosed,
  recognitionPeriodLabel,
  recognitionPeriodStart,
} from "./periods";
import {
  MonthNavigation,
  PublishedWinner,
  RecognitionHistory,
  RecognitionPageHeader,
  RecognitionSummary,
  type PublicRecognitionResult,
  type RecognitionTab,
  type WinnerProfile,
} from "./recognition-sections";
import "./insights.css";

type Query = Record<string, string | string[] | undefined>;
type Candidate = { user_id: string; display_name: string };
type PeriodNomination = {
  id: string;
  contributor_ids: string[];
  what_they_did: string;
  collaboration: string;
  who_benefited: string;
  what_changed: string;
  evidence_date: string;
  evidence_url: string;
};
type PeriodReview = {
  reviewer_id: string;
  reviewer_role: "ceo" | "admin";
  nomination_id: string | null;
  impact: string;
  contribution: string;
  evidence_strength: string;
  submitted_at: string;
};
type PeriodResult = { outcome: "winner" | "no_award"; result_label: string; public_reason: string };
type QueryResult<T> = { data: T | null; error: unknown };
type BallotRow = { nominee_id: string; vote_count: number };

export default function Insights({ searchParams }: { searchParams: Promise<Query> }) {
  return <Suspense fallback={<DashboardLoading />}><Recognition searchParams={searchParams} /></Suspense>;
}

async function Recognition({ searchParams }: { searchParams: Promise<Query> }) {
  const [{ client, role, user }, query] = await Promise.all([requireOverviewAccess(), searchParams]);
  const requestedView = typeof query.view === "string" ? query.view : "month";
  const view: RecognitionTab = requestedView === "department" || requestedView === "history" ? requestedView : "month";
  const management = role === "CEO" || role === "Admin";

  if (view === "department") return <DashboardShell role={role} section="insights">
    <section className="eba-recognition" aria-labelledby="recognition-title">
      <RecognitionPageHeader view={view} role={role} />
      <BestDepartmentPanel client={client} role={role} userId={user.id} />
    </section>
  </DashboardShell>;

  if (view === "history") {
    const [monthly, quarterly] = await Promise.all([
      client.from("period_recognition_results").select("award_type,period_start,outcome,result_label,public_reason")
        .eq("award_type", "employee_month").not("published_at", "is", null).order("period_start", { ascending: false }).limit(60),
      client.from("best_department_results").select("quarter_start,outcome,result_label,public_reason")
        .not("published_at", "is", null).order("quarter_start", { ascending: false }).limit(32),
    ]);
    const allResults: PublicRecognitionResult[] = [
      ...(monthly.data ?? []).map((item) => ({ ...item, award_type: "employee_month" as const })),
      ...(quarterly.data ?? []).map((item) => ({ ...item, award_type: "best_department" as const, period_start: item.quarter_start })),
    ].sort((a, b) => b.period_start.localeCompare(a.period_start));
    const currentYear = Number(recognitionPeriodStart("month").slice(0, 4));
    const resultYears = [...new Set(allResults.map((item) => Number(item.period_start.slice(0, 4))))];
    const years = [...new Set([currentYear, ...resultYears])].sort((a, b) => b - a);
    const yearParam = typeof query.year === "string" ? Number(query.year) : currentYear;
    const year = years.includes(yearParam) ? yearParam : currentYear;
    const month = typeof query.month === "string" && (/^\d{2}$/.test(query.month) || query.month === "all") ? query.month : "all";
    const award = typeof query.award === "string" && ["all", "employee_month", "best_department"].includes(query.award) ? query.award : "all";
    const results = allResults.filter((item) => Number(item.period_start.slice(0, 4)) === year &&
      (month === "all" || item.period_start.slice(5, 7) === month) && (award === "all" || item.award_type === award));
    return <DashboardShell role={role} section="insights"><section className="eba-recognition" aria-labelledby="recognition-title">
      <RecognitionPageHeader view={view} role={role} />
      <RecognitionHistory results={results} years={years} year={year} month={month} award={award} error={Boolean(monthly.error || quarterly.error)} />
    </section></DashboardShell>;
  }

  const current = recognitionPeriodStart("month");
  const requestedPeriod = query.period;
  const period = isRecognitionPeriod("month", requestedPeriod) && requestedPeriod <= current
    ? requestedPeriod
    : current;
  const periodClosed = recognitionPeriodClosed("month", period);
  const candidatePromise = management
    ? client.rpc("period_recognition_candidates").returns<Candidate[]>()
    : Promise.resolve({ data: [] as Candidate[], error: null });
  const [candidatesRaw, nominationsRaw, reviewsRaw, resultResult, ballotRaw] = await Promise.all([
    candidatePromise,
    management ? client.from("period_recognition_nominations").select("id,contributor_ids,what_they_did,collaboration,who_benefited,what_changed,evidence_date,evidence_url")
      .eq("award_type", "employee_month").eq("period_start", period).order("submitted_at").returns<PeriodNomination[]>()
      : Promise.resolve({ data: [] as PeriodNomination[], error: null }),
    management ? client.from("period_recognition_reviews").select("reviewer_id,reviewer_role,nomination_id,impact,contribution,evidence_strength,submitted_at")
      .eq("award_type", "employee_month").eq("period_start", period).returns<PeriodReview[]>()
      : Promise.resolve({ data: [] as PeriodReview[], error: null }),
    client.from("period_recognition_results").select("outcome,result_label,public_reason").eq("award_type", "employee_month")
      .eq("period_start", period).not("published_at", "is", null).maybeSingle<PeriodResult>(),
    management ? client.rpc("period_recognition_employee_month_vote_totals", { p_period: period }).returns<BallotRow[]>()
      : Promise.resolve({ data: [] as BallotRow[], error: null }),
  ]);
  const candidatesResult = candidatesRaw as QueryResult<Candidate[]>;
  const nominationsResult = nominationsRaw as QueryResult<PeriodNomination[]>;
  const reviewsResult = reviewsRaw as QueryResult<PeriodReview[]>;
  const ballotTotals = ballotRaw as QueryResult<BallotRow[]>;
  const candidates = candidatesResult.data ?? [];
  const nominations = nominationsResult.data ?? [];
  const reviews = reviewsResult.data ?? [];
  const result = resultResult.data ? { ...resultResult.data, award_type: "employee_month" as const, period_start: period } : null;
  const voteRows = ballotTotals.data ?? [];
  const voteTotal = voteRows.reduce((sum, row) => sum + Number(row.vote_count || 0), 0);
  const ceo = reviews.find((review) => review.reviewer_role === "ceo");
  const admin = reviews.find((review) => review.reviewer_role === "admin");
  const decision = getAwardDecision(ceo ? { nomineeId: ceo.nomination_id } : undefined, admin ? { nomineeId: admin.nomination_id } : undefined);
  const reviewStatus = nominationsResult.error || reviewsResult.error || resultResult.error ? "Unavailable"
    : result ? (result.outcome === "winner" ? "Published" : "No award")
    : !periodClosed ? "Opens after month end"
      : reviews.length === 2 ? decision.status === "needs_agreement" ? "Needs agreement" : "Ready to publish"
        : reviews.length === 1 ? "1 of 2 reviews submitted"
          : nominations.length ? "Reviews pending" : "No nominations yet";
  const employeeReviewStatus = resultResult.error ? "Unavailable" : result ? (result.outcome === "winner" ? "Winner published" : "No award") : "Awaiting publication";
  let profiles: WinnerProfile[] = [];
  let profileUnavailable = false;
  if (result?.outcome === "winner") {
    const profileResult = await client.rpc("period_recognition_winner_profiles", {
      p_award_type: "employee_month", p_period_start: period,
    }).returns<WinnerProfile[]>();
    profiles = (profileResult.data as WinnerProfile[] | null) ?? [];
    profileUnavailable = Boolean(profileResult.error);
  }
  const periods = Array.from({ length: 13 }, (_, index) => nextRecognitionPeriod("month", current, -index));
  if (!periods.includes(period)) periods.push(period);
  periods.sort((a, b) => b.localeCompare(a));
  const nomineeNames = new Map(candidates.map((item) => [item.user_id, item.display_name]));
  const queryError = Boolean(candidatesResult.error || nominationsResult.error || reviewsResult.error || resultResult.error || ballotTotals.error);

  return <DashboardShell role={role} section="insights"><section className="eba-recognition" aria-labelledby="recognition-title">
    <RecognitionPageHeader view="month" role={role} />
    <section className="period-recognition" aria-labelledby="employee-month-heading">
      <header className="period-recognition__heading"><div><p className="recognition-kicker">Monthly award</p><h2 id="employee-month-heading">Employee of the Month</h2></div><MonthNavigation period={period} current={current} periods={periods} /></header>
      <RecognitionSummary nominations={nominationsResult.error ? "Unavailable" : nominations.length} votes={ballotTotals.error ? "Unavailable" : voteTotal} review={management ? reviewStatus : employeeReviewStatus} employeeView={!management} nominationStatus={periodClosed ? "Closed" : "Open"} />
      <PublishedWinner result={result} profiles={profiles} profileUnavailable={profileUnavailable} unavailable={Boolean(resultResult.error)} />
      {queryError && <p className="recognition-unavailable" role="status">Some recognition details are temporarily unavailable. Available results are still shown.</p>}
      {management ? <>
        {voteRows.length > 0 && <section className="period-recognition__ballot-totals" aria-labelledby="employee-month-ballots"><div className="recognition-section-heading"><h3 id="employee-month-ballots">Employee votes</h3><span>{voteTotal} total</span></div><div className="recognition-nomination-grid">{voteRows.map((row) => <article key={row.nominee_id}><span className="recognition-avatar" aria-hidden="true">{(nomineeNames.get(row.nominee_id) ?? "?").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><div><h4>{nomineeNames.get(row.nominee_id) ?? "Former eligible Employee"}</h4><p>Employee nomination</p></div><strong>{row.vote_count}</strong></article>)}</div></section>}
        <PeriodAward type="employee_month" period={period} periodClosed={periodClosed} candidates={candidates} nominations={nominations} reviews={reviews} result={result} role={role as "CEO" | "Admin"} userId={user.id} unavailable={Boolean(nominationsResult.error || reviewsResult.error || resultResult.error)} candidateUnavailable={Boolean(candidatesResult.error)} />
      </> : period === current ? <EmployeeMonthVoteCard /> : <section className="recognition-vote-closed"><h3>Monthly nominations are closed</h3><p>You can still explore the published result for this month.</p></section>}
      <ActivitySection period={period} />
      <AwardCriteriaDraft />
    </section>
  </section></DashboardShell>;
}

function AwardCriteriaDraft() {
  return <details className="period-recognition__criteria-draft"><summary><span>Award criteria</span><span className="period-recognition__criteria-status">Pending Approval</span></summary>
    <p>This proposal is pending EBA approval and is not active award policy. Reviewers use documented evidence; missing evidence is recorded as unavailable.</p>
    <ul><li>Punctuality · 20%: scheduled attendance and on-time arrival records.</li><li>Task completion · 30%: assigned work completed, with reopened work shown separately.</li><li>Timely delivery · 25%: due-date performance for work with documented deadlines.</li><li>Quality of work · 25%: documented review, corrections and accepted deliverables.</li></ul>
  </details>;
}

function ActivitySection({ period }: { period: string }) {
  return <section className="period-recognition__activity" aria-labelledby="activity-heading"><div><p className="recognition-kicker">{recognitionPeriodLabel("month", period)} · Africa/Lagos</p><h2 id="activity-heading">Work activity</h2><p>Work activity summaries aren’t available yet.</p></div></section>;
}
