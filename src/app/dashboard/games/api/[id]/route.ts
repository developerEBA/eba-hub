import { randomInt } from "node:crypto";
import { uuidPattern, type GameRoom, type Move } from "../../catalog";
import { chessAvailable, chessControl, chessMove, type ChessControl } from "../../chess-server";
import { applyBoardMove, freshState, requireRule } from "../../rules";
import { applyTrivia } from "../../trivia-rules";
import { triviaQuestions } from "../../trivia-bank";
import { gamesAdmin, gamesAuth, noStore, publicMatch, readMatch, readPayload } from "../../server";

type Context = { params: Promise<{ id: string }> };
async function access(id: string) {
  const auth = await gamesAuth(), admin = gamesAdmin();
  if (!auth) return { response: Response.json({ error: "Sign in again." }, { status: 401, headers: noStore }) };
  if (!admin) return { response: Response.json({ error: "Multiplayer server is not configured." }, { status: 503, headers: noStore }) };
  if (!uuidPattern.test(id)) return { response: Response.json({ error: "Room unavailable." }, { status: 404 }) };
  const { data } = await auth.client.from("game_rooms").select("id,game,host_id,capacity,status,version,round,result,visibility,session_id,created_at").eq("id", id).maybeSingle();
  if (!data) return { response: Response.json({ error: "Room unavailable or invitation required." }, { status: 404, headers: noStore }) };
  return { auth, admin, room: data as GameRoom };
}
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params, found = await access(id);
  if (found.response) return found.response;
  try {
    const match = await readMatch(found.admin, found.room);
    const { data: latest } = await found.auth.client.from("game_rooms").select("version").eq("id", id).single();
    if (!latest || latest.version !== found.room.version) return Response.json({ error: "Room changed. Refreshing…" }, { status: 409, headers: noStore });
    return Response.json(publicMatch(found.room, match, found.auth.user.id), { headers: noStore });
  } catch { return Response.json({ error: "Room could not be loaded." }, { status: 503, headers: noStore }); }
}
export async function POST(request: Request, context: Context) {
  const { id } = await context.params, found = await access(id);
  if (found.response) return found.response;
  const { auth, admin, room } = found;
  try {
    const body = await readPayload(request);
    requireRule(typeof body.requestId === "string" && uuidPattern.test(body.requestId), "Invalid request ID.");
    if (body.command === "accept-invitation" || body.command === "decline-invitation") {
      const { data, error } = await admin.rpc("games_challenge_respond", { p_actor: auth.user.id, p_request: body.requestId, p_room: id, p_decision: body.command === "accept-invitation" ? "accept" : "decline" });
      requireRule(!error, "Challenge response could not be saved.");
      return Response.json({ status: data }, { headers: noStore });
    }
    if (["join", "leave", "invite"].includes(String(body.command))) {
      requireRule(body.command !== "invite" || (typeof body.user === "string" && uuidPattern.test(body.user)), "Enter the invited member’s user ID.");
      const { error } = await admin.rpc("games_lobby_command", { p_actor: auth.user.id, p_room: id, p_request: body.requestId, p_command: body.command, p_payload: { user: body.user } });
      requireRule(!error, body.command === "join" ? "Room is full, started, or invitation is required." : "Room action could not be completed.");
      return Response.json({ ok: true }, { headers: noStore });
    }
    const match = await readMatch(admin, room), me = match.players.find((player) => player.user_id === auth.user.id);
    requireRule(me, "Join the room first.");
    if (body.command === "presence") {
      const { error } = await admin.from("game_players").update({ last_seen: new Date().toISOString() }).eq("room_id", id).eq("user_id", auth.user.id).is("left_at", null);
      requireRule(!error, "Presence could not be updated.");
      return Response.json({ ok: true }, { headers: noStore });
    }
    requireRule(Number.isInteger(body.version), "Refresh the room before acting.");
    const requestPayload = body.command === "move"
      ? { command: body.command, version: body.version, move: body.move }
      : body.command === "control"
        ? { command: body.command, version: body.version, action: body.action, accept: body.accept }
        : { command: body.command, version: body.version };
    const { data: duplicate, error: bindingError } = await admin.rpc("games_request_check", {
      p_actor: auth.user.id, p_request: body.requestId, p_room: id, p_action: "commit", p_payload: requestPayload,
    });
    requireRule(!bindingError, "Request ID already used for another action or payload.");
    if (duplicate === true) {
      const { data: currentRoom } = await admin.from("game_rooms").select("id,game,host_id,capacity,status,version,round,result,visibility,session_id,created_at").eq("id", id).maybeSingle();
      requireRule(Boolean(currentRoom), "Room unavailable.");
      const currentMatch = await readMatch(admin, currentRoom as GameRoom);
      return Response.json({ view: publicMatch(currentRoom as GameRoom, currentMatch, auth.user.id) }, { headers: noStore });
    }
    let state = match.state, round = room.round;
    if (body.command === "start") {
      requireRule(room.status === "waiting" && room.host_id === auth.user.id && match.players.length >= 2, "Only the host can start with at least two players.");
      requireRule(room.game !== "chess" || chessAvailable(), "Install chess.js@1.4.0 first.");
      state = freshState(room.game, match.players.length);
      if (room.game === "trivia") state = applyTrivia(state, me.seat, me.seat, { type: "next" }, Date.now(), triviaQuestions.map((q) => q.correct));
    } else if (body.command === "rematch") {
      requireRule(room.status === "finished" && match.players.length >= 2, "A rematch needs at least two remaining players.");
      state = state ?? freshState(room.game, match.players.length);
      state.result = room.result ?? state.result;
      if (!state.rematch.includes(me.seat)) state.rematch.push(me.seat);
      if (match.players.every((player) => state!.rematch.includes(player.seat))) {
        requireRule(match.players.every((player, index) => player.seat === index), "Seats changed. Create a new room.");
        round++; state = freshState(room.game, match.players.length, ["chess", "tic-tac-toe"].includes(room.game) ? (round - 1) % 2 : 0);
        if (room.game === "trivia") state = applyTrivia(state, me.seat, me.seat, { type: "next" }, Date.now(), triviaQuestions.map((q) => q.correct));
      }
    } else if (body.command === "control") {
      requireRule(room.game === "chess" && room.status === "active" && state && chessAvailable(), "Chess controls are unavailable.");
      const actions: ChessControl[] = ["offer-draw", "respond-draw", "offer-undo", "respond-undo", "offer-redo", "respond-redo", "offer-restart", "respond-restart", "resign"];
      requireRule(typeof body.action === "string" && actions.includes(body.action as ChessControl), "Unsupported chess control.");
      const control = chessControl(state, me.seat, (round - 1) % 2, body.action as ChessControl, typeof body.accept === "boolean" ? body.accept : undefined);
      if (control.restart) {
        round++;
        state = freshState("chess", 2, (round - 1) % 2);
      } else state = control.state;
    } else {
      requireRule(body.command === "move" && room.status === "active" && state && body.move && typeof body.move === "object" && !Array.isArray(body.move), "No active match.");
      const move = body.move as Move;
      if (room.game === "chess") state = chessMove(state, me.seat, (round - 1) % 2, move);
      else if (room.game === "trivia") {
        const host = match.players.find((player) => player.user_id === room.host_id)!;
        state = applyTrivia(state, me.seat, host.seat, move, Date.now(), triviaQuestions.map((q) => q.correct));
      } else state = applyBoardMove(room.game, state, me.seat, match.players.length, move, move.type === "roll" && room.game === "ludo" ? [randomInt(1, 7), randomInt(1, 7)] : undefined);
    }
    if (state?.result && !state.result.names) state.result.names = match.players.map((player) => player.display_name);
    if (state?.result && !state.result.participants) state.result.participants = match.players.map((player) => ({ userId: player.user_id, seat: player.seat }));
    const { data, error } = await admin.rpc("games_commit", { p_actor: auth.user.id, p_room: id, p_request: body.requestId, p_version: body.version, p_state: state, p_status: state?.result ? "finished" : "active", p_round: round, p_request_payload: requestPayload });
    if (error || data !== true) return Response.json({ error: "Another action arrived first. Refresh and try again." }, { status: 409, headers: noStore });
    const committedRoom = { ...room, version: room.version + 1, round, status: state?.result ? "finished" as const : "active" as const, result: state?.result ?? null };
    return Response.json({ ok: true, view: publicMatch(committedRoom, { ...match, state }, auth.user.id) }, { headers: noStore });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Action failed." }, { status: 400, headers: noStore }); }
}
