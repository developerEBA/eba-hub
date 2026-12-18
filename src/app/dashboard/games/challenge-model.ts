export type ChallengeStatus = "pending" | "accepted" | "declined" | "expired";
export const DECLINED_CHALLENGE_VISIBLE_MS=3500;
export function declinedChallengeKey(userId:string,roomId:string,inviteeId:string){return `eba-declined-challenge:${userId}:${roomId}:${inviteeId}`}
export function advanceDeclineVisibleTime(elapsed:number,delta:number,isVisibleAndFocused:boolean){return elapsed+(isVisibleAndFocused?Math.max(0,delta):0)}
export function shouldDismissDeclined(elapsed:number,persisted:boolean){return persisted||elapsed>=DECLINED_CHALLENGE_VISIBLE_MS}
export function shouldShowChallenge(challenge: { invited_by: string; status: ChallengeStatus }, viewerId: string, dismissed = false) {
  return !(challenge.invited_by === viewerId && challenge.status === "declined" && dismissed);
}
export function challengeView(challenge: { invited_by: string; expires_at: string; status: ChallengeStatus }, viewerId: string, now = Date.now()) {
  const status = challenge.status === "pending" && Date.parse(challenge.expires_at) <= now ? "expired" : challenge.status;
  const outgoing = challenge.invited_by === viewerId;
  const label = status === "accepted" ? "Accepted" : status === "declined" ? "Challenge declined" : status === "expired" ? "Expired" : outgoing ? "Waiting for a response" : "Waiting for your response";
  return { status, outgoing, label } as const;
}
