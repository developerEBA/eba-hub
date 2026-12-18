import Link from "next/link";
import { Suspense } from "react";
import { requireOverviewAccess } from "../access";
import { DashboardShell } from "../dashboard-shell";
import DashboardLoading from "../loading";
import { recognitionPath } from "./recognition";
import { PeriodAward } from "./period-award";
import { EmployeeMonthVoteCard } from "./employee-month-vote-card";
import { BestDepartmentPanel } from "./best-department-panel";
import {
  isRecognitionPeriod,
  latestCompletedRecognitionPeriod,
  nextRecognitionPeriod,
  recognitionPeriodClosed,
  recognitionPeriodLabel,
  recognitionPeriodStart,
  type RecognitionCadence,
} from "./periods";
import "./insights.css";

type Query = Record<string, string | string[] | undefined>;
type AwardType = "employee_month";
const awardTypes: AwardType[] = ["employee_month"];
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

export default function Insights({ searchParams }: { searchParams: Promise<Query> }) {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <Recognition searchParams={searchParams} />
    </Suspense>
  );
}

async function Recognition({ searchParams }: { searchParams: Promise<Query> }) {
  const { client, role, user } = await requireOverviewAccess();
  if (role === "Employee" || role === "HOD") {
    return (
      <DashboardShell role={role} section="insights">
        <section className="eba-recognition" aria-labelledby="employee-recognition-title">
          <header className="recognition-page-heading">
            <div>
              <p className="recognition-kicker">Recognition</p>
              <h1 id="employee-recognition-title">Recognition and awards</h1>
            </div>
          </header>
          <EmployeeMonthPublishedResults client={client} />
          <EmployeeMonthVoteCard />
          <AwardCriteriaDraft />
          <BestDepartmentPanel client={client} role={role} userId={user.id} />
        </section>
      </DashboardShell>
    );
  }
  const query = await searchParams;
  if (query.archive === "recognition") {
    const published = await client
        .from("period_recognition_results")
        .select("award_type,period_start,outcome,result_label,public_reason")
        .eq("award_type", "employee_month")
        .order("period_start", { ascending: false })
        .not("published_at", "is", null)
        .limit(100);
    return (
      <DashboardShell role={role} section="insights">
        <section className="eba-recognition">
          <header className="recognition-page-heading">
            <div>
              <p className="recognition-kicker">Insights</p>
              <h1>Historical recognition archive</h1>
              <p>Read-only published Employee of the Month results.</p>
              <Link href={recognitionPath}>Back to monthly recognition</Link>
            </div>
          </header>
          <section className="period-recognition">
            <h2>Published historical results</h2>
            {published.error ? (
              <p role="alert">Historical results could not be loaded.</p>
            ) : (
              <ul>
                {(published.data ?? []).map((row) => ({
                    label: "Employee of the Month",
                    period: row.period_start,
                    outcome: row.outcome,
                    name: row.result_label,
                    reason: row.public_reason,
                  })).map((row) => (
                  <li key={`${row.label}-${row.period}`}>
                    <strong>
                      {row.label} · {row.period}
                    </strong>
                    <p>{row.outcome === "no_award" ? "No award published" : row.name}</p>
                    <p>{row.reason}</p>
                  </li>
                ))}
              </ul>
            )}
            {!published.data?.length && !published.error && <p>No historical published results.</p>}
          </section>
        </section>
      </DashboardShell>
    );
  }
  const cadence: RecognitionCadence = "month";
  const current = recognitionPeriodStart(cadence);
  const latestCompleted = latestCompletedRecognitionPeriod();
  const period =
    isRecognitionPeriod(cadence, query.period) && String(query.period) <= current
      ? query.period
      : latestCompleted;
  const types = awardTypes;
  const candidateQuery = client.rpc("period_recognition_candidates").returns<Candidate[]>();
  const combined = await Promise.all([
    candidateQuery,
    ...types.map((type) =>
      Promise.all([
        client
          .from("period_recognition_nominations")
          .select(
            "id,contributor_ids,what_they_did,collaboration,who_benefited,what_changed,evidence_date,evidence_url",
          )
          .eq("award_type", type)
          .eq("period_start", period)
          .order("submitted_at")
          .returns<PeriodNomination[]>(),
        client
          .from("period_recognition_reviews")
          .select(
            "reviewer_id,reviewer_role,nomination_id,impact,contribution,evidence_strength,submitted_at",
          )
          .eq("award_type", type)
          .eq("period_start", period)
          .returns<PeriodReview[]>(),
        client
          .from("period_recognition_results")
          .select("outcome,result_label,public_reason")
          .eq("award_type", type)
          .eq("period_start", period)
          .maybeSingle<PeriodResult>(),
      ]),
    ),
  ]);
  const candidatesResult = combined[0] as QueryResult<Candidate[]>;
  const awards = combined.slice(1) as [
    QueryResult<PeriodNomination[]>,
    QueryResult<PeriodReview[]>,
    QueryResult<PeriodResult>,
  ][];
  const candidates = candidatesResult.data ?? [];
  const periodClosed = recognitionPeriodClosed(cadence, period);
  const ballotTotals = await client.rpc("period_recognition_employee_month_vote_totals", { p_period: period })
    .returns<{ nominee_id: string; vote_count: number }[]>();
  const ballotRows = Array.isArray(ballotTotals.data) ? ballotTotals.data as { nominee_id: string; vote_count: number }[] : [];
  const candidateNames = new Map(candidates.map((candidate) => [candidate.user_id, candidate.display_name]));
  return (
    <DashboardShell role={role} section="insights">
      <section className="eba-recognition" aria-labelledby="recognition-title">
        <RecognitionHeader cadence={cadence} period={period} current={current} />
        <section className="period-recognition" aria-labelledby="period-recognition-heading">
          <header>
            <div>
              <p className="recognition-kicker">Recognition</p>
              <h2 id="period-recognition-heading">Employee of the Month</h2>
            </div>
          </header>
          {!periodClosed && (
            <p className="period-recognition__notice">
              <strong>Period in progress.</strong> This month is open for viewing; nominations and
              reviews become available after the month closes.
            </p>
          )}
          <section className="period-recognition__ballot-totals" aria-labelledby="employee-month-ballot-totals">
            <h3 id="employee-month-ballot-totals">Employee nominations and vote totals</h3>
            {ballotTotals.error ? <p role="status">Employee nomination totals are temporarily unavailable.</p>
              : !ballotRows.length ? <p>No Employee nominations have been submitted for this period.</p>
              : <ul>{ballotRows.map((row) => <li key={row.nominee_id}><span>{candidateNames.get(row.nominee_id) ?? "Former eligible Employee"}</span><strong>{row.vote_count} {row.vote_count === 1 ? "vote" : "votes"}</strong></li>)}</ul>}
          </section>
          <div className="period-recognition__grid">
            {types.map((type, index) => {
              const [nominations, reviews, result] = awards[index];
              return (
                <PeriodAward
                  key={type}
                  type={type}
                  period={period}
                  periodClosed={periodClosed}
                  candidates={candidates}
                  nominations={nominations.data ?? []}
                  reviews={reviews.data ?? []}
                  result={result.data ?? null}
                  role={role}
                  userId={user.id}
                  unavailable={Boolean(nominations.error || reviews.error || result.error)}
                  candidateUnavailable={Boolean(candidatesResult.error)}
                />
              );
            })}
          </div>
        </section>
        <ActivitySection cadence={cadence} period={period} />
        <AwardCriteriaDraft />
        <BestDepartmentPanel client={client} role={role} userId={user.id} />
      </section>
    </DashboardShell>
  );
}

async function EmployeeMonthPublishedResults({ client }: { client: Awaited<ReturnType<typeof requireOverviewAccess>>["client"] }) {
  const { data, error } = await client.from("period_recognition_results")
    .select("period_start,outcome,result_label,public_reason")
    .eq("award_type", "employee_month").not("published_at", "is", null)
    .order("period_start", { ascending: false }).limit(6);
  return <section className="period-recognition__public-results" aria-labelledby="published-employee-month">
    <h2 id="published-employee-month">Employee of the Month · published results</h2>
    {error ? <p role="status">Published results are temporarily unavailable.</p>
      : !data?.length ? <p>No Employee of the Month result published yet.</p>
      : <ul>{data.map((result) => <li key={result.period_start}>
        <strong>{result.period_start} · {result.outcome === "no_award" ? "No award" : result.result_label}</strong>
        <p>{result.public_reason}</p>
      </li>)}</ul>}
  </section>;
}

function AwardCriteriaDraft() {
  return <details className="period-recognition__criteria-draft">
    <summary>Draft measurable Employee of the Month criteria · pending EBA approval</summary>
    <p>Proposal only; not active company policy. Use dated, verifiable records where available. Missing evidence should be marked unavailable, not guessed.</p>
    <ul><li>Punctuality · 20%: scheduled attendance and on-time arrival records.</li>
      <li>Task completion · 30%: assigned work completed, with reopened work shown separately.</li>
      <li>Timely delivery · 25%: due-date performance for work with documented deadlines.</li>
      <li>Quality of work · 25%: documented review, corrections and accepted deliverables.</li></ul>
  </details>;
}

function RecognitionHeader({
  cadence,
  period,
  current,
}: {
  cadence: RecognitionCadence;
  period: string;
  current: string;
}) {
  const mostRecentCompleted = latestCompletedRecognitionPeriod();
  const previous = nextRecognitionPeriod(cadence, period, -1),
    next = nextRecognitionPeriod(cadence, period, 1);
  return (
    <header className="recognition-page-heading">
      <div>
        <p className="recognition-kicker">Insights</p>
        <h1 id="recognition-title">Employee Recognition</h1>
        <p className="recognition-subtitle">
          CEO and Admin nominate and review. CEO or Admin publishes an agreed result.
        </p>
        <nav className="period-recognition__tabs" aria-label="Recognition month">
          <Link
            href={{
              pathname: recognitionPath,
              query: { cadence: "month", period: mostRecentCompleted },
            }}
            aria-current={period === mostRecentCompleted ? "page" : undefined}
          >
            Most recent completed
          </Link>
          <Link
            href={{ pathname: recognitionPath, query: { cadence: "month", period: current } }}
            aria-current={period === current ? "page" : undefined}
          >
            Current month
          </Link>
        </nav>
      </div>
      <nav className="recognition-week" aria-label={`${cadence} navigation`}>
        <Link
          aria-label={`Previous ${cadence}`}
          href={{ pathname: recognitionPath, query: { cadence, period: previous } }}
        >
          ‹
        </Link>
        <div>
          <strong>{recognitionPeriodLabel(cadence, period)}</strong>
          {period === current ? (
            <span>Current period</span>
          ) : (
            <Link href={{ pathname: recognitionPath, query: { cadence, period: current } }}>
              Back to current
            </Link>
          )}
        </div>
        {next <= current ? (
          <Link
            aria-label={`Next ${cadence}`}
            href={{ pathname: recognitionPath, query: { cadence, period: next } }}
          >
            ›
          </Link>
        ) : (
          <span aria-hidden="true" className="recognition-week__disabled">
            ›
          </span>
        )}
      </nav>
    </header>
  );
}

function ActivitySection({ cadence, period }: { cadence: RecognitionCadence; period: string }) {
  return (
    <section className="period-recognition__activity" aria-labelledby="activity-heading">
      <p className="recognition-kicker">
        Activity · {recognitionPeriodLabel(cadence, period)} · Africa/Lagos
      </p>
      <h2 id="activity-heading">Work activity</h2>
      <p>Activity statistics will be available when work tracking is connected.</p>
      <small>
        Historical plan items have free-text owners and no verified contributor IDs or completion
        timestamps. New HOD-authored tasks record verified assignee IDs, assignment times, and
        HOD-reported completion times, but a status change is not independently verified and this
        view does not yet calculate metrics. Submitted plans, uploads, approvals, edits and
        deletions are not completion evidence. Reporting needs an auditable status history and
        defined treatment of reopened or duplicate completions.
      </small>
    </section>
  );
}
