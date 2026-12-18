"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { gameCatalog, type GameId } from "./catalog";
import { GameArt } from "./game-art";
import type { PersonalRecord } from "./record";
import type { GameChallenge } from "./server";
import { advanceDeclineVisibleTime, challengeIdentity, challengeView, declinedChallengeKey, EXPIRED_CHALLENGE_FADE_MS, EXPIRED_CHALLENGE_VISIBLE_MS, expiredChallengeKey, shouldDismissDeclined, shouldShowChallenge, uniqueChallenges } from "./challenge-model";

const declineListeners=new Set<()=>void>();
function subscribeDeclines(listener:()=>void){declineListeners.add(listener);const onStorage=()=>listener();window.addEventListener("storage",onStorage);return()=>{declineListeners.delete(listener);window.removeEventListener("storage",onStorage)}}
function publishDeclines(){for(const listener of declineListeners)listener()}
function declinedSnapshot(userId:string,keys:string[]){try{return keys.filter(key=>{const [room,invitee]=key.split(":");return localStorage.getItem(declinedChallengeKey(userId,room??"",invitee??""))==="1"}).join("|")}catch{return ""}}
function expiredSnapshot(userId:string,keys:string[]){try{return keys.filter(key=>localStorage.getItem(expiredChallengeKey(userId,key))==="1").sort().join("|")}catch{return ""}}
function persistExpiredChallenge(userId:string,key:string){try{localStorage.setItem(expiredChallengeKey(userId,key),"1");publishDeclines()}catch{}}

export function RoomLink({
  room,
  children,
  className,
}: {
  room: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      className={className}
      href={`/dashboard/games?room=${room}`}
      prefetch={false}
      onNavigate={(event) => {
        event.preventDefault();
        window.history.pushState(null, "", `/dashboard/games?room=${room}`);
      }}
    >
      {children}
    </Link>
  );
}

export function GameInvitations({ challenges, userId, onChanged, error = false, retrying = false, onRetry }: { challenges: GameChallenge[]; userId: string; onChanged: () => void; error?: boolean; retrying?: boolean; onRetry?: () => void }) {
  const uniqueRecords = useMemo(() => uniqueChallenges(challenges), [challenges]);
  const challengeIds = useMemo(() => uniqueRecords.map(challengeIdentity), [uniqueRecords]);
  const challengeIdList = challengeIds.join("|");
  const declinedKeys = useMemo(() => uniqueRecords.filter((challenge) => challenge.invited_by === userId && challenge.status === "declined").map(challengeIdentity).sort(), [uniqueRecords,userId]).join("|");
  const declinedIds=declinedKeys?declinedKeys.split("|"):[];
  const dismissedSnapshot=useSyncExternalStore(subscribeDeclines,()=>declinedSnapshot(userId,declinedIds),()=>"");
  const dismissed=useMemo(()=>new Set(dismissedSnapshot?dismissedSnapshot.split("|"):[]),[dismissedSnapshot]);
  const expiredDismissalSnapshot=useSyncExternalStore(subscribeDeclines,()=>expiredSnapshot(userId,challengeIds),()=>"");
  const dismissedExpired=useMemo(()=>new Set(expiredDismissalSnapshot?expiredDismissalSnapshot.split("|"):[]),[expiredDismissalSnapshot]);
  const activePending=useRef(new Set<string>());
  const seenExpired=useRef(new Set<string>());
  const transientTimers=useRef(new Set<number>());
  const [recentlyExpired,setRecentlyExpired]=useState<Record<string,number>>({});
  const [fadingExpired,setFadingExpired]=useState<Set<string>>(()=>new Set());
  const beginExpiry=useCallback((key:string,expiresAt=Date.now())=>{
    if(!activePending.current.has(key)||seenExpired.current.has(key))return;
    activePending.current.delete(key);
    seenExpired.current.add(key);
    persistExpiredChallenge(userId,key);
    const elapsed=Math.max(0,Date.now()-expiresAt);
    if(document.visibilityState!=="visible"||!document.hasFocus()||elapsed>=EXPIRED_CHALLENGE_VISIBLE_MS+EXPIRED_CHALLENGE_FADE_MS)return;
    setRecentlyExpired(current=>current[key]!==undefined?current:{...current,[key]:expiresAt});
    const fadeTimer=window.setTimeout(()=>{
      transientTimers.current.delete(fadeTimer);
      setFadingExpired(current=>new Set(current).add(key));
    },Math.max(0,EXPIRED_CHALLENGE_VISIBLE_MS-elapsed));
    const removeTimer=window.setTimeout(()=>{
      transientTimers.current.delete(removeTimer);
      setRecentlyExpired(current=>{const next={...current};delete next[key];return next});
      setFadingExpired(current=>{const next=new Set(current);next.delete(key);return next});
    },Math.max(0,EXPIRED_CHALLENGE_VISIBLE_MS+EXPIRED_CHALLENGE_FADE_MS-elapsed));
    transientTimers.current.add(fadeTimer);
    transientTimers.current.add(removeTimer);
  },[userId]);
  useEffect(()=>()=>{for(const timer of transientTimers.current)window.clearTimeout(timer);transientTimers.current.clear()},[]);
  useEffect(()=>{
    const timers:number[]=[];
    const now=Date.now();
    for(const challenge of uniqueRecords){
      const key=challengeIdentity(challenge);
      if(dismissedExpired.has(key))continue;
      const status=challengeView(challenge,userId,now).status;
      if(status==="expired"){
        if(activePending.current.has(key))beginExpiry(key,Date.parse(challenge.expires_at));
        else persistExpiredChallenge(userId,key);
        continue;
      }
      if(challenge.status==="pending"){
        activePending.current.add(key);
        const expiresAt=Date.parse(challenge.expires_at);
        timers.push(window.setTimeout(()=>beginExpiry(key,expiresAt),Math.max(0,expiresAt-now)));
      }else activePending.current.delete(key);
    }
    return()=>{for(const timer of timers)window.clearTimeout(timer)};
  },[beginExpiry,challengeIdList,dismissedExpired,uniqueRecords,userId]);
  useEffect(()=>{
    const keys=declinedKeys?declinedKeys.split("|"):[];
    if(!keys.length)return;
    const storageKey=(key:string)=>{const [room,invitee]=key.split(":");return declinedChallengeKey(userId,room??"",invitee??"")};
    let elapsed=0,last=0;
    const tick=()=>{
      const now=Date.now();
      if(document.visibilityState==="visible"&&document.hasFocus()){
        if(last)elapsed=advanceDeclineVisibleTime(elapsed,now-last,true);
        last=now;
        if(shouldDismissDeclined(elapsed,false)){
          try{for(const key of keys)localStorage.setItem(storageKey(key),"1");publishDeclines()}catch{ }
          clearInterval(timer);
        }
      } else last=0;
    };
    const timer=setInterval(tick,250);
    document.addEventListener("visibilitychange",tick);window.addEventListener("focus",tick);window.addEventListener("blur",tick);
    return()=>{clearInterval(timer);document.removeEventListener("visibilitychange",tick);window.removeEventListener("focus",tick);window.removeEventListener("blur",tick)};
  },[declinedKeys,userId]);
  const visibleChallenges = uniqueRecords.filter((challenge) => {
    const key=challengeIdentity(challenge);
    const isRecentlyExpired=recentlyExpired[key]!==undefined;
    if(dismissedExpired.has(key)&&!isRecentlyExpired)return false;
    return shouldShowChallenge(challenge,userId,dismissed.has(key),isRecentlyExpired);
  });
  if(!error&&!visibleChallenges.length)return null;
  return (
    <section id="game-challenges" className="lounge-invitations" aria-label="Game challenges" aria-live="polite">
      {error ? <div className="lounge-notice" role="alert"><p>Game invitations couldn’t be loaded. Try again.</p><button type="button" onClick={onRetry} disabled={retrying}>{retrying ? "Checking…" : "Try again"}</button></div>
        : visibleChallenges.map((challenge) => {
        const key=challengeIdentity(challenge);
        const { outgoing: sender, status, label } = challengeView(challenge,userId);
        const expiredAt=recentlyExpired[key];
        return <article className={`lounge-invitation${fadingExpired.has(key)?" lounge-invitation--fading":""}`} data-expiring={expiredAt!==undefined||undefined} key={key}>
          <div className="lounge-invitation__art"><GameArt game={challenge.game as GameId} /></div>
          <div><h2>{sender ? "Challenge sent" : status === "pending" ? "You’re invited" : "Game challenge"}</h2>
            <p><strong>{sender ? challenge.invitee_name : challenge.host_name}</strong> · <strong>{gameCatalog.find((game) => game.id === challenge.game)?.name ?? "Game"}</strong></p>
            <p className="lounge-invitation__status" data-status={status}>{label}</p>
          </div>
          {status === "pending" && !sender ? <ChallengeResponse roomId={challenge.room_id} onChanged={onChanged} />
            : status === "accepted" ? <RoomLink room={challenge.room_id} className="eba-games__primary">Open game</RoomLink>
              : null}
        </article>;
      })}
    </section>
  );
}

function ChallengeResponse({ roomId, onChanged }: { roomId: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function respond(decision: "accept-invitation" | "decline-invitation") {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/dashboard/games/api/${roomId}`, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({command:decision,requestId:crypto.randomUUID()}) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Challenge response failed.");
      onChanged();
      if (result.status === "full") { setError("The room filled before you could accept. This invitation has expired."); return; }
      if (result.status === "accepted") window.history.pushState(null,"",`/dashboard/games?room=${roomId}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Challenge response failed."); }
    finally { setBusy(false); }
  }
  return <div className="lounge-invitation__actions"><button type="button" className="eba-games__primary" disabled={busy} onClick={() => void respond("accept-invitation")}>{busy ? "Saving…" : "Accept"}</button><button type="button" disabled={busy} onClick={() => void respond("decline-invitation")}>Decline</button>{error&&<span role="alert">{error}</span>}</div>;
}

export function PersonalGameRecord() {
  const [record, setRecord] = useState<PersonalRecord | null>(null);
  const [error, setError] = useState(false),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/dashboard/games/api/record", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Record unavailable");
        const value = (await response.json()) as PersonalRecord;
        if (!controller.signal.aborted) {
          setRecord(value);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    })();
    return () => controller.abort();
  }, [attempt]);
  return (
    <section className="lounge-record" aria-labelledby="personal-record-title">
      <header>
        <h2 id="personal-record-title">Your record</h2>
        <span aria-hidden="true">♜</span>
      </header>
      {error ? (
        <div className="lounge-record__empty">
          <p>Your record couldn’t be loaded.</p>
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </button>
        </div>
      ) : !record ? (
        <p className="lounge-record__empty" role="status">
          Loading your recent rounds…
        </p>
      ) : (
        <>
          <dl className="lounge-record__totals">
            <div>
              <dt>Wins</dt>
              <dd>{record.wins}</dd>
            </div>
            <div>
              <dt>Losses</dt>
              <dd>{record.losses}</dd>
            </div>
            <div>
              <dt>Draws</dt>
              <dd>{record.draws}</dd>
            </div>
          </dl>
          <div className="lounge-record__streak" data-kind={record.streakKind}>
            <span>Current streak</span>
            <strong>
              {record.streak
                ? `${record.streak} ${record.streakKind === "win" ? (record.streak === 1 ? "win" : "wins") : record.streakKind === "loss" ? (record.streak === 1 ? "loss" : "losses") : record.streak === 1 ? "draw" : "draws"}`
                : "A fresh start"}
            </strong>
          </div>
          {record.played ? (
            <>
              <div className="lounge-record__recent">
                <span>Latest rounds</span>
                <ol aria-label="Recent rounds, newest first">
                  {record.recent.map((outcome, index) => (
                    <li
                      key={index}
                      data-outcome={outcome}
                      title={outcome}
                      aria-label={`${index === 0 ? "Latest round" : `Round ${index + 1}`}: ${outcome}`}
                    >
                      {outcome === "win" ? "W" : outcome === "loss" ? "L" : "D"}
                    </li>
                  ))}
                </ol>
              </div>
              <p className="lounge-record__note">
                Best win streak: {record.bestWinStreak} · Recent {record.played} verified rounds
              </p>
            </>
          ) : (
            <p className="lounge-record__note">Your first completed match starts your story.</p>
          )}
        </>
      )}
    </section>
  );
}

export function LoungeWelcome() {
  return (
    <section className="lounge-welcome" aria-label="Welcome to the lounge">
      <div>
        <h2>Choose a game</h2>
        <p>Invite colleagues to play.</p>
        <a href="#lounge-library-title">
          Find your next game <span aria-hidden="true">↗</span>
        </a>
      </div>
      <div className="lounge-welcome__art" aria-hidden="true">
        <Image
          src="/games/clubhouse.webp"
          alt=""
          width={640}
          height={427}
          sizes="(max-width: 550px) 180px, 360px"
        />
      </div>
    </section>
  );
}
