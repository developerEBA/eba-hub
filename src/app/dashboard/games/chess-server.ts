import "server-only";
import { Chess } from "chess.js";
import type { ChessSummary, MatchState, Move } from "./catalog";
import { requireRule } from "./rules";

type Snapshot = { moves: string[]; fen: string };
export type ChessControl =
  | "offer-draw" | "respond-draw"
  | "offer-undo" | "respond-undo"
  | "offer-redo" | "respond-redo"
  | "offer-restart" | "respond-restart"
  | "resign";

export function chessAvailable() { return typeof Chess === "function"; }
function engine(state: Pick<MatchState, "moves">) {
  const chess = new Chess();
  const pgn = state.moves[0];
  if (pgn) chess.loadPgn(pgn);
  return chess;
}
const square = (index: number) => "abcdefgh"[index % 8] + (8 - Math.floor(index / 8));
const index = (square: string) => (8 - Number(square[1])) * 8 + "abcdefgh".indexOf(square[0]);
const snapshot = (state: MatchState): Snapshot => ({ moves: [...state.moves], fen: state.fen || engine(state).fen() });
function historicalSnapshots(state: MatchState): Snapshot[] {
  const chess = engine(state), positions: Snapshot[] = [];
  while (chess.history().length) {
    chess.undo();
    positions.push({ moves: [chess.pgn()], fen: chess.fen() });
  }
  return positions.reverse();
}

export function chessLegal(state: MatchState) {
  return engine(state).moves({ verbose: true }).map((move) => ({
    from: index(move.from),
    to: index(move.to),
    promotion: move.promotion,
    capture: Boolean(move.captured),
    flags: move.flags,
  }));
}

export function chessSummary(state: MatchState): ChessSummary {
  const chess = engine(state);
  const history = chess.history({ verbose: true }).map((move, i) => ({
    ply: i + 1,
    color: move.color,
    san: move.san,
    lan: move.lan,
    from: index(move.from),
    to: index(move.to),
    piece: move.piece,
    captured: move.captured,
    promotion: move.promotion,
    flags: move.flags,
  }));
  const captures = { white: [] as string[], black: [] as string[] };
  const values: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  let white = 0, black = 0;
  for (const move of history) {
    if (!move.captured) continue;
    captures[move.color === "w" ? "white" : "black"].push(move.captured);
    if (move.color === "w") white += values[move.captured] ?? 0;
    else black += values[move.captured] ?? 0;
  }
  let checkSquare: number | null = null;
  if (chess.isCheck()) {
    const sideToMove = chess.turn();
    const king = chess.board().flat().find((piece) => piece?.type === "k" && piece.color === sideToMove);
    if (king) checkSquare = index(king.square);
  }
  const advantage = white - black;
  return {
    history,
    lastMove: history.at(-1) ?? null,
    checkSquare,
    captures,
    advantage: { side: advantage === 0 ? null : advantage > 0 ? "w" : "b", points: Math.abs(advantage) },
  };
}

export function chessMove(original: MatchState, seat: number, firstSeat: number, move: Move) {
  requireRule(!original.result, "This match has finished.");
  requireRule(original.turn === seat, "Wait for your turn.");
  requireRule(move.type === "move" && Number.isInteger(move.from) && Number.isInteger(move.to) && move.from! >= 0 && move.from! < 64 && move.to! >= 0 && move.to! < 64 && (!move.promotion || ["q", "r", "b", "n"].includes(move.promotion)), "Invalid chess move.");
  requireRule(!original.chessOffer || original.chessOffer.type === "draw", "Respond to the pending game offer first.");
  const state = structuredClone(original);
  const chess = engine(state);
  const candidates = chess.moves({ verbose: true }).filter((candidate) => candidate.from === square(move.from!) && candidate.to === square(move.to!));
  const promotes = candidates.some((candidate) => candidate.promotion);
  requireRule(candidates.length > 0, "That move is not legal.");
  requireRule(!promotes || Boolean(move.promotion && ["q", "r", "b", "n"].includes(move.promotion)), "Choose a promotion piece.");
  requireRule(promotes || !move.promotion, "Promotion is only available for a pawn reaching its final rank.");
  try { chess.move({ from: square(move.from!), to: square(move.to!), ...(move.promotion ? { promotion: move.promotion } : {}) }); }
  catch { throw new Error("That move is not legal."); }
  state.chessHistory = [...(state.chessHistory ?? historicalSnapshots(original)), snapshot(original)];
  state.chessRedo = [];
  state.chessOffer = null;
  state.moves = [chess.pgn()];
  state.fen = chess.fen();
  state.turn = chess.turn() === "w" ? firstSeat : 1 - firstSeat;
  if (chess.isCheckmate()) state.result = { winner: seat, message: "Checkmate." };
  else if (chess.isStalemate()) state.result = { message: "Draw by stalemate." };
  else if (chess.isInsufficientMaterial()) state.result = { message: "Draw by insufficient material." };
  else if (chess.isThreefoldRepetition()) state.result = { message: "Draw by threefold repetition." };
  else if (chess.isDrawByFiftyMoves()) state.result = { message: "Draw by the fifty-move rule." };
  return state;
}

export function chessControl(original: MatchState, seat: number, firstSeat: number, action: ChessControl, accept?: boolean) {
  requireRule(!original.result, "This match has finished.");
  const state = structuredClone(original);
  state.chessHistory ??= action === "offer-undo" || action === "respond-undo" ? historicalSnapshots(original) : [];
  state.chessRedo ??= [];
  if (action === "resign") {
    state.chessOffer = null;
    state.result = { winner: 1 - seat, message: "Resigned." };
    return { state, restart: false };
  }

  if (action.startsWith("offer-")) {
    requireRule(!state.chessOffer, "Respond to the pending offer first.");
    const type = action.slice("offer-".length) as "draw" | "undo" | "redo" | "restart";
    if (type === "undo") requireRule((state.chessHistory?.length ?? 0) > 0, "There is no move to undo.");
    if (type === "redo") requireRule((state.chessRedo?.length ?? 0) > 0, "There is no move to redo.");
    state.chessOffer = { type, from: seat };
    return { state, restart: false };
  }

  requireRule(action.startsWith("respond-") && typeof accept === "boolean", "Choose accept or decline.");
  const expected = action.slice("respond-".length);
  const offer = state.chessOffer;
  requireRule(offer && offer.type === expected && offer.from !== seat, "Only the other player can respond to this offer.");
  if (!accept) {
    state.chessOffer = null;
    return { state, restart: false };
  }
  state.chessOffer = null;
  if (offer.type === "draw") {
    state.result = { message: "Draw agreed by both players." };
    return { state, restart: false };
  }
  if (offer.type === "restart") return { state, restart: true };
  if (offer.type === "undo") {
    const history = [...(state.chessHistory ?? [])];
    const previous = history.pop();
    requireRule(previous, "There is no move to undo.");
    state.chessHistory = history;
    state.chessRedo = [...(state.chessRedo ?? []), snapshot(state)];
    state.moves = [...previous.moves];
    state.fen = previous.fen;
    state.turn = engine(previous).turn() === "w" ? firstSeat : 1 - firstSeat;
    state.result = null;
    return { state, restart: false };
  }
  const redo = [...(state.chessRedo ?? [])];
  const next = redo.pop();
  requireRule(next, "There is no move to redo.");
  state.chessHistory = [...(state.chessHistory ?? []), snapshot(state)];
  state.chessRedo = redo;
  state.moves = [...next.moves];
  state.fen = next.fen;
  state.turn = engine(next).turn() === "w" ? firstSeat : 1 - firstSeat;
  state.result = null;
  return { state, restart: false };
}

export function chessCheck(state: MatchState) { return engine(state).isCheck(); }
