import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const require=createRequire(import.meta.url);
for (const ext of [".ts", ".tsx"]) require.extensions[ext] = (module, filename) => module._compile(ts.transpileModule(
  fs.readFileSync(filename, "utf8"), { compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true} },
).outputText, filename);
const read=(...parts)=>fs.readFileSync(path.join(root,...parts),"utf8");
const challengeModel=require(path.join(root,"src/app/dashboard/games/challenge-model.ts"));
const gameRules=require(path.join(root,"src/app/dashboard/games/rules.ts"));

test("challenge responses distinguish sender and recipient and never auto-accept",()=>{
 const row={invited_by:"host",expires_at:"2026-12-18T12:00:00Z",status:"pending"};
 assert.deepEqual(challengeModel.challengeView(row,"host",Date.parse("2026-12-17T12:00:00Z")),{status:"pending",outgoing:true,label:"Waiting for a response"});
 assert.deepEqual(challengeModel.challengeView(row,"guest",Date.parse("2026-12-17T12:00:00Z")),{status:"pending",outgoing:false,label:"Waiting for your response"});
 assert.equal(challengeModel.challengeView({...row,status:"declined"},"host").label,"Challenge declined");
});

test("pending challenge expires at the boundary; accepted and declined states remain stable",()=>{
 const row={invited_by:"host",expires_at:"2026-12-17T12:00:00Z",status:"pending"};
 assert.equal(challengeModel.challengeView(row,"guest",Date.parse(row.expires_at)).status,"expired");
 assert.equal(challengeModel.challengeView({...row,status:"accepted"},"host").status,"accepted");
 assert.equal(challengeModel.challengeView({...row,status:"declined"},"host").status,"declined");
});

test("expiration notice lasts two seconds, fades, then dismisses persistently per user and challenge",()=>{
 const expiredAt=1000;
 assert.equal(challengeModel.expiredChallengePhase(expiredAt,expiredAt),"notice");
 assert.equal(challengeModel.expiredChallengePhase(expiredAt,expiredAt+1999),"notice");
 assert.equal(challengeModel.expiredChallengePhase(expiredAt,expiredAt+2000),"fading");
 assert.equal(challengeModel.expiredChallengePhase(expiredAt,expiredAt+2300),"dismissed");
 assert.equal(challengeModel.expiredChallengeKey("user-a","room-1:guest"),"eba-expired-challenge:user-a:room-1:guest");
 assert.notEqual(challengeModel.expiredChallengeKey("user-a","room-1:guest"),challengeModel.expiredChallengeKey("user-b","room-1:guest"));
 const pending={room_id:"room-1",user_id:"guest",invited_by:"host",expires_at:"2026-12-17T12:00:00Z",status:"pending"};
 assert.equal(challengeModel.shouldShowChallenge(pending,"guest",false,true,Date.parse(pending.expires_at)),true);
 assert.equal(challengeModel.shouldShowChallenge(pending,"guest",false,false,Date.parse(pending.expires_at)),false);
 assert.equal(challengeModel.shouldShowChallenge({...pending,status:"accepted"},"guest",false,false),true);
});

test("duplicate challenge records collapse to one card without merging distinct invitees",()=>{
 const first={room_id:"room-1",user_id:"guest-a",invited_by:"host",expires_at:"2099-01-01T00:00:00Z",status:"pending"};
 const duplicate={...first};
 const second={...first,user_id:"guest-b"};
 assert.deepEqual(challengeModel.uniqueChallenges([first,duplicate,second]),[first,second]);
});

test("expiration persistence is refreshed from account storage and the shared UI serves every dashboard role",()=>{
 const cards=read("src","app","dashboard","games","lounge-overview.tsx");
 const lounge=read("src","app","dashboard","games","lounge.tsx");
 assert.match(cards,/localStorage\.setItem\(expiredChallengeKey\(userId,key\),"1"\)/);
 assert.match(cards,/localStorage\.getItem\(expiredChallengeKey\(userId,key\)\)==="1"/);
 assert.match(cards,/dismissedExpired\.has\(key\)/);
 assert.match(cards,/if\(!error&&!visibleChallenges\.length\)return null/);
 assert.match(cards,/uniqueChallenges\(challenges\)/);
 assert.match(lounge,/role: "CEO" \| "Admin" \| "HOD" \| "Employee"/);
 assert.doesNotMatch(lounge,/<GameInvitations[\s\S]*userId/);
 assert.match(lounge,/<div className="lounge-intro">[\s\S]*<LoungeWelcome \/>[\s\S]*<section aria-labelledby="lounge-library-title">/);
 assert.match(lounge,/lounge-card__action/);
 assert.match(read("src","app","dashboard","notifications","data.ts"),/You have a game challenge/);
 const bell=read("src","app","dashboard","notifications","bell-client.tsx");
 const inviteActions=read("src","app","dashboard","notifications","game-invitation-actions.tsx");
 assert.match(bell,/GameInvitationActions roomId=\{item\.gameRoomId\}/);
 assert.match(inviteActions,/accept-invitation/);assert.match(inviteActions,/decline-invitation/);
});

test("declined outgoing challenge banners stay briefly visible before account-scoped dismissal",()=>{
 const pending={room_id:"room-1",user_id:"guest",invited_by:"host",expires_at:"2099-12-18T12:00:00Z",status:"pending"};
 const declined={...pending,status:"declined"};
 assert.equal(challengeModel.shouldShowChallenge(pending,"host"),true);
 assert.equal(challengeModel.shouldShowChallenge(declined,"host",false),true);
 assert.equal(challengeModel.shouldShowChallenge(declined,"host",true),false);
 assert.equal(challengeModel.shouldShowChallenge(declined,"guest"),true);
 assert.equal(challengeModel.shouldShowChallenge({...pending,status:"accepted"},"host"),true);
 const cards=read("src","app","dashboard","games","lounge-overview.tsx");
 const lounge=read("src","app","dashboard","games","lounge.tsx");
 const endpoint=read("src","app","dashboard","games","api","challenges","route.ts");
 assert.match(cards,/uniqueChallenges\(challenges\)/);
 assert.match(cards,/declinedChallengeKey\(userId/);
 assert.match(cards,/document\.visibilityState===\"visible\"&&document\.hasFocus\(\)/);
 assert.match(lounge,/api\/challenges/);
 assert.match(lounge,/setInterval\(\(\) => void refreshChallengeStatus\(\), 2000\)/);
 assert.match(lounge,/challenge\.status === "pending"/);
 assert.match(endpoint,/games_my_challenges/);
 assert.match(endpoint,/gamesAuth\(\)/);
 assert.doesNotMatch(endpoint,/delete\(|\.delete\(/);
});

test("Games rollout checks the hosted baseline and orders notification prerequisites before triggers",()=>{
 const access=read("supabase","migrations","20261217000700_employee_games_access.sql");
 const challenge=read("supabase","migrations","20261217001400_game_colleague_challenges.sql");
 const group=read("supabase","migrations","20261218000500_game_group_challenges.sql");
 const preflight=read("supabase","checks","games_challenge_rollout_preflight.sql");
 assert.ok(access.indexOf("alter table public.hub_notifications add column if not exists game_room_id")<access.indexOf("create trigger game_invitation_notification"));
 assert.match(access,/foreign key\(game_room_id,recipient_id\) references public\.game_invites\(room_id,user_id\)/);
 assert.match(access,/create unique index if not exists hub_game_invitation_once/);
 assert.match(access,/game_room_id is null and \(%s\)/);
 assert.match(access,/as restrictive for all to authenticated/);
 assert.match(access,/create or replace function public\.games_access\(\)[\s\S]*'ceo','admin','hod','staff'/);
 assert.match(access,/cp\.display_name,100/); assert.match(access,/into v_player_display_name/);
 assert.doesNotMatch(access,/\bv_display_name\b/);
 assert.match(access,/game_request_bindings/);
 assert.match(challenge,/public\.games_lobby_command\(p_actor,null,p_request,'create'/);
 assert.match(challenge,/p_request is null/); assert.match(challenge,/p_decision is null or p_decision not in/);
 assert.match(challenge,/v_old_payload is distinct from v_payload/);
 assert.match(challenge,/host_profile\.display_name/); assert.match(challenge,/invitee_profile\.display_name/);
 assert.doesNotMatch(challenge,/\b[hu]\.display_name\b|\bv_display_name\b/);
 assert.doesNotMatch(challenge,/games_challenge_create_group/);
 assert.match(group,/games_challenge_create_group/);
 assert.match(group,/p_game not in\('ludo','trivia'\) and v_count<>1/);
 assert.match(group,/public\.games_lobby_command\(p_actor,null,p_request,'create'/);
 assert.match(read("supabase","migrations","20261112000000_games_lounge.sql"),/check \(game in \('ludo','trivia'\) or capacity = 2\)/);
 assert.doesNotMatch(group,/staff_department_assignments/,'eligible HOD challenges are cross-department and do not use message authorization');
 assert.match(group,/v_old_payload is distinct from v_payload/);
 assert.doesNotMatch(preflight,/game_request_bindings|game_challenge_requests|game_room_id|invited_by|games_challenge_create_group/);
 assert.match(preflight,/HOSTED BASELINE/);
 assert.match(preflight,/20261217000700, 20261217001400, or 20261218000500/);
});

test("Employee Games migration honors the installed mention default and rejects null commit versions",()=>{
 const access=read("supabase","migrations","20261217000700_employee_games_access.sql");
 const preflight=read("supabase","checks","employee_games_preflight.sql");
 const verification=read("supabase","checks","employee_games_verification.sql");
 const regression=read("supabase","tests","employee_games_access_regression.sql");
 assert.match(access,/column_default is not null[\s\S]*false::boolean/);
 assert.match(access,/hub_game_notification_mention_check check\([\s\S]*coalesce\(to_jsonb\(hub_notifications\)->>'is_mention','false'\)='false'/);
 assert.match(access,/if p_version is null then raise exception using errcode='22023',message='p_version cannot be null'; end if;/);
 assert.ok(access.indexOf("if p_version is null")<access.indexOf("if r.version<>p_version"));
 assert.match(preflight,/column_default/);
 assert.match(verification,/null_version_rejected/);
 assert.match(regression,/insert into public\.game_invites\(room_id,user_id,invited_by,status,expires_at\)/);
 assert.match(regression,/expected installed is_mention default false/);
 assert.match(regression,/set is_mention=null/);
 assert.match(regression,/set is_mention=true/);
 assert.match(regression,/games_commit\([\s\S]*null,'\{\}'::jsonb,'active',1,'\{\}'::jsonb\)/);
});

test("two-account room model and supported 2–4 seat game states agree with database constraints",()=>{
 const pending={invited_by:"host",expires_at:"2026-12-18T12:00:00Z",status:"pending"};
 assert.equal(challengeModel.challengeView(pending,"guest",Date.parse("2026-12-17T12:00:00Z")).status,"pending");
 for(const count of [2,3,4]) {
  assert.equal(gameRules.freshState("ludo",count).tokens.length,count);
  assert.equal(gameRules.freshState("trivia",count).scores.length,count);
 }
 const ttt=gameRules.freshState("tic-tac-toe",2);
 assert.equal(gameRules.applyBoardMove("tic-tac-toe",ttt,0,2,{type:"place",to:0}).board[0],1);
 assert.throws(()=>gameRules.applyBoardMove("tic-tac-toe",ttt,0,2,{type:"place",to:9}));
 const api=read("src","app","dashboard","games","api","[id]","route.ts");
 assert.match(api,/match\.players\.length >= 2/);
 assert.match(api,/freshState\(room\.game, match\.players\.length\)/);
});

test("shared Games UI offers colleague challenges with voluntary Accept and Decline",()=>{
 const lounge=read("src","app","dashboard","games","lounge.tsx");
 const cards=read("src","app","dashboard","games","lounge-overview.tsx");
 const api=read("src","app","dashboard","games","api","route.ts");
 const detail=read("src","app","dashboard","games","api","[id]","route.ts");
 const page=read("src","app","dashboard","games","page.tsx");
 const server=read("src","app","dashboard","games","server.ts");
 assert.match(lounge,/Play with a colleague/);
 assert.match(page,/requireOverviewAccess\(\)/);
 assert.match(page,/GamesLounge initial=\{lounge\} role=\{role\} userId=\{user\.id\}/);
 assert.match(lounge,/role: "CEO" \| "Admin" \| "HOD" \| "Employee"/);
 assert.match(server,/export async function gamesAuth\(\)[\s\S]*getHodDashboardAccess[\s\S]*getEmployeeDashboardAccess/);
 assert.match(lounge,/command: "challenge"/);
 assert.match(cards,/Accept/); assert.match(cards,/Decline/);
 assert.match(api,/games_challenge_create/);
 assert.match(detail,/games_challenge_respond/);
 assert.match(cards,/window\.history\.pushState[\s\S]*roomId/);
 assert.match(lounge,/maxInvitees = create === "ludo" \|\| create === "trivia" \? 3 : 1/);
 assert.doesNotMatch(cards,/No invitations yet\./); assert.match(cards,/Game invitations couldn’t be loaded/);
 assert.match(cards,/Try again/);
 assert.match(api,/games_challenge_create_group/);
 assert.match(read("src","app","dashboard","games","server.ts"),/const ids=memberships\.map\(\(member\)=>member\.user_id\)/);
 assert.doesNotMatch(read("src","app","dashboard","games","server.ts"),/staff_department_assignments/);
});

test("Web Push skips stale invitations and expiry notifications reuse the existing workflow event",()=>{
 const sql=read("supabase","migrations","20261218000700_games_web_push_and_expiry.sql");
 assert.match(sql,/i\.status=''pending'' and i\.expires_at>statement_timestamp\(\)/);
 assert.match(sql,/r\.status=''waiting''/);
 assert.match(sql,/new\.status in\('accepted','declined','expired'\)/);
 assert.match(sql,/emit_workflow_notification\('game_response'/);
 assert.match(sql,/workflow_event_recipient_current/);
 const followup=read("supabase","migrations","20261218000900_games_current_invitation_eligibility.sql");
 assert.match(followup,/eba_private\.connect_is_active\(i\.user_id\)/);
 assert.match(followup,/count\(\*\) from public\.game_players p/);
 assert.match(followup,/i\.status=''pending'' and i\.expires_at>statement_timestamp\(\) and r\.status=''waiting''/);
 assert.match(followup,/Expected game push recipient gate was not found/);
});

test("mock request ledger accepts identical retries and rejects changed games, recipients, actions and decisions",()=>{
 const ledger=new Map();
 const run=(actor,id,action,payload)=>{
  const key=`${actor}:${id}`, prior=ledger.get(key);
  if(prior){assert.deepEqual(prior,{action,payload});return "same result";}
  ledger.set(key,{action,payload});return "created";
 };
 const challenge={game:"ludo",recipients:["employee-b","hod-c"]};
 assert.equal(run("employee-a","request-1","challenge_create",challenge),"created");
 assert.equal(run("employee-a","request-1","challenge_create",challenge),"same result");
 assert.throws(()=>run("employee-a","request-1","challenge_create",{game:"trivia",recipients:["employee-b","hod-c"]}));
 assert.throws(()=>run("employee-a","request-1","challenge_create",{game:"ludo",recipients:["employee-b","admin-d"]}));
 run("employee-b","request-2","challenge_respond",{room:"room-1",decision:"accept"});
 assert.throws(()=>run("employee-b","request-2","challenge_respond",{room:"room-1",decision:"decline"}));
});

test("challenge moves use server rules and room RLS keeps rooms private to participants",()=>{
 const source=read("supabase","migrations","20261217001400_game_colleague_challenges.sql");
 const access=read("supabase","migrations","20261217000700_employee_games_access.sql");
 const roomApi=read("src","app","dashboard","games","api","[id]","route.ts");
 assert.match(source,/create policy "Hub can discover open or invited rooms"[\s\S]*host_id=\(select auth\.uid\(\)\)[\s\S]*i\.user_id=\(select auth\.uid\(\)\)/);
 assert.match(roomApi,/games_request_check[\s\S]*applyBoardMove[\s\S]*games_commit/);
 assert.match(access,/games_request_check/);
 assert.match(access,/v_payload is distinct from v_request_payload/);
});

test("server validates board moves before committing room state",()=>{
 const api=read("src","app","dashboard","games","api","[id]","route.ts");
 assert.match(api,/applyBoardMove|chessMove|applyTrivia/);
 assert.match(api,/games_commit/);
});
