export type ChallengeStatus = "pending" | "accepted" | "declined" | "expired";
export type ChallengeIdentity = { room_id: string; user_id: string };

export const DECLINED_CHALLENGE_VISIBLE_MS = 3500;
export const EXPIRED_CHALLENGE_VISIBLE_MS = 2000;
export const EXPIRED_CHALLENGE_FADE_MS = 300;

export function challengeIdentity(challenge: ChallengeIdentity) {
  return `${challenge.room_id}:${challenge.user_id}`;
}

export function declinedChallengeKey(userId: string, roomId: string, inviteeId: string) {
  return `eba-declined-challenge:${userId}:${roomId}:${inviteeId}`;
}

export function expiredChallengeKey(userId: string, challengeId: string) {
  return `eba-expired-challenge:${userId}:${challengeId}`;
}

export function uniqueChallenges<T extends ChallengeIdentity>(challenges: readonly T[]) {
  const unique = new Map<string, T>();
  for (const challenge of challenges) unique.set(challengeIdentity(challenge), challenge);
  return Array.from(unique.values());
}

export function advanceDeclineVisibleTime(elapsed: number, delta: number, isVisibleAndFocused: boolean) {
  return elapsed + (isVisibleAndFocused ? Math.max(0, delta) : 0);
}

export function shouldDismissDeclined(elapsed: number, persisted: boolean) {
  return persisted || elapsed >= DECLINED_CHALLENGE_VISIBLE_MS;
}

export function expiredChallengePhase(expiredAt: number, now: number) {
  const elapsed = Math.max(0, now - expiredAt);
  if (elapsed < EXPIRED_CHALLENGE_VISIBLE_MS) return "notice" as const;
  if (elapsed < EXPIRED_CHALLENGE_VISIBLE_MS + EXPIRED_CHALLENGE_FADE_MS) return "fading" as const;
  return "dismissed" as const;
}

export function challengeView(
  challenge: { invited_by: string; expires_at: string; status: ChallengeStatus },
  viewerId: string,
  now = Date.now(),
) {
  const status = challenge.status === "pending" && Date.parse(challenge.expires_at) <= now ? "expired" : challenge.status;
  const outgoing = challenge.invited_by === viewerId;
  const label = status === "accepted"
    ? "Accepted"
    : status === "declined"
      ? "Challenge declined"
      : status === "expired"
        ? "Challenge expired"
        : outgoing
          ? "Waiting for a response"
          : "Waiting for your response";
  return { status, outgoing, label } as const;
}

export function shouldShowChallenge(
  challenge: { invited_by: string; expires_at: string; status: ChallengeStatus },
  viewerId: string,
  dismissedDecline = false,
  recentlyExpired = false,
  now = Date.now(),
) {
  if (challengeView(challenge, viewerId, now).status === "expired" && !recentlyExpired) return false;
  return !(challenge.invited_by === viewerId && challenge.status === "declined" && dismissedDecline);
}
