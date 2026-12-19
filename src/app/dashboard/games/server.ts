import "server-only";
import { createClient } from "@supabase/supabase-js";
import { createStaffClient, getEmployeeDashboardAccess, getHodDashboardAccess, getStaffRole } from "../../../lib/staff-auth";
import type { GameNight, GameRoom, MatchState, Player, RoomView } from "./catalog";
import { chessAvailable, chessCheck, chessLegal, chessSummary } from "./chess-server";
import { triviaQuestions } from "./trivia-bank";
import { checkersMoves } from "./rules";

export function gamesAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}
export type GameChallenge = { room_id:string; game:string; host_id:string; user_id:string; invited_by:string; status:"pending"|"accepted"|"declined"|"expired"; expires_at:string; host_name:string; invitee_name:string };
export async function gamesAuth() {
  const client = await createStaffClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return null;
  const role = await getStaffRole(client, data.user);
  if (role) return { client, user: data.user, role, departments: [] as string[] };
  const hod = await getHodDashboardAccess(client, data.user);
  if (hod) return { client, user: data.user, role: hod.role, departments: hod.departments };
  const employee = await getEmployeeDashboardAccess(client, data.user);
  return employee ? { client, user: data.user, role: employee, departments: [] as string[] } : null;
}
export async function loadLounge(client: NonNullable<Awaited<ReturnType<typeof createStaffClient>>>,userId?:string) {
  const admin = gamesAdmin();
  const [rooms, sessions, members, invites, challenges] = await Promise.all([
    client.from("game_rooms").select("id,game,host_id,capacity,status,version,round,result,visibility,session_id,created_at").order("created_at", { ascending: false }).limit(60),
    client.from("game_nights").select("id,title,starts_at,games,created_by,status").eq("status", "scheduled").gte("starts_at", new Date(Date.now() - 12 * 3600000).toISOString()).order("starts_at").limit(20),
    loadGameMembers(),
    client.from("game_invites").select("room_id,game_rooms!inner(id,game,host_id,capacity,status,version,round,result,visibility,session_id,created_at)").eq("game_rooms.status", "waiting").limit(50),
    userId && admin ? admin.rpc("games_my_challenges",{p_actor:userId}) : Promise.resolve({data:[],error:null}),
  ]);
  const invitations = (invites.data ?? []).flatMap((invite) => invite.game_rooms ? Array.isArray(invite.game_rooms) ? invite.game_rooms : [invite.game_rooms] : []) as GameRoom[];
  const roomIds = [...new Set([...(rooms.data ?? []).map((room) => room.id), ...invitations.map((room) => room.id)])];
  const players = roomIds.length ? await client.from("game_players").select("room_id,user_id,seat,display_name,last_seen,left_at").in("room_id", roomIds).is("left_at", null).limit(440) : { data: [], error: null };
  const error = Boolean(rooms.error || players.error || sessions.error);
  return { rooms: (rooms.data ?? []) as GameRoom[], players: (players.data ?? []) as (Player & { room_id: string })[], sessions: (sessions.data ?? []) as GameNight[], members, invitations: invitations.filter((room) => room.status === "waiting"), challenges:(challenges.data??[]) as GameChallenge[], challengeError:Boolean(challenges.error), invitesError: Boolean(invites.error), ready: !error && Boolean(admin), chessReady: chessAvailable(), error: error || !admin ? "Multiplayer is not available yet. Please contact your Hub administrator." : null };
}


export async function loadGameMembers() {
  const admin = gamesAdmin();
  let members: { user_id: string; display_name: string }[] = [];
  if (admin) {
    const [{ data: membershipRows }, { data: authUsers, error: authUsersError }] = await Promise.all([
      admin.from("staff_memberships").select("user_id,role").eq("status", "active").in("role", ["ceo","admin","hod","staff"]).limit(500),
      admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    ]);
    const verifiedIds = new Set((authUsersError ? [] : authUsers.users).filter((account) =>
      Boolean(account.email_confirmed_at) && !account.deleted_at && (!account.banned_until || Date.parse(account.banned_until) <= Date.now())
      && /^[^@]+@enibrand[.]com$/i.test(account.email ?? ""),
    ).map((account) => account.id));
    const memberships = (membershipRows ?? []).filter((member) => verifiedIds.has(member.user_id));
    if (memberships.length) {
      const ids=memberships.map((member)=>member.user_id);
      const { data: profiles } = ids.length?await admin.from("connect_profiles").select("user_id,display_name").in("user_id",ids):{data:[]};
      members = memberships.map((member) => ({ user_id: member.user_id, display_name: profiles?.find((profile) => profile.user_id === member.user_id)?.display_name ?? `${member.role.toUpperCase()} · ${member.user_id.slice(0, 6)}` }));
    }
  }
  return members;
}
export async function nextGameNight(client: NonNullable<Awaited<ReturnType<typeof createStaffClient>>>) {
  const { data, error } = await client.from("game_nights").select("id,title,starts_at,games,created_by,status").eq("status", "scheduled")
    .gte("starts_at", new Date(Date.now() - 12 * 3600000).toISOString()).order("starts_at").limit(1).maybeSingle();
  return { night: data as GameNight | null, error: Boolean(error) };
}
export const nightDate = (value: string) => new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export async function readMatch(admin: NonNullable<ReturnType<typeof gamesAdmin>>, room: GameRoom) {
  const [players, state, history] = await Promise.all([
    admin.from("game_players").select("user_id,seat,display_name,last_seen,left_at").eq("room_id", room.id).is("left_at", null).order("seat"),
    admin.from("game_states").select("state").eq("room_id", room.id).maybeSingle(),
    admin.from("game_results").select("round,result").eq("room_id", room.id).order("round", { ascending: false }).limit(10),
  ]);
  if (players.error || state.error || history.error) throw new Error("Room could not be loaded.");
  return { players: players.data as Player[], state: state.data?.state as MatchState | null, history: history.data ?? [] };
}
export function publicMatch(room: GameRoom, match: Awaited<ReturnType<typeof readMatch>>, self: string): RoomView {
  const seat = match.players.find((player) => player.user_id === self)?.seat;
  const state = seat !== undefined && match.state ? structuredClone(match.state) : null;
  const view: RoomView = { room, players: match.players, state, self, history: match.history, serverTime: Date.now() };
  if (state && room.result) state.result = room.result;
  if (state && room.game === "trivia") {
    const question = triviaQuestions[state.question];
    if (question) view.question = { text: question.text, options: question.options, ...(state.phase === "revealed" ? { correct: question.correct } : {}), answered: state.answers[String(seat)] !== undefined };
    if (state.phase === "question") state.answers = {};
  }
  if (state && room.game === "checkers" && room.status === "active") view.legal = checkersMoves(state);
  if (state && room.game === "chess" && chessAvailable()) {
    if (room.status === "active") view.legal = chessLegal(state);
    view.check = chessCheck(state);
    view.chess = chessSummary(state);
  }
  return view;
}

export async function readPayload(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) throw new Error("Request origin rejected.");
  if (Number(request.headers.get("content-length")) > 8000) throw new Error("Request too large.");
  const text = await request.text();
  if (text.length > 8000) throw new Error("Request too large.");
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid request.");
  return value as Record<string, unknown>;
}
export const noStore = { "Cache-Control": "private, no-store" };
