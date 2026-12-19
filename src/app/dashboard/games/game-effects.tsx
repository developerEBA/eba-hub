"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RoomView } from "./catalog";

type ChessSound = "select" | "move" | "capture" | "invalid" | "check" | "castle" | "promotion" | "victory" | "defeat" | "draw" | "rematch";
const soundKey = (userId: string) => `eba-hub:game-sound:v1:${userId}`;
const soundFallback = new Map<string, boolean>();
function readSoundPreference(userId: string) {
  if (typeof window === "undefined") return "on";
  try { return localStorage.getItem(soundKey(userId)) ?? (soundFallback.get(userId) === false ? "off" : "on"); }
  catch { return soundFallback.get(userId) === false ? "off" : "on"; }
}
function subscribeSoundPreference(userId: string, notify: () => void) {
  if (typeof window === "undefined") return () => undefined;
  const storage = (event: StorageEvent) => { if (event.key === soundKey(userId) || event.key === null) notify(); };
  window.addEventListener("storage", storage);
  window.addEventListener("eba-game-sound-preference", notify);
  return () => { window.removeEventListener("storage", storage); window.removeEventListener("eba-game-sound-preference", notify); };
}
export function emitGameSound(sound: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("eba-game-sound", { detail: sound }));
}

function tone(context: AudioContext, frequency: number, start: number, duration: number, type: OscillatorType, volume: number) {
  const oscillator = context.createOscillator(), gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain); gain.connect(context.destination);
  oscillator.start(start); oscillator.stop(start + duration + 0.03);
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
}

function playTone(context: AudioContext, kind: string) {
  const now = context.currentTime;
  const seq: Partial<Record<ChessSound, [number, number, number, OscillatorType, number][]>> = {
    select: [[760, 0, .055, "triangle", .025]],
    move: [[440, 0, .12, "sine", .045]],
    capture: [[300, 0, .12, "triangle", .05], [520, .085, .16, "sine", .045]],
    invalid: [[220, 0, .1, "sawtooth", .035], [165, .09, .14, "sawtooth", .025]],
    check: [[740, 0, .12, "triangle", .05], [580, .13, .16, "triangle", .04]],
    castle: [[392, 0, .12, "sine", .04], [523, .11, .16, "sine", .05]],
    promotion: [[523, 0, .13, "sine", .045], [659, .11, .13, "sine", .05], [784, .22, .23, "sine", .055]],
    victory: [[523, 0, .25, "triangle", .055], [659, .16, .28, "triangle", .06], [784, .34, .34, "triangle", .065], [1047, .52, .48, "sine", .07]],
    defeat: [[392, 0, .23, "sine", .05], [330, .2, .25, "sine", .045], [262, .42, .42, "triangle", .05]],
    draw: [[392, 0, .24, "sine", .05], [494, .22, .35, "sine", .05]],
    rematch: [[659, 0, .13, "triangle", .04], [880, .14, .21, "triangle", .05]],
  };
  for (const [frequency, offset, duration, type, volume] of seq[kind as ChessSound] ?? []) tone(context, frequency, now + offset, duration, type, volume);
}

export function GameEffects({ view, onRematch, rematchBusy = false }: { view: RoomView; onRematch?: () => void; rematchBusy?: boolean }) {
  const [resultOpen, setResultOpen] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const previous = useRef<{ roomId: string; round: number; status: string; lastMove: string; result: string } | null>(null);
  const focusClose = useRef<HTMLButtonElement>(null);
  const soundEnabled = useSyncExternalStore(
    (notify) => subscribeSoundPreference(view.self, notify),
    () => readSoundPreference(view.self),
    () => "on",
  ) !== "off";
  const result = view.room.result;
  const winner = view.players.find((player) => player.seat === result?.winner);
  const me = view.players.find((player) => player.user_id === view.self);
  const outcome = result ? `${view.room.id}:${view.room.round}:${result.winner ?? "draw"}:${result.message}` : "";
  const currentMove = view.chess?.lastMove;

  const play = useCallback((kind: string) => {
    if (!soundEnabled || document.hidden) return;
    try {
      audio.current ??= new AudioContext();
      if (audio.current.state === "running") playTone(audio.current, kind);
      else void audio.current.resume().then(() => playTone(audio.current!, kind)).catch(() => undefined);
    } catch { audio.current = null; }
  }, [soundEnabled]);

  useEffect(() => {
    const listener = (event: Event) => play((event as CustomEvent<string>).detail);
    window.addEventListener("eba-game-sound", listener);
    return () => window.removeEventListener("eba-game-sound", listener);
  }, [play]);

  useEffect(() => {
    const unlock = () => {
      if (!soundEnabled || document.hidden) return;
      try { audio.current ??= new AudioContext(); void audio.current.resume().catch(() => undefined); } catch { audio.current = null; }
    };
    document.addEventListener("pointerdown", unlock, { once: true });
    document.addEventListener("keydown", unlock, { once: true });
    return () => { document.removeEventListener("pointerdown", unlock); document.removeEventListener("keydown", unlock); };
  }, [soundEnabled]);

  useEffect(() => {
    const current = {
      roomId: view.room.id,
      round: view.room.round,
      status: view.room.status,
      lastMove: currentMove ? `${currentMove.ply}:${currentMove.lan}` : "",
      result: outcome,
    };
    const prior = previous.current;
    previous.current = current;
    if (!prior || prior.roomId !== current.roomId) return;
    if (current.round !== prior.round) { play("rematch"); setResultOpen(false); return; }
    if (view.room.game === "chess" && prior.status === "active" && current.status === "finished" && current.result) {
      setResultOpen(true);
      play(result?.winner === undefined ? "draw" : result.winner === me?.seat ? "victory" : "defeat");
      return;
    }
    if (view.room.game === "chess" && current.lastMove && current.lastMove !== prior.lastMove) {
      const move = currentMove;
      if (move?.flags.includes("k") || move?.flags.includes("q")) play("castle");
      else if (move?.promotion) play("promotion");
      else if (move?.captured) play("capture");
      else play("move");
      if (view.check) play("check");
    }
  }, [currentMove, play, view.check, view.room.id, view.room.round, view.room.status, view.room.game, outcome, result?.winner, me?.seat]);

  useEffect(() => {
    if (!resultOpen) return;
    focusClose.current?.focus();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setResultOpen(false); return; }
      if (event.key !== "Tab") return;
      const dialog = focusClose.current?.closest(".chess-result");
      const items = Array.from(dialog?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0].focus(); }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [resultOpen]);

  useEffect(() => () => { void audio.current?.close(); audio.current = null; }, []);

  useEffect(() => {
    if (view.room.game !== "tic-tac-toe" || !soundEnabled) return;
    let step = 0;
    const melody = [261.63, 329.63, 392, 440, 392, 329.63, 293.66, 329.63];
    const timer = window.setInterval(() => {
      const context = audio.current;
      if (!context || context.state !== "running" || document.hidden || view.room.status !== "active") return;
      const at = context.currentTime;
      tone(context, melody[step++ % melody.length], at, 1.6, "sine", 0.035);
      tone(context, 130.81, at, 1.8, "sine", 0.012);
    }, 1800);
    return () => clearInterval(timer);
  }, [soundEnabled, view.room.game, view.room.status]);

  const toggleSound = () => {
    const enabled = !soundEnabled;
    soundFallback.set(view.self, enabled);
    try { localStorage.setItem(soundKey(view.self), enabled ? "on" : "off"); } catch { /* optional preference */ }
    window.dispatchEvent(new Event("eba-game-sound-preference"));
    if (enabled) {
      try { audio.current ??= new AudioContext(); void audio.current.resume().catch(() => undefined); } catch { audio.current = null; }
    }
  };
  const chess = view.room.game === "chess";

  return (
    <>
      <button type="button" className="lounge-music" aria-pressed={soundEnabled} onClick={toggleSound}>
        {soundEnabled ? "♫ Sound on" : "♫ Sound off"}
      </button>
      {chess && resultOpen && result && (
        <div className="chess-result-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setResultOpen(false); }}>
          <section className="chess-result" role="dialog" aria-modal="true" aria-labelledby="chess-result-title" aria-describedby="chess-result-reason">
            <button ref={focusClose} type="button" className="chess-result__close" aria-label="Close game result" onClick={() => setResultOpen(false)}>×</button>
            <div className="chess-result__confetti" aria-hidden="true" />
            <span className="chess-result__trophy" aria-hidden="true">{result.winner === undefined ? "½" : result.winner === me?.seat ? "🏆" : "♟"}</span>
            <h2 id="chess-result-title">{result.winner === undefined ? "A gracious draw" : result.winner === me?.seat ? "Victory is yours" : "A worthy match"}</h2>
            {winner && <p className="chess-result__winner">Winner: {winner.display_name}</p>}
            <p id="chess-result-reason">{result.message}</p>
            <div className="chess-result__actions">
              <button type="button" className="eba-games__primary" disabled={rematchBusy || view.room.status !== "finished" || Boolean(me && view.state?.rematch.includes(me.seat))} onClick={onRematch}>
                {me && view.state?.rematch.includes(me.seat) ? "Rematch requested" : "Request rematch"}
              </button>
              <button type="button" onClick={() => setResultOpen(false)}>Close</button>
            </div>
            <small>Rematches begin when every player agrees.</small>
          </section>
        </div>
      )}
      {!chess && outcome && (
        <div key={outcome} className="lounge-celebration" role="status" aria-live="polite">
          <span className="lounge-celebration__spark" aria-hidden="true">✦</span>
          <strong>{result?.winner === undefined ? "A perfect match" : winner?.user_id === view.self ? "You win!" : `${winner?.display_name ?? "Your opponent"} wins!`}</strong>
          <span>{result?.winner === undefined ? "It’s a draw. One more round?" : "Three cheers for a beautiful game."}</span>
        </div>
      )}
    </>
  );
}
