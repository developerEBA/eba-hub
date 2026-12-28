import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { approvalInsertPayload, persistApprovalSubmission, validApprovalDateRange } from '../src/app/dashboard/approvals/submission-persistence.ts';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const id = 'f8eb20ce-3fa8-4dc5-b2df-7c2551c65f22';
const row = (extra = {}) => ({ id, title: 'Leave', request_type: 'leave', department: 'events', requester_id: 'employee-1', requester_name: 'Employee', message: 'Details', external_url: null, start_date: '2026-12-20', end_date: '2026-12-21', attachment_names: ['a.pdf'], ...extra });
const submission = { title: 'Leave', request_type: 'leave', department: 'events', message: 'Details', external_url: null, start_date: '2026-12-20', end_date: '2026-12-21', attachmentNames: ['a.pdf'] };
const file = (name) => new File(['content'], name, { type: 'application/pdf' });

test('insert payload relies on pending default and keeps HOD routing null', () => {
  const hod = approvalInsertPayload(row({ assigned_reviewer_id: null }));
  const employee = approvalInsertPayload(row({ assigned_reviewer_id: 'hod-1' }));
  assert.equal(Object.hasOwn(hod, 'status'), false);
  assert.equal(hod.assigned_reviewer_id, null);
  assert.equal(employee.assigned_reviewer_id, 'hod-1');
  assert.equal(hod.requester_id, 'employee-1');
});

test('date validation rejects missing, reversed, malformed and impossible leave dates', () => {
  assert.equal(validApprovalDateRange('2028-02-29', '2028-03-01'), true);
  assert.equal(validApprovalDateRange('2027-02-29', '2027-03-01'), false);
  assert.equal(validApprovalDateRange('2026-13-01', '2027-01-01'), false);
  assert.equal(validApprovalDateRange('2026-12-21', '2026-12-20'), false);
  assert.equal(validApprovalDateRange(null, '2026-12-21'), false);
});

test('Employee and HOD submissions work with optional files; leave requires a file', async () => {
  for (const scenario of [
    { role: 'Employee', type: 'marketing', reviewer: 'hod-1', files: [] },
    { role: 'Employee', type: 'leave', reviewer: 'hod-1', files: [file('a.pdf')] },
    { role: 'HOD', type: 'graphics', reviewer: null, files: [] },
    { role: 'HOD', type: 'leave', reviewer: null, files: [file('a.pdf')] },
  ]) {
    let inserted = 0;
    const names = scenario.files.length ? ['a.pdf'] : [];
    const currentRow = row({ request_type: scenario.type, attachment_names: names, assigned_reviewer_id: scenario.reviewer });
    const currentSubmission = { ...submission, request_type: scenario.type, attachmentNames: names };
    const result = await persistApprovalSubmission({
      requestId: id, requesterId: `${scenario.role.toLowerCase()}-1`, files: scenario.files, names,
      submission: currentSubmission,
      row: { ...currentRow, requester_id: `${scenario.role.toLowerCase()}-1` },
      persistence: {
        upload: async () => ({ error: null }), remove: async () => ({ error: null }),
        insert: async payload => { inserted++; return { data: { id: payload.id }, error: null }; },
        find: async () => ({ data: null, error: null }),
      },
    });
    assert.deepEqual(result, { ok: true, id, replayed: false });
    assert.equal(inserted, 1);
  }
});

test('failed upload removes only files from this attempt and allows a fresh retry', async () => {
  const removed = [];
  let attempt = 0;
  const persistence = {
    upload: async path => (++attempt === 2 ? { error: { code: '403' } } : (void path, { error: null })),
    remove: async paths => { removed.push(...paths); return { error: null }; },
    insert: async payload => ({ data: { id: payload.id }, error: null }),
    find: async () => ({ data: null, error: null }),
  };
  const failed = await persistApprovalSubmission({ requestId: id, requesterId: 'employee-1', files: [file('one.pdf'), file('two.pdf')], names: ['one.pdf', 'two.pdf'], row: row({ attachment_names: ['one.pdf', 'two.pdf'] }), submission: { ...submission, attachmentNames: ['one.pdf', 'two.pdf'] }, persistence });
  assert.deepEqual(failed, { ok: false, stage: 'upload', code: '403', cleanupCode: undefined });
  assert.deepEqual(removed, [`${id}/one.pdf`]);
  persistence.upload = async () => ({ error: null });
  persistence.insert = async payload => ({ data: { id: payload.id }, error: null });
  const retried = await persistApprovalSubmission({ requestId: id, requesterId: 'employee-1', files: [file('one.pdf'), file('two.pdf')], names: ['one.pdf', 'two.pdf'], row: row({ attachment_names: ['one.pdf', 'two.pdf'] }), submission: { ...submission, attachmentNames: ['one.pdf', 'two.pdf'] }, persistence });
  assert.equal(retried.ok, true);
});

test('failed insert cleans staged files; ambiguous or same-payload saves retain linked files', async () => {
  let removed = 0;
  const persistence = {
    upload: async () => ({ error: null }), remove: async () => { removed++; return { error: null }; },
    insert: async () => ({ data: null, error: { code: '42501' } }),
    find: async () => ({ data: null, error: null }),
  };
  const args = { requestId: id, requesterId: 'employee-1', files: [file('a.pdf')], names: ['a.pdf'], row: row(), submission, persistence };
  assert.deepEqual(await persistApprovalSubmission(args), { ok: false, stage: 'insert', code: '42501', cleanupCode: undefined });
  assert.equal(removed, 1);
  persistence.find = async () => ({ data: { ...row(), id }, error: null });
  assert.deepEqual(await persistApprovalSubmission(args), { ok: true, id, replayed: true });
  assert.equal(removed, 1, 'a replay with a saved row must not delete its attachments');
  persistence.find = async () => { throw new Error('network'); };
  assert.equal((await persistApprovalSubmission(args)).stage, 'replay_check');
  assert.equal(removed, 1, 'uncertain database outcome must preserve staged files');
});

test('retry identity includes exact recipient and routing version',async()=>{
 const {sameApprovalSubmission}=await import('../src/app/dashboard/approvals/submission-idempotency.ts');
 const saved={...row({assigned_reviewer_id:'ceo-1'}),routing_version:1};
 const current={...submission,assigned_reviewer_id:'ceo-1',routing_version:1};
 assert.equal(sameApprovalSubmission(saved,current),true);
 assert.equal(sameApprovalSubmission(saved,{...current,assigned_reviewer_id:'ceo-2'}),false);
 assert.equal(sameApprovalSubmission(saved,{...current,routing_version:0}),false);
});

test('routes use authenticated inserts and server-only upload; storage diagnostic enumerates all policies', async () => {
  const employee = await read('../src/app/dashboard/requests/api/route.ts');
  const hod = await read('../src/app/dashboard/approvals/api/route.ts');
  const policies = await read('../supabase/migrations/20261218000400_hod_overview_scopes.sql');
  const diagnostic = await read('../supabase/checks/approval_submission_preflight.sql');
  assert.match(employee, /requireEmployeeDashboardAccess\(\)/);
  assert.match(hod, /requireHodDashboardAccess\(\)/);
  for (const source of [employee, hod]) {
    assert.match(source, /privateAdmin\(\)/);
    assert.match(source, /client\.from\("approval_requests"\)\.insert/);
    assert.match(source, /stage: result\.stage, code: result\.code/);
    assert.doesNotMatch(source, /status:\s*"pending"/);
  }
  assert.match(hod, /assigned_reviewer_id: assignedReviewer/);
  assert.match(employee, /assigned_reviewer_id: assignedReviewer/);
  for (const source of [employee,hod]) { assert.match(source,/approval_reviewers/); assert.match(source,/routing_version: 1/); }
  assert.match(policies, /HODs submit requests for themselves[\s\S]*?assigned_reviewer_id is null/);
  assert.match(diagnostic, /from pg_policies where schemaname='storage' and tablename='objects'/);
  assert.match(diagnostic, /has_column_privilege\('authenticated','public\.approval_requests','status','INSERT'\)/);
});

test('conflicting exact recipient retry never removes a winning request attachment',async()=>{
  const saved={...row({assigned_reviewer_id:'first-approver',attachment_names:['a.pdf']}),id,routing_version:1};
  const removed=[];
  const p={upload:async()=>({error:null}),remove:async paths=>{removed.push(...paths);return {error:null}},insert:async()=>({data:null,error:{code:'23505'}}),find:async()=>({data:saved,error:null})};
  const args={requestId:id,requesterId:'employee-1',files:[file('a.pdf'),file('new.pdf')],names:['a.pdf','new.pdf'],row:row({assigned_reviewer_id:'second-approver'}),submission:{...submission,assigned_reviewer_id:'second-approver',routing_version:1,attachmentNames:['a.pdf','new.pdf']},persistence:p};
  assert.equal((await persistApprovalSubmission(args)).ok,false);
  assert.deepEqual(removed,[`${id}/new.pdf`]);
  p.insert=async()=>{throw Error('connection lost')};p.find=async()=>({data:null,error:null});
  assert.equal((await persistApprovalSubmission(args)).stage,'replay_check');
  assert.deepEqual(removed,[`${id}/new.pdf`]);
});
