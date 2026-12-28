-- Cover the new reviewer foreign key before feedback rows start growing.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';
create index approval_review_feedback_reviewer_id_idx on public.approval_review_feedback(reviewer_id);
commit;
