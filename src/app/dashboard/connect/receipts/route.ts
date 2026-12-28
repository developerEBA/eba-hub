import { requireOverviewAccess } from "../../access";

const headers = { "Cache-Control": "private, no-store" };
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return new Response(null, { status: 403, headers });
  try {
    const { client, user } = await requireOverviewAccess();
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return new Response(null, { status: 415, headers });
    const declared = request.headers.get("content-length");
    if (declared !== null && (!/^\d+$/.test(declared) || Number(declared)>5000)) return new Response(null, { status: 413, headers });
    const reader=request.body?.getReader();
    if(!reader)return new Response(null,{status:400,headers});
    let bytes=0; const chunks:Uint8Array[]=[];
    try {
      while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>5000){await reader.cancel();return new Response(null,{status:413,headers})}chunks.push(value)}
    } finally {reader.releaseLock()}
    const combined=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){combined.set(chunk,offset);offset+=chunk.byteLength}
    const text=new TextDecoder("utf-8",{fatal:true}).decode(combined);
    const { kind, messageIds, expectedUserId } = JSON.parse(text);
    if (expectedUserId !== undefined && expectedUserId !== user.id) return new Response(null, { status: 403, headers });
    if (!["delivered", "read", "listened"].includes(kind) || !Array.isArray(messageIds) || messageIds.length > 200
      || messageIds.some(id => !Number.isSafeInteger(id) || id < 1)) return new Response(null, { status: 400, headers });
    const { error } = await client.rpc("connect_ack_message_receipts", { p_kind: kind, p_message_ids: [...new Set(messageIds)] });
    if (error) return new Response(null, { status: 403, headers });
    return Response.json({ ok: true }, { headers });
  } catch { return new Response(null, { status: 400, headers }); }
}
