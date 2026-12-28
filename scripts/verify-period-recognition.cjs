/* eslint-disable @typescript-eslint/no-require-imports*/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
function source(relative) { return fs.readFileSync(path.join(root, relative), 'utf8'); }
function load(relative, mocks = {}) {
  const filename = path.join(root, relative);
  const js = ts.transpileModule(source(relative), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${js}\n})`, { console, Date, Intl, URL, FormData, Response, Request })(name => {
    if (Object.hasOwn(mocks, name)) return mocks[name];
    if (name.startsWith('.')) return require(path.resolve(path.dirname(filename), name));
    return require(name);
  }, mod, mod.exports);
  return mod.exports;
}

test('Lagos period boundaries and calendar validation use monthly starts only', () => {
  const periods = load('src/app/dashboard/insights/periods.ts');
  assert.equal(periods.recognitionPeriodStart('month', new Date('2026-11-30T23:30:00Z')), '2026-12-01');
  assert.equal(periods.isRecognitionPeriod('month', '2026-02-01'), true);
  assert.equal(periods.isRecognitionPeriod('month', '2026-02-02'), false);
  assert.equal(periods.nextRecognitionPeriod('month', '2026-01-01', 1), '2026-02-01');
  assert.equal(periods.recognitionPeriodClosed('month', '2026-10-01', new Date('2026-11-01T00:30:00Z')), true);
  assert.equal(periods.recognitionPeriodClosed('month', '2026-11-01', new Date('2026-11-01T00:30:00Z')), false);
  assert.equal(periods.latestCompletedRecognitionPeriod(new Date('2026-11-22T23:30:00Z')), '2026-10-01');
});

test('period status labels distinguish open, empty, pending reviews, agreement and publication', () => {
  const { getAwardDecision, getPeriodRecognitionStatus } = load('src/app/dashboard/insights/award-decision.ts');
  const status=(periodClosed,nominationsCount,reviews,result=null)=>getPeriodRecognitionStatus({periodClosed,nominationsCount,reviews,result,decision:getAwardDecision(
    reviews.find((review)=>review.reviewer_role==='ceo')?{nomineeId:reviews.find((review)=>review.reviewer_role==='ceo').nomination_id}:undefined,
    reviews.find((review)=>review.reviewer_role==='admin')?{nomineeId:reviews.find((review)=>review.reviewer_role==='admin').nomination_id}:undefined,
  )});
  assert.equal(status(false,0,[]),'Period in progress');
  assert.equal(status(true,0,[]),'No nominations yet');
  assert.equal(status(true,2,[]),'Awaiting CEO and Admin reviews');
  assert.equal(status(true,2,[{reviewer_role:'ceo',nomination_id:'a'}]),'Awaiting Admin review');
  assert.equal(status(true,2,[{reviewer_role:'admin',nomination_id:'a'}]),'Awaiting CEO review');
  assert.equal(status(true,2,[{reviewer_role:'ceo',nomination_id:'a'},{reviewer_role:'admin',nomination_id:'b'}]),'Reviewers disagree');
  assert.equal(status(true,2,[{reviewer_role:'ceo',nomination_id:'a'},{reviewer_role:'admin',nomination_id:'a'}]),'Agreed · awaiting publication');
  assert.equal(status(true,0,[{reviewer_role:'ceo',nomination_id:null},{reviewer_role:'admin',nomination_id:null}]),'No award agreed · awaiting publication');
  assert.equal(status(true,1,[],{outcome:'winner'}),'Winner announced');
  assert.equal(status(true,0,[],{outcome:'no_award'}),'No award');
  assert.doesNotMatch(source('src/app/dashboard/insights/period-award.tsx'),/"In review"/);
});

test('Recognition has three role-aware views, a monthly selector and branded responsive surfaces', () => {
  const page=source('src/app/dashboard/insights/page.tsx'), sections=source('src/app/dashboard/insights/recognition-sections.tsx'), monthSelector=source('src/app/dashboard/insights/recognition-month-selector.tsx'), dashboardCss=source('src/app/dashboard/dashboard.css'), insightsCss=source('src/app/dashboard/insights/insights.css');
  assert.match(page,/const current = recognitionPeriodStart\("month"\)/);
  for (const label of ['Employee of the Month','Best Department','Past Winners']) assert.ok(sections.includes(label),`recognition navigation contains ${label}`);
  assert.match(page,/query\.view/); assert.match(monthSelector,/router\.push/);
  assert.match(sections,/name="year"/); assert.match(sections,/name="month"/); assert.match(sections,/name="award"/);
  assert.match(page,/view === "department"/); assert.match(page,/view === "history"/);
  for (const state of [':link',':visited',':hover',':focus-visible',':active','[aria-current="page"]']) assert.ok(dashboardCss.includes(`.eba-dashboard__sidebar nav a${state}`),`sidebar has explicit ${state} styling`);
  assert.match(insightsCss,/\.eba-dashboard-galaxy\s*\{\s*display:\s*none/);
  assert.match(insightsCss,/background:\s*#f7f8f2/);
  assert.match(insightsCss,/\.recognition-nav a\[aria-current="page"\][\s\S]*?background:\s*var\(--eba-theme-accent\)/);
  assert.match(insightsCss,/\.recognition-summary\s*\{[\s\S]*?grid-template-columns:\s*repeat\(3/);
  assert.match(insightsCss,/@media \(max-width: 48rem\)/);
});

test('agreement fixtures cover independent decisions, disagreement and explicit no-award', () => {
  const { getAwardDecision } = load('src/app/dashboard/insights/award-decision.ts');
  assert.equal(getAwardDecision(undefined, undefined).status, 'awaiting_reviews');
  assert.equal(getAwardDecision({ nomineeId: 'one' }, { nomineeId: 'two' }).status, 'needs_agreement');
  assert.equal(getAwardDecision({ nomineeId: null }, { nomineeId: null }).status, 'no_award');
  assert.deepEqual(JSON.parse(JSON.stringify(getAwardDecision({ nomineeId: 'same' }, { nomineeId: 'same' }))), { status: 'ready_to_publish', nomineeId: 'same' });
});

test('actual period actions allow CEO and Admin to nominate and publish agreed results', async () => {
  let role = 'Admin'; const calls = [];
  const client = { rpc: async (name, args) => { calls.push({ name, args }); return { data: true, error: null }; } };
  const loaded = load('src/app/dashboard/insights/period-actions.ts', {
    '../access': { requireDashboardAccess: async () => ({ client, role }) },
    'next/cache': { revalidatePath() {} },
    'next/navigation': { redirect(url) { throw Object.assign(new Error(url), { location: url }); } },
    './periods': load('src/app/dashboard/insights/periods.ts'), './recognition': { recognitionPath: '/dashboard/insights' },
  });
  const nomination = new FormData();
  for (const [k,v] of Object.entries({award_type:'employee_month',period_start:'2026-10-01',evidence_date:'2026-10-15',what_they_did:'Delivered a documented change',collaboration:'Worked with peers',who_benefited:'Client team',what_changed:'Reduced handoffs',evidence_url:'https://evidence.example/item'})) nomination.set(k,v);
  nomination.append('contributor_ids','10000000-0000-4000-8000-000000000001');
  await assert.rejects(() => loaded.submitPeriodNomination(null,nomination), error => error.location === '/dashboard/insights?cadence=month&period=2026-10-01');
  assert.equal(calls[0].name,'period_recognition_nominate'); assert.equal(calls[0].args.p_evidence_date,'2026-10-15');
  role='CEO'; await assert.rejects(() => loaded.submitPeriodNomination(null,nomination), error => error.location === '/dashboard/insights?cadence=month&period=2026-10-01');
  assert.equal(calls[1].name,'period_recognition_nominate','CEO nomination reaches the same protected RPC');
  const invalidEvidenceDate = new FormData(); for (const [k,v] of nomination.entries()) invalidEvidenceDate.append(k,k==='evidence_date'?'2026-11-01':v);
  assert.match(await loaded.submitPeriodNomination(null,invalidEvidenceDate),/evidence date|active staff/i);
  assert.equal(calls.length,2,'out-of-period evidence never reaches RPC');
  const publishForm = new FormData(); for (const [k,v] of Object.entries({ award_type:'employee_month',period_start:'2026-10-01',nomination_id:'no-award',reason:'Evidence did not support an award.',confirmed:'yes' })) publishForm.set(k,v);
  role='Admin';
  await assert.rejects(() => loaded.publishPeriodRecognition(null,publishForm), error => error.location === '/dashboard/insights?cadence=month&period=2026-10-01&result=published');
  assert.equal(calls[2].name,'period_recognition_publish','Admin reaches the publication RPC after the agreed workflow');
  assert.equal(calls[2].args.p_nomination_id,null,'no-award outcome is preserved');
  role = 'CEO';
  await assert.rejects(() => loaded.publishPeriodRecognition(null,publishForm), error => error.location === '/dashboard/insights?cadence=month&period=2026-10-01&result=published');
  assert.equal(calls[3].name,'period_recognition_publish','CEO reaches the same guarded publication RPC');
  assert.equal(calls.length,4);
});

test('actual weekly actions allow executive evidence nominations and CEO-only winner/no-award publication', async () => {
  let role = 'Admin'; const calls = [];
  const client = { rpc: async (name,args) => { calls.push({name,args}); return {data:true,error:null}; } };
  const loaded = load('src/app/dashboard/insights/actions.ts', {
    '../access': { requireDashboardAccess: async () => ({client,role}) },
    'next/cache': { revalidatePath() {} },
    'next/navigation': { redirect(url) { throw Object.assign(new Error(url),{location:url}); } },
    './recognition': { currentRecognitionWeek: ()=>'2026-11-16', isMonday: value=>value==='2026-11-16', loadRecognition:async()=>({data:null,error:null}), recognitionPath:'/dashboard/insights' },
  });
  const nomination = new FormData();
  for (const [key,value] of Object.entries({week:'2026-11-16',nominee:'10000000-0000-4000-8000-000000000001',evidence_date:'2026-11-17',what_they_did:'Delivered a reviewed change',who_benefited:'The team',what_changed:'Reduced rework',evidence_url:'https://evidence.example/week'})) nomination.set(key,value);
  await assert.rejects(()=>loaded.submitWeeklyNomination(null,nomination),error=>error.location==='/dashboard/insights?week=2026-11-16');
  assert.equal(calls[0].name,'submit_weekly_recognition_nomination');
  const badDate = new FormData(); for (const [key,value] of nomination.entries()) badDate.set(key,key==='evidence_date'?'2026-11-23':value);
  assert.match(await loaded.submitWeeklyNomination(null,badDate),/date inside this week/i); assert.equal(calls.length,1);
  const publish = new FormData(); for (const [key,value] of Object.entries({week:'2026-11-16',winner:'no-award',reason:'The evidence did not support an award.',confirmed:'yes'})) publish.set(key,value);
  assert.equal(await loaded.publishRecognition(null,publish),'Only an active CEO can publish a recognition result.'); assert.equal(calls.length,1);
  role='CEO'; await assert.rejects(()=>loaded.publishRecognition(null,publish),error=>error.location==='/dashboard/insights?week=2026-11-16');
  assert.equal(calls[1].name,'publish_weekly_recognition'); assert.equal(calls[1].args.p_winner_id,null);
});

test('forward SQL protects executive nominations and CEO-only publication for weekly and period awards', () => {
  const sql = source('supabase/migrations/20261121130000_period_recognition.sql');
  for (const pattern of [
    /create table public\.period_recognition_nominations/,
    /create table public\.period_recognition_reviews/,
    /create table public\.period_recognition_results/,
    /hub_is_active\(\)/,
    /reviewer_id = \(select auth\.uid\(\)\) or eba_private\.period_recognition_both_reviews/,
    /pg_advisory_xact_lock\(hashtextextended\(p_award_type\|\|p_period_start::text,0\)\)/,
    /on conflict\(award_type,period_start\) do nothing/,
    /on conflict\(award_type,period_start,reviewer_role\) do update[\s\S]*?existing\.reviewer_id=caller/,
    /teamwork_%' and cardinality\(p_contributor_ids\)<2/,
    /p_award_type like 'employee_%' and cardinality\(p_contributor_ids\)<>1/,
    /lower\(u\.email\) ~ '\^\[\^@\]\+@enibrand\[\.\]com\$'/,
    /p_evidence_url is null or p_evidence_url !~ '\^https:\/\//,
    /a\.nomination_id is distinct from b\.nomination_id/,
    /result_kind:='no_award'/,
    /date_trunc\('month', \(now\(\) at time zone 'Africa\/Lagos'\)\)/,
    /p_evidence_date<p_period_start or p_evidence_date>=period_end/,
  ]) assert.match(sql,pattern);
  const forward = source('supabase/migrations/20261121150000_recognition_ceo_publication.sql');
  assert.match(forward,/add column outcome text not null default 'winner'/);
  assert.match(forward,/submit_weekly_recognition_nomination/);
  assert.match(forward,/Only an active CEO can publish recognition/g);
  assert.match(forward,/values\(p_week_start,null,'No award',clean_reason,caller,'no_award'\)/);
  assert.match(forward,/period_recognition_publish/);
  assert.doesNotMatch(forward,/recognition_admin\(\)/);
  assert.match(source('supabase/migrations/20261106001000_recognition_evidence_reviews.sql'),/submit_weekly_recognition_review/);
  assert.match(source('src/app/dashboard/insights/period-actions.ts'),/evidenceDate < target\.period\s*\|\|\s*evidenceDate >= recognitionPeriodEnd/);
  assert.match(source('src/app/dashboard/insights/actions.ts'),/submit_weekly_recognition_review/);
  assert.match(source('src/app/dashboard/insights/actions.ts'),/publish_weekly_recognition/);
  const insights = source('src/app/dashboard/insights/page.tsx');
  assert.doesNotMatch(insights,/weekly_recognition_nominations|weekly_recognition_reviews/);
  assert.match(insights,/view === "history"/);
  assert.match(insights,/from\("best_department_results"\)/);
  assert.match(source('src/app/dashboard/insights/recognition-sections.tsx'),/Published results/);
  assert.match(source('supabase/checks/period_recognition_preflight.sql'),/to_regclass/);
  const diagnostic = source('supabase/checks/period_recognition_verification.sql');
  assert.match(diagnostic,/to_regprocedure/); assert.match(diagnostic,/procedure_oid/); assert.match(diagnostic,/relation_oid/);
  assert.doesNotMatch(diagnostic,/\bas oid\b/i,'catalog identifiers use explicit aliases');
  assert.match(diagnostic,/pg_get_functiondef\(procedure_oid::(?:pg_catalog\.)?oid\)/);
  const correction = source('supabase/migrations/20261121140000_period_recognition_ceo_nominations.sql');
  const nominationFunction = correction.slice(correction.indexOf('create or replace function public.period_recognition_nominate'), correction.indexOf('\ncommit;'));
  assert.match(nominationFunction,/perform pg_advisory_xact_lock[\s\S]*?if not eba_private\.hub_is_active\(\)/);
  assert.doesNotMatch(nominationFunction,/recognition_admin\(\)/,'nominations remain CEO/Admin');
  assert.match(correction,/create or replace function public\.period_recognition_nominate/);
  assert.match(source('supabase/checks/period_recognition_verification.sql'),/role_gates/);
  const scope = source('supabase/migrations/20261122120000_monthly_recognition_scope.sql');
  assert.match(scope,/employee_month','teamwork_month','most_improved_month/);
  assert.match(scope,/before_date < after_date/);
  assert.match(scope,/p_after_date>=period_end/);
  assert.match(scope,/m\.role='ceo'/);
  assert.match(scope,/pg_advisory_xact_lock/g);
  const workflowFixture=source('supabase/tests/monthly_recognition_workflow.sql');
  assert.match(workflowFixture,/public\.period_recognition_nominate\('employee_month'/);
  assert.match(workflowFixture,/public\.period_recognition_nominate\('teamwork_month'/);
  assert.match(workflowFixture,/public\.period_recognition_nominate\('most_improved_month'/);
  assert.match(workflowFixture,/Admin saw the CEO review before submitting/);
  assert.match(workflowFixture,/Disagreement allowed publication/);
  assert.match(workflowFixture,/Admin direct no-award RPC/);
  assert.match(workflowFixture,/Repeated employee publication created a result/);
  assert.match(workflowFixture,/Admin could not publish agreed no-award/);
  assert.match(workflowFixture,/CEO repeated publication created a result/);
  assert.match(workflowFixture,/Retired category accepted a nomination/);
});

test('historical PostgreSQL regression for retired three-award workflow (legacy-only database)', {
  skip: !process.env.PERIOD_RECOGNITION_LEGACY_TEST_DATABASE_URL || spawnSync('psql',['--version'],{encoding:'utf8'}).status !== 0,
}, () => {
  const databaseUrl = new URL(process.env.PERIOD_RECOGNITION_LEGACY_TEST_DATABASE_URL);
  assert.ok(['localhost','127.0.0.1','::1'].includes(databaseUrl.hostname), 'database test URL must point to loopback only');
  assert.equal(databaseUrl.port,'54322','use the isolated local Supabase database port');
  // Explicit historical fixture; never point this at the current schema.
  const sqlFile = path.join(root,'supabase/tests/monthly_recognition_workflow.sql');
  const result = spawnSync('psql',[process.env.PERIOD_RECOGNITION_LEGACY_TEST_DATABASE_URL,'-X','-v','ON_ERROR_STOP=1','-f',sqlFile],{encoding:'utf8',timeout:30000});
  assert.equal(result.status,0,`PostgreSQL integration failed: ${result.stderr || result.stdout}`);
});

test('isolated PostgreSQL integration executes the validated Most Improved CHECK when a local test database is configured', {
  skip: !process.env.PERIOD_RECOGNITION_TEST_DATABASE_URL || spawnSync('psql',['--version'],{encoding:'utf8'}).status !== 0,
}, () => {
  const databaseUrl = new URL(process.env.PERIOD_RECOGNITION_TEST_DATABASE_URL);
  assert.ok(['localhost','127.0.0.1','::1'].includes(databaseUrl.hostname), 'database test URL must point to loopback only');
  assert.equal(databaseUrl.port,'54322','use the isolated local Supabase database port');
  const sqlFile = path.join(root,'supabase/tests/most_improved_evidence_constraint.sql');
  const result = spawnSync('psql',[process.env.PERIOD_RECOGNITION_TEST_DATABASE_URL,'-X','-v','ON_ERROR_STOP=1','-f',sqlFile],{encoding:'utf8',timeout:30000});
  assert.equal(result.status,0,`Most Improved CHECK integration failed: ${result.stderr || result.stdout}`);
  for (const label of ['missing before_date','missing after_date','missing before_evidence','missing after_evidence','blank before_evidence','blank after_evidence','reversed dates','valid in-month']) {
    assert.ok((result.stdout+result.stderr).includes(label),`database test output should include ${label}`);
  }
});

test('Recognition keeps unavailable activity summaries concise', () => {
  const sql = source('supabase/migrations/20261106000100_department_plans.sql');
  const page = source('src/app/dashboard/insights/page.tsx');
  assert.match(sql,/owner text not null/); assert.doesNotMatch(sql,/completed_at|completed_by|contributor_id/);
  assert.match(page,/Work activity summaries aren’t available yet/);
  assert.doesNotMatch(page,/Historical plan items have free-text owners/);
});

test('Overview and active recognition workflow show only Employee of the Month', () => {
  const page=source('src/app/dashboard/page.tsx'), helper=source('src/app/dashboard/insights/recognition.ts'), overview=source('src/app/dashboard/overview-recognition.tsx');
  assert.ok(overview.includes('Employee of the Month'));
  assert.doesNotMatch(overview,/teamwork_month|most_improved_month|Best Teamwork|Most Improved Employee/);
  for (const label of ['Employee of the Week','Employee of the Year','Best Teamwork · Year']) assert.ok(!page.includes(label));
  assert.match(helper,/from\("period_recognition_results"\)/);
  assert.doesNotMatch(helper,/teamwork_month|most_improved_month/);
  assert.match(page,/\.eq\("award_type", awardType\)[\s\S]*?\.not\("published_at", "is", null\)[\s\S]*?\.order\("period_start", \{ ascending: false \}\)[\s\S]*?\.limit\(1\)/,'Overview loads only the latest published EOM result');
  assert.doesNotMatch(page,/from\("period_recognition_nominations"\)|from\("period_recognition_reviews"\)|weekly_recognition_reviews/);
  assert.match(source('src/app/dashboard/insights/recognition-sections.tsx'),/No award published for this month/); assert.match(overview,/No result published yet/);
  assert.match(overview,/overview-recognition--employee-month/);
  assert.doesNotMatch(page,/EmployeeMonthVoteCard|Employee of the Month nominations|Voting is not available yet/);
  const insightPage=source('src/app/dashboard/insights/page.tsx');
  assert.match(insightPage,/management \? client\.from\("period_recognition_nominations"\)/);
  assert.match(insightPage,/management \? client\.rpc\("period_recognition_employee_month_vote_totals"/);
  assert.match(insightPage,/period === current \? <EmployeeMonthVoteCard \/>/);
  assert.match(insightPage,/PublishedWinner result=\{result\}/);
  assert.match(source('src/app/dashboard/insights/employee-month-vote-card.tsx'),/role="radiogroup"/);
  assert.doesNotMatch(page,/Choose Winner/,'Overview recognition stays view-only');
  assert.match(page,/period_recognition_winner_profiles/);
  assert.match(source('supabase/migrations/20261122130000_recognition_winner_profiles.sql'),/create or replace function public\.period_recognition_winner_profiles/);
  assert.match(source('supabase/migrations/20261122130000_recognition_winner_profiles.sql'),/eba_private\.hub_is_active\(\)/);
  assert.match(source('supabase/migrations/20261122130000_recognition_winner_profiles.sql'),/r\.outcome='winner'/);
  const archive=source('src/app/dashboard/insights/page.tsx');
  assert.match(archive,/requireOverviewAccess\(\)/);
  assert.match(source('src/app/dashboard/navigation.tsx'),/"overview", "announcements", "projects", "approvals", "connect", "clients", "insights"/);
  assert.match(archive,/view === "history"[\s\S]*?\.eq\("award_type", "employee_month"\)/);
  assert.match(archive,/from\("best_department_results"\)/);
  assert.doesNotMatch(archive,/weekly_recognition|employee_year|teamwork_year|teamwork_month/);
});

test('active awards are Employee of the Month and Best Department with published cross-role results', () => {
  const actions=source('src/app/dashboard/insights/period-actions.ts');
  const award=source('src/app/dashboard/insights/period-award.tsx');
  const page=source('src/app/dashboard/insights/page.tsx');
  const workflow=source('src/app/dashboard/insights/best-department-workflow.tsx');
  const migration=source('supabase/migrations/20261218001500_recognition_awards.sql');
  assert.match(actions,/type AwardType = "employee_month"/);
  assert.doesNotMatch(actions,/teamwork_month|most_improved_month/);
  assert.doesNotMatch(award,/Best Teamwork|Most Improved Employee|teamwork_month|most_improved_month/);
  assert.match(migration,/check \(award_type='employee_month'\) not valid/);
  assert.match(migration,/add constraint period_recognition_review_active_award_only check \(award_type='employee_month'\) not valid/);
  assert.match(migration,/add constraint period_recognition_result_active_award_only check \(award_type='employee_month'\) not valid/);
  assert.doesNotMatch(migration,/delete from public\.period_recognition_/i);
  assert.match(page,/PeriodAward type="employee_month"/);
  assert.match(page,/view === "department"/);
  assert.match(page,/Award criteria/); assert.match(page,/Pending Approval/);
  assert.match(workflow,/pending EBA approval/);
  assert.match(workflow,/do not calculate or select a winner/);
  assert.match(workflow,/Published results and previous winners/);
});

test('quarterly Best Department evidence is scoped to management and publication requires bilateral selection', () => {
  const migration=source('supabase/migrations/20261218001500_recognition_awards.sql');
  const preflight=source('supabase/checks/recognition_awards_preflight.sql');
  const verification=source('supabase/checks/recognition_awards_verification.sql');
  const regression=source('supabase/tests/recognition_awards.sql');
  const historicalFixture=source('supabase/tests/recognition_awards_legacy_fixture.sql');
  assert.match(migration,/public\.best_department_nominate/);
  assert.match(migration,/public\.best_department_review/);
  assert.match(migration,/public\.best_department_select/);
  assert.match(migration,/public\.best_department_publish/);
  assert.match(migration,/Africa\/Lagos/);
  assert.match(migration,/reviewer_role in \('ceo','admin'\)/);
  assert.match(migration,/qual|using\(eba_private\.best_department_management\(\)\)/);
  assert.ok(migration.indexOf('create table public.best_department_reviews') < migration.indexOf('create function eba_private.best_department_review_pair'),
    'review_pair SQL function must be created after its referenced table');
  assert.match(migration,/create function public\.best_department_selection_status\(p_quarter_start date\)/);
  assert.match(migration,/v\.vote_count\*2>t\.ceo_count/);
  assert.match(migration,/v\.vote_count\*2>t\.admin_count/);
  assert.match(migration,/choice\.ceo_choice is not distinct from choice\.admin_choice/);
  assert.match(migration,/primary key\(quarter_start,reviewer_id\)[\s\S]*?department text/);
  assert.match(migration,/best_department_results \([\s\S]*?department text[\s\S]*?outcome text/);
  assert.match(migration,/exists\(select 1 from public\.best_department_results r where r\.quarter_start=p_quarter_start\) then return false/);
  assert.doesNotMatch(verification,/historical_awards_retained',true/);
  assert.match(migration,/recognition_legacy_award_snapshot/);
  assert.match(verification,/historical_monthly_awards_unchanged/);
  assert.match(preflight,/begin transaction read only/);
  for (const rpc of ['period_recognition_employee_month_candidates','period_recognition_employee_month_submitted','period_recognition_employee_month_vote','period_recognition_employee_month_vote_totals','period_recognition_winner_profiles']) assert.ok(preflight.includes(rpc));
  assert.match(preflight,/targets_absent/);
  assert.match(verification,/begin transaction read only/);
  assert.match(verification,/evidence_private/);
  assert.match(verification,/published_results_are_member_scoped/);
  assert.match(regression,/award-admin-a[\s\S]*?award-admin-b[\s\S]*?award-admin-c/);
  assert.match(regression,/award-ceo-b/);
  assert.match(regression,/multiple nominations for a department were not retained/);
  assert.match(regression,/role-majority disagreement was not detected/);
  assert.match(regression,/Employee accessed restricted award evidence/);
  assert.match(regression,/historical monthly award rows differ from their pre-migration snapshot/);
  assert.match(historicalFixture,/teamwork_month/);
});

test('Clients remains an authorized internal reference area without active Portal controls', () => {
  const navigation=source('src/app/dashboard/navigation.tsx');
  const workspace=source('src/app/dashboard/clients/client-workspace.tsx');
  const actions=source('src/app/dashboard/clients/actions.ts');
  const proxy=source('src/proxy.ts');
  assert.match(navigation,/key: "clients", label: "Clients"/);
  assert.match(navigation,/"clients".*"insights"/);
  assert.doesNotMatch(workspace,/ClientPortalManagement/);
  assert.doesNotMatch(workspace,/Shared Work|External Portal disabled|Revoke invitation/);
  assert.match(workspace,/ClientReferenceAccess/);
  assert.match(workspace,/brand_instructions|servicing_notes/);
  assert.match(actions,/role !== "CEO" && role !== "Admin"/);
  assert.match(actions,/uploadClientAsset/);
  assert.match(proxy,/pathname\.startsWith\("\/client\/"\)/);
  assert.match(proxy,/status: 404/);
});

test('winner profile RPC gates Employee and HOD access on publication while preserving management access', () => {
  const migration=source('supabase/migrations/20261217001100_employee_month_result_visibility.sql');
  const guard=migration.slice(migration.indexOf('do $$ begin'),migration.indexOf('end $$;'));
  const winner=migration.slice(migration.indexOf('create or replace function public.period_recognition_winner_profiles'),migration.indexOf('revoke all on function public.period_recognition_winner_profiles'));
  const fixture=source('supabase/tests/monthly_recognition_workflow.sql');
  assert.match(guard,/to_regclass\('public\.period_recognition_reviews'\)/);
  assert.match(guard,/to_regprocedure\('eba_private\.period_recognition_both_reviews\(text,date\)'\)/);
  assert.match(winner,/eba_private\.period_recognition_management_member\(\)\s+or \(r\.published_at is not null and \(eba_private\.employee_recognition_member\(\)\s+or eba_private\.hod_dashboard_member/);
  assert.match(fixture,/Employee retrieved unpublished winner profiles/);
  assert.match(fixture,/HOD retrieved unpublished winner profiles/);
  assert.match(fixture,/CEO lost access to unpublished winner profiles/);
  assert.match(fixture,/Admin lost access to unpublished winner profiles/);
  assert.match(fixture,/Employee could not retrieve a published winner/);
  assert.match(fixture,/HOD could not retrieve a published winner/);
});

test('Employee Month ballots stay private while HODs nominate any active verified Employee and CEO/Admin publish', () => {
  const sql=source('supabase/migrations/20261218000600_employee_month_voting_scope.sql');
  assert.match(sql,/period_recognition_hod_employee_month_candidates/);
  assert.match(sql,/m\.role='staff' and m\.status='active'[\s\S]*u\.email_confirmed_at is not null/);
  assert.doesNotMatch(sql,/voter_dept|candidate_dept/);
  assert.match(sql,/on conflict\(period_start,voter_id\) do nothing/);
  const ballots=source('supabase/migrations/20261217001200_employee_month_ballots.sql');
  assert.match(ballots,/primary key\(period_start,voter_id\)/);
  assert.match(ballots,/revoke all on public\.period_employee_month_ballots from authenticated/);
  assert.doesNotMatch(ballots,/grant select on public\.period_employee_month_ballots to authenticated/);
  assert.doesNotMatch(ballots,/create policy "Active CEO and Admin read Employee Month ballots"/);
  assert.match(ballots,/grant all on public\.period_employee_month_ballots to service_role/);
  assert.match(ballots,/create or replace function public\.period_recognition_employee_month_submitted\(\)[\s\S]*?security definer/);
  assert.match(ballots,/create or replace function public\.period_recognition_employee_month_vote\(p_nominee uuid\)[\s\S]*?security definer/);
  assert.match(ballots,/period_recognition_employee_month_vote_totals[\s\S]*if not eba_private[.]period_recognition_management_member[()][\s\S]*return query select b[.]nominee_id,count/);
  const ballotCheck=source('supabase/checks/employee_month_ballots_verification.sql');
  assert.match(ballotCheck,/authenticated_cannot_read_individual_ballots/);
  assert.match(ballotCheck,/service_role_can_read_ballots/);
  assert.match(ballotCheck,/totals_require_management_gate/);
  const ballotRegression=source('supabase/tests/employee_month_ballot_privacy.sql');
  assert.match(ballotRegression,/Employee selected individual ballots/);
  assert.match(ballotRegression,/CEO could not obtain the authorized aggregate total/);
  assert.match(ballotRegression,/Admin could not obtain the authorized aggregate total/);
  assert.match(ballotRegression,/Employee obtained management-only aggregate totals/);
  assert.match(sql,/drop policy if exists "Active CEO and Admin read Employee Month ballots"/);
  assert.match(sql,/revoke select on public\.period_employee_month_ballots from public,anon,authenticated/);
  assert.doesNotMatch(sql,/pg_get_functiondef\('public\.period_recognition_publish/,'voting-scope migration must not rewrite publication permissions');
  assert.match(source('supabase/migrations/20261217001300_employee_month_admin_publication.sql'),/m\.role in \(''ceo'',''admin''\) and m\.status=''active''/);
  assert.doesNotMatch(sql,/updated:=regexp_replace[\s\S]*period_recognition_publish/);
  const employeeScope=source('supabase/migrations/20261217001200_employee_month_ballots.sql');
  assert.match(employeeScope,/where eba_private\.employee_recognition_member\(\) and m\.role='staff' and m\.status='active'/);
  assert.match(employeeScope,/m\.user_id=p_nominee and m\.role='staff' and m\.status='active'/);
  assert.doesNotMatch(employeeScope.match(/period_recognition_employee_month_candidates[\s\S]*?\$\$;/)?.[0]??'',/staff_department_assignments/);
  assert.doesNotMatch(employeeScope.match(/period_recognition_employee_month_vote\(p_nominee uuid\)[\s\S]*?\$\$;/)?.[0]??'',/staff_department_assignments/);
  const verify=source('supabase/checks/employee_month_voting_scope_verification.sql');
  assert.match(verify,/Employee candidates and vote validation span all active verified Employees/);
  assert.match(verify,/Active assigned HODs can nominate eligible Employees across departments/);
  assert.match(verify,/Ballots remain private and one nomination per voter\/period is enforced/);
  const ballot=source('src/app/dashboard/insights/employee-month-vote-card.tsx');
  assert.match(ballot,/type="search"/); assert.match(ballot,/Confirm your nomination of/);
  assert.match(source('src/app/dashboard/insights/period-award.tsx'),/role === "CEO" \|\| role === "Admin"\) && publishId/);
  assert.match(source('src/app/dashboard/insights/period-actions.ts'),/role !== "CEO" && role !== "Admin"/);
  assert.match(source('src/app/dashboard/insights/period-actions.ts'),/Only an active CEO or Admin can publish/);
  assert.match(source('src/app/dashboard/insights/employee-month-vote-card.tsx'),/Choose one eligible Employee for/);
  assert.match(source('src/app/dashboard/insights/period-award.tsx'),/className="recognition-review-dialog"/);
  assert.match(source('src/app/dashboard/insights/best-department-workflow.tsx'),/className="recognition-review-dialog"/);
});

test('Most Improved repair explicitly rejects nullable evidence and preserves monthly records', () => {
  const repair=source('supabase/migrations/20261122140000_most_improved_evidence_constraint_repair.sql');
  assert.match(repair,/period_recognition_improvement_evidence_check/);
  for(const column of ['before_date','after_date','before_evidence','after_evidence']) assert.match(repair,new RegExp(`${column} is not null`,'i'));
  assert.match(repair,/before_date < after_date/);
  assert.match(repair,/before_date >= period_start/); assert.match(repair,/before_date < \(period_start \+ interval '1 month'\)/);
  assert.match(repair,/after_date >= period_start/); assert.match(repair,/after_date < \(period_start \+ interval '1 month'\)/);
  assert.match(repair,/not valid[\s\S]*validate constraint period_recognition_improvement_evidence_check/i);
  assert.match(repair,/Aggregate counts only/); assert.doesNotMatch(repair,/delete from|update public\.period_recognition_nominations/i);
  const diagnostic=source('supabase/checks/period_recognition_verification.sql');
  assert.match(diagnostic,/conname='period_recognition_improvement_evidence_check'[\s\S]*convalidated/);
  const preflight=source('supabase/checks/most_improved_evidence_preflight.sql');
  assert.match(preflight,/query_to_xml/); assert.match(preflight,/invalid_rows/);
  assert.doesNotMatch(preflight,/insert\s+into|update\s+public|delete\s+from/i);
});

test('combined dashboard diagnostic includes monthly recognition schema without write operations', () => {
  const diagnostic=source('supabase/checks/dashboard_readonly_diagnostic.sql');
  for (const table of ['period_recognition_nominations','period_recognition_reviews','period_recognition_results']) assert.ok(diagnostic.includes(table));
  assert.match(diagnostic,/begin transaction read only/); assert.match(diagnostic,/rollback/);
  assert.doesNotMatch(diagnostic,/insert\s+into|update\s+public|delete\s+from/i);
});
