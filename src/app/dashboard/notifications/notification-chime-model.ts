export function isActivelyViewingNotifiedConversation(
  notificationConversationId: string | null | undefined,
  activeConversationId: string | null,
  visible: boolean,
  focused: boolean,
) {
  return Boolean(
    notificationConversationId &&
    activeConversationId === notificationConversationId &&
    visible &&
    focused,
  );
}

export function hasUnviewedNotification(
  notifications: { conversationId: string | null }[],
  activeConversationId: string | null,
  visible: boolean,
  focused: boolean,
) {
  return notifications.some((item) => !isActivelyViewingNotifiedConversation(
    item.conversationId,
    activeConversationId,
    visible,
    focused,
  ));
}

// The initial snapshot is not a new alert. Later, exact receipt IDs (rather
// than one latest ID) prevent a burst from sounding only once or skipping an
// unlocked, late-arriving notification. IDs are scoped to the signed-in user.
export type SoundReceipts={floor:number;handled:number[]};
export function parseSoundReceipts(raw:string|null,initialFloor:number):SoundReceipts{
  const floor=Number.isSafeInteger(initialFloor)&&initialFloor>=0?initialFloor:0;
  try{
    const parsed=raw===null?null:JSON.parse(raw);
    if(parsed&&Number.isSafeInteger(parsed.floor)&&parsed.floor>=0&&Array.isArray(parsed.handled)){
      return {floor:parsed.floor,handled:[...new Set<number>((parsed.handled as unknown[]).filter((id):id is number=>typeof id==="number"&&Number.isSafeInteger(id)&&id>0))].slice(-512)};
    }
  }catch{}
  return {floor,handled:[]};
}
export function notificationSoundCandidates(receipts:SoundReceipts,incoming:{id:number}[]){
  const handled=new Set(receipts.handled);
  return [...new Set(incoming.map(item=>item.id).filter(id=>Number.isSafeInteger(id)&&id>receipts.floor&&!handled.has(id)))].sort((a,b)=>a-b);
}
export function recordSoundReceipts(receipts:SoundReceipts,ids:number[]):SoundReceipts{
  const handled=[...new Set([...receipts.handled,...ids.filter(id=>Number.isSafeInteger(id)&&id>0)])].sort((a,b)=>a-b);
  const removed=handled.slice(0,Math.max(0,handled.length-512));
  return {floor:Math.max(receipts.floor,removed.at(-1)??0),handled:handled.slice(-512)};
}
