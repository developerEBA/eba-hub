export const gameCatalog = [
  {
    id: "sudoku",
    name: "Sudoku",
    kind: "Solo",
    description: "A quiet challenge. Nine numbers, one satisfying solution.",
    rules:
      "Fill each row, column and 3×3 box with 1–9. Fixed clues cannot change. Your progress stays in this browser for your account.",
  },
  {
    id: "ludo",
    name: "Ludo",
    kind: "Multiplayer",
    description: "Roll, race and bring your four tokens home.",
    rules: [
      "One EBA Ludo format: 2–4 players and four pawns each. Roll two dice together; each die is a separate move. ",
      "Choose which die to use first and use both on one pawn or split them between two. A six brings one pawn out of base and spends that die. ",
      "After each move, legal moves are recalculated. If no remaining die can move a pawn, the turn ends. Doubles grant one extra roll after both dice are resolved. ",
      "Move clockwise around the 52-square track and along your six-square home lane. An exact count is required to reach home. ",
      "Capture sends an opponent on an unsafe square back to base; starred squares and start squares are safe. The first player to bring all four pawns home wins.",
    ].join(""),
  },
  {
    id: "chess",
    name: "Chess",
    kind: "Multiplayer",
    description: "A thoughtful match. Find your next brilliant move.",
    rules: [
      "Standard chess, White first. Legal moves, check, checkmate, stalemate, castling, en passant ",
      "and promotion are enforced by chess.js. Choose queen, rook, bishop or knight for promotion. ",
      "Threefold repetition, the fifty-move rule and insufficient material end the game as a draw. ",
      "Draw offers can be accepted or declined. Undo, redo and restarting require the opponent’s consent. Either player may resign; rematches require both players. Moves are saved automatically.",
    ].join(""),
  },
  {
    id: "checkers",
    name: "Checkers",
    kind: "Multiplayer",
    description: "Make the jump. Turn a simple move into a strategy.",
    rules: [
      "English draughts / American checkers on an 8×8 board. Red moves first. Men move and capture ",
      "diagonally forward; kings move and capture one diagonal step in either direction. Captures ",
      "are mandatory, but you may choose any capture rather than the longest. Continue jumping ",
      "with the same piece while possible. Reaching the king row ends the turn, even during a ",
      "capture. Win when your opponent has no pieces or no legal move. A draw is automatic after ",
      "80 consecutive plies without a capture or promotion (EBA draw rule).",
    ].join(""),
  },
  {
    id: "tic-tac-toe",
    name: "Tic-Tac-Toe",
    kind: "Multiplayer",
    description: "Three in a row. A quick friendly rivalry.",
    rules:
      "X goes first. Players alternate placing a mark in an empty square. Three in a row, column or diagonal wins. A full board without a line is a draw. Both players must request a rematch; first player alternates each round.",
  },
  {
    id: "trivia",
    name: "EBA Trivia",
    kind: "Multiplayer",
    description: "Bring your curiosity. Play a hosted knowledge quiz.",
    rules:
      "2–4 players including the host. The host starts each of eight general-knowledge questions. Each question lasts 20 seconds. One answer per player; answers cannot be changed. The server awards 100 points for a correct answer, with no speed bonus. Correct answers and all responses stay private until the timer expires. Any participant may close an expired question; the host opens the next. Highest score wins, ties are shared. This is a social quiz, never an employee assessment.",
  },
] as const;
export type GameId = (typeof gameCatalog)[number]["id"];
export type MultiplayerGame = Exclude<GameId, "sudoku">;
export function isMultiplayerGame(value: unknown): value is MultiplayerGame {
  return (
    typeof value === "string" &&
    gameCatalog.some((game) => game.id === value && game.id !== "sudoku")
  );
}
export const uuidPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export type GameRoom = {
  id: string;
  game: MultiplayerGame;
  host_id: string;
  capacity: number;
  status: "waiting" | "active" | "finished";
  version: number;
  round: number;
  result: GameResult | null;
  visibility: "open" | "invite";
  session_id: string | null;
  created_at: string;
};
export type Player = {
  user_id: string;
  display_name: string;
  seat: number;
  last_seen: string;
  left_at: string | null;
};
export type GameResult = {
  message: string;
  winner?: number;
  winners?: number[];
  scores?: number[];
  names?: string[];
  participants?: { userId: string; seat: number }[];
};
export type GameNight = {
  id: string;
  title: string;
  starts_at: string;
  games: GameId[];
  created_by: string;
  status: "scheduled" | "completed" | "cancelled";
};
export type Move = {
  type: string;
  from?: number;
  to?: number;
  token?: number;
  dieIndex?: number;
  answer?: number;
  promotion?: string;
};
export type MatchState = {
  turn: number;
  first: number;
  board: number[];
  tokens: number[][];
  dice: number | null;
  sixes: number;
  ludoDice?: [number, number] | null;
  ludoSpent?: [boolean, boolean] | null;
  ludoBonusRoll?: boolean;
  ludoRollCount?: number;
  forced: number | null;
  quiet: number;
  moves: string[];
  fen: string;
  phase: "question" | "revealed";
  question: number;
  deadline: number;
  answers: Record<string, number>;
  scores: number[];
  rematch: number[];
  chessHistory?: { moves: string[]; fen: string }[];
  chessRedo?: { moves: string[]; fen: string }[];
  chessOffer?: { type: "draw" | "undo" | "redo" | "restart"; from: number } | null;
  result: GameResult | null;
};
export type ChessMoveView = {
  ply: number;
  color: "w" | "b";
  san: string;
  lan: string;
  from: number;
  to: number;
  piece: string;
  captured?: string;
  promotion?: string;
  flags: string;
};
export type ChessSummary = {
  history: ChessMoveView[];
  lastMove: ChessMoveView | null;
  checkSquare: number | null;
  captures: { white: string[]; black: string[] };
  advantage: { side: "w" | "b" | null; points: number };
};
export type RoomView = {
  room: GameRoom;
  players: Player[];
  state: MatchState | null;
  self: string;
  question?: { text: string; options: readonly string[]; correct?: number; answered: boolean };
  history: { round: number; result: GameResult }[];
  legal?: { from: number; to: number; promotion?: string; capture?: boolean; flags?: string }[];
  check?: boolean;
  chess?: ChessSummary;
  serverTime: number;
};
