import "server-only";
import { createECDH, createHmac, createPrivateKey, randomBytes, sign, createCipheriv } from "node:crypto";

type Keys = { p256dh: string; auth_key: string };
type PushJob = { outbox_id: number; claim_token: string; endpoint: string; p256dh: string; auth_key: string; kind: string; title: string; body: string; target_path: string; unread_messages: number; unread_notifications?: number; notification_id?: number; recipient_id?: string };
const b64u=(value:Buffer|string)=>Buffer.from(value).toString("base64url");
const decode=(value:string)=>Buffer.from(value,"base64url");
function hkdf(salt:Buffer,ikm:Buffer,info:Buffer,length:number){
  const prk=createHmac("sha256",salt).update(ikm).digest(); let prior=Buffer.alloc(0),out=Buffer.alloc(0),i=1;
  while(out.length<length){prior=createHmac("sha256",prk).update(Buffer.concat([prior,info,Buffer.from([i++])])).digest();out=Buffer.concat([out,prior]);}
  return out.subarray(0,length);
}
function vapidToken(endpoint:string){
  const publicRaw=decode(process.env.WEB_PUSH_VAPID_PUBLIC_KEY??""),privateRaw=decode(process.env.WEB_PUSH_VAPID_PRIVATE_KEY??""),subject=process.env.WEB_PUSH_VAPID_SUBJECT??"";
  if(publicRaw.length!==65||privateRaw.length!==32||!/^mailto:|^https:\/\//.test(subject))throw Error("web_push_configuration");
  const jwk={kty:"EC",crv:"P-256",x:b64u(publicRaw.subarray(1,33)),y:b64u(publicRaw.subarray(33,65)),d:b64u(privateRaw),ext:true};
  const header=b64u(JSON.stringify({typ:"JWT",alg:"ES256"})),payload=b64u(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+12*60*60,sub:subject})),unsigned=`${header}.${payload}`;
  const signature=sign("sha256",Buffer.from(unsigned),{key:createPrivateKey({key:jwk,format:"jwk"}),dsaEncoding:"ieee-p1363"});
  return `${unsigned}.${b64u(signature)}`;
}
function encrypt(payload:Buffer,keys:Keys){
  const clientPublic=decode(keys.p256dh),auth=decode(keys.auth_key);
  if(clientPublic.length!==65||auth.length<16)throw Error("web_push_subscription_invalid");
  const ephemeral=createECDH("prime256v1");ephemeral.generateKeys();const serverPublic=ephemeral.getPublicKey(),shared=ephemeral.computeSecret(clientPublic);
  const authInfo=Buffer.concat([Buffer.from("WebPush: info\0"),clientPublic,serverPublic]);
  const ikm=hkdf(auth,shared,authInfo,32),salt=randomBytes(16),cek=hkdf(salt,ikm,Buffer.from("Content-Encoding: aes128gcm\0"),16),nonce=hkdf(salt,ikm,Buffer.from("Content-Encoding: nonce\0"),12);
  const cipher=createCipheriv("aes-128-gcm",cek,nonce);const encrypted=Buffer.concat([cipher.update(Buffer.concat([payload,Buffer.from([2])])),cipher.final(),cipher.getAuthTag()]);
  const header=Buffer.alloc(21);salt.copy(header,0);header.writeUInt32BE(4096,16);header[20]=serverPublic.length;
  return Buffer.concat([header,serverPublic,encrypted]);
}
function trustedEndpoint(raw:string){
  const u=new URL(raw);if(u.protocol!=="https:"||u.username||u.password)throw Error("web_push_endpoint_invalid");
  const h=u.hostname.toLowerCase();if(!(h==="fcm.googleapis.com"||h.endsWith(".push.services.mozilla.com")||h.endsWith(".notify.windows.com")||h==="web.push.apple.com"||h.endsWith(".push.apple.com")))throw Error("web_push_endpoint_invalid");return u;
}
export async function sendWebPush(job:PushJob){
  const endpoint=trustedEndpoint(job.endpoint);
  const data:{id:number;title:string;body:string;path:string;kind:string;unreadMessages:number;unreadNotifications?:number;notificationId?:number;recipientId?:string}={id:job.outbox_id,title:"EBA Hub",body:job.body,path:job.target_path,kind:job.kind,unreadMessages:Number(job.unread_messages)||0};
  if(Number.isSafeInteger(job.unread_notifications)&&Number(job.unread_notifications)>=0)data.unreadNotifications=Number(job.unread_notifications);
  if(job.kind!=="good_vibes"&&Number.isSafeInteger(Number(job.notification_id))&&Number(job.notification_id)>0)data.notificationId=Number(job.notification_id);
  if(job.recipient_id)data.recipientId=job.recipient_id;
  const payload=Buffer.from(JSON.stringify(data));
  const response=await fetch(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),headers:{
    "Content-Type":"application/octet-stream","Content-Encoding":"aes128gcm","TTL":"86400","Urgency":job.kind==="badge"||job.kind==="good_vibes"?"normal":"high",
    "Authorization":`vapid t=${vapidToken(endpoint.href)}, k=${process.env.WEB_PUSH_VAPID_PUBLIC_KEY}`,
  },body:encrypt(payload,{p256dh:job.p256dh,auth_key:job.auth_key})});
  return response.status;
}
