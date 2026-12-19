"use client";

import { useState } from "react";
import type { RoomView } from "./catalog";
import type { ChessControl } from "./chess-server";
import { ChessPiece } from "./pieces";

type Props = { view: RoomView; disabled: boolean; onAction: (action: ChessControl, accept?: boolean) => void };
const pieceGlyph = (piece: string, white: boolean) => <ChessPiece piece={white ? piece.toUpperCase() : piece.toLowerCase()} />;

export function ChessPanel({ view, disabled, onAction }: Props) {
  const [confirmResign, setConfirmResign] = useState(false);
  const me = view.players.find((player) => player.user_id === view.self);
  const summary = view.chess;
  const offer = view.state?.chessOffer;
  const opponent = offer && view.players.find((player) => player.seat === offer.from);
  const canAnswer = Boolean(offer && me && offer.from !== me.seat);
  const offerAction = offer ? `respond-${offer.type}` as ChessControl : null;
  const pairs: { number: number; white?: NonNullable<typeof summary>["history"][number]; black?: NonNullable<typeof summary>["history"][number] }[] = [];
  for (const move of summary?.history ?? []) {
    const number = Math.ceil(move.ply / 2);
    const pair = pairs[number - 1] ?? { number };
    pair[move.color === "w" ? "white" : "black"] = move;
    pairs[number - 1] = pair;
  }

  return (
    <section className="chess-panel" aria-label="Chess game controls and record">
      <div className="chess-panel__material">
        <h3>Captured pieces</h3>
        <div className="chess-panel__captures">
          <span><b>White</b>{summary?.captures.white.length ? summary.captures.white.map((piece, i) => <span key={`${piece}-${i}`}>{pieceGlyph(piece, false)}</span>) : <small>—</small>}</span>
          <span><b>Black</b>{summary?.captures.black.length ? summary.captures.black.map((piece, i) => <span key={`${piece}-${i}`}>{pieceGlyph(piece, true)}</span>) : <small>—</small>}</span>
        </div>
        <p className="chess-panel__advantage">{summary?.advantage.side ? `${summary.advantage.side === "w" ? "White" : "Black"} leads by ${summary.advantage.points} material point${summary.advantage.points === 1 ? "" : "s"}.` : "Material is even."}</p>
      </div>

      {offer && (
        <div className="chess-panel__offer" role="status">
          <strong>{offer.from === me?.seat ? "You offered" : `${opponent?.display_name ?? "Your opponent"} requests`} {offer.type === "draw" ? "a draw" : offer.type === "undo" ? "an undo" : offer.type === "redo" ? "a redo" : "a restart"}.</strong>
          {canAnswer && offerAction ? <div><button type="button" disabled={disabled} onClick={() => onAction(offerAction, true)}>Accept</button><button type="button" disabled={disabled} onClick={() => onAction(offerAction, false)}>Decline</button></div> : <small>Waiting for the other player.</small>}
        </div>
      )}

      {view.room.status === "active" && me && (
        <div className="chess-panel__controls" aria-label="Match controls">
          {!offer && <>
            <button type="button" disabled={disabled || !(view.state?.chessHistory?.length)} onClick={() => onAction("offer-undo")}>Offer undo</button>
            <button type="button" disabled={disabled || !(view.state?.chessRedo?.length)} onClick={() => onAction("offer-redo")}>Offer redo</button>
            <button type="button" disabled={disabled} onClick={() => onAction("offer-draw")}>Offer draw</button>
            <button type="button" disabled={disabled} onClick={() => onAction("offer-restart")}>Request restart</button>
            {!confirmResign ? <button type="button" className="chess-panel__resign" disabled={disabled} onClick={() => setConfirmResign(true)}>Resign</button> : <div className="chess-panel__confirm" role="group" aria-label="Confirm resignation"><span>Resign this game?</span><button type="button" disabled={disabled} onClick={() => { onAction("resign"); setConfirmResign(false); }}>Confirm</button><button type="button" onClick={() => setConfirmResign(false)}>Keep playing</button></div>}
          </>}
        </div>
      )}

      <details className="chess-panel__history" open>
        <summary>Move history <span>{summary?.history.length ?? 0} plies</span></summary>
        {pairs.length ? <ol aria-label="Moves">
          {pairs.map((pair) => <li key={pair.number}><span>{pair.number}.</span><b>{pair.white?.san ?? "…"}</b><b>{pair.black?.san ?? ""}</b></li>)}
        </ol> : <p>No moves yet. White opens the game.</p>}
      </details>
    </section>
  );
}
