"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { MatchState, RoomView } from "./catalog";
import { LudoBoard } from "./boards";
import { applyBoardMove, freshState } from "./rules";

const lessons = [
  { title: "Two dice, two moves", text: "Both dice roll together. Choose either die first. A six can release a pawn from base, and that six is one of your moves.", location: "dice" },
  { title: "Use both dice on one pawn", text: "Roll the practice 2 and 4, then move the same pawn twice. The second move is checked again after the first one.", location: "pawn" },
  { title: "Or split the moves", text: "Reset the practice roll and use one die on each of two pawns. Select a die, then tap a highlighted pawn or its card.", location: "pawn" },
  { title: "Stars are safe", text: "Starred squares and each player’s start square are safe. A pawn on a safe square cannot be captured.", location: "safe" },
  { title: "Count exactly into home", text: "Follow your colour’s home lane and reach the final home space with an exact count. The first player to bring all four pawns home wins.", location: "home" },
] as const;

function practiceStart(): MatchState {
  const state = freshState("ludo", 2);
  state.tokens[0] = [0, 5, 10, 15];
  return state;
}

export function LudoTutorial({ onComplete }: { onComplete: () => void }) {
  const dialogRef = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  const [practice, setPractice] = useState<MatchState>(practiceStart);
  const [moved, setMoved] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [practiceKey, setPracticeKey] = useState(0);
  function goToStep(next: number) {
    setStep(next);
    setPractice(practiceStart());
    setMoved([]);
    setPracticeKey((key) => key + 1);
  }
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const controls = [...dialog.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
      if (!controls.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    dialog.addEventListener("keydown", trap);
    return () => dialog.removeEventListener("keydown", trap);
  }, []);
  const lesson = lessons[step];
  const practiced = step === 1 ? moved.length >= 2 && moved[0] === moved[1] : step === 2 ? moved.length >= 2 && moved[0] !== moved[1] : true;

  async function finish() {
    if (saving) return;
    setSaving(true); setError("");
    try {
      const response = await fetch("/dashboard/games/tutorial", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ complete: true }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Tutorial progress could not be saved.");
      onComplete();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Tutorial progress could not be saved."); }
    finally { setSaving(false); }
  }
  function practiceMove(move: Parameters<typeof applyBoardMove>[4]) {
    try {
      const next = applyBoardMove("ludo", practice, 0, 2, move, move.type === "roll" ? [2, 4] : undefined);
      setPractice(next);
      if (move.type === "token") setMoved((current) => [...current, move.token!]);
    } catch { /* The local practice board only accepts its visible legal moves. */ }
  }
  const view: RoomView = {
    room: { id: "practice", game: "ludo", host_id: "practice", capacity: 2, status: "active", version: practiceKey, round: 1, result: null, visibility: "open", session_id: null, created_at: "" },
    players: [{ user_id: "practice", display_name: "You", seat: 0, last_seen: "", left_at: null }, { user_id: "robot", display_name: "Robot", seat: 1, last_seen: "", left_at: null }],
    state: practice, self: "practice", history: [], serverTime: 0,
  };

  return <div className="ludo-tutorial-backdrop">
    <section ref={dialogRef} tabIndex={-1} className="ludo-tutorial" role="dialog" aria-modal="true" aria-labelledby="ludo-tutorial-title" data-location={lesson.location}>
      <header className="ludo-tutorial__header"><div><p>Practice table · {step + 1} of {lessons.length}</p><h2 id="ludo-tutorial-title">{lesson.title}</h2></div><button type="button" className="ludo-tutorial__skip" disabled={saving} onClick={() => void finish()}>Skip tutorial</button></header>
      <div className="ludo-tutorial__body">
        <div className="ludo-tutorial__practice" data-lesson={step}>
          <LudoBoard key={practiceKey} view={view} disabled={step !== 1 && step !== 2} send={practiceMove} />
        </div>
        <aside className="ludo-tutorial__guide" aria-live="polite">
          <div className="ludo-tutorial__mascot"><Image src="/images/eba-assistant-robot.webp" alt="EBA Hub robot mascot" width={150} height={150} loading="eager" /></div>
          <div className="ludo-tutorial__speech"><strong>{lesson.title}</strong><p>{lesson.text}</p>{step === 1 && <small>{moved.length < 2 ? "Practice: use both dice on one pawn." : practiced ? "Nice! You used both dice on one pawn." : "Choose the same pawn for both moves."}</small>}{step === 2 && <small>{moved.length < 2 ? "Practice: split the dice between two pawns." : practiced ? "Nice! You split the moves." : "Choose two different pawns."}</small>}</div>
          {error && <p role="alert">{error}</p>}
          <div className="ludo-tutorial__actions"><button type="button" disabled={step === 0 || saving} onClick={() => goToStep(Math.max(0, step - 1))}>Back</button>{step < lessons.length - 1 ? <button type="button" className="eba-games__primary" disabled={saving || !practiced} onClick={() => goToStep(Math.min(lessons.length - 1, step + 1))}>Next</button> : <button type="button" className="eba-games__primary" disabled={saving} onClick={() => void finish()}>{saving ? "Saving…" : "Finish tutorial"}</button>}</div>
        </aside>
      </div>
    </section>
  </div>;
}
