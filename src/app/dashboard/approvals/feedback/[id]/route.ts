import { requireOverviewAccess } from "../../../access";
import { isRequestId } from "../../review";
import { feedbackBucket, isFeedbackAudio, isFeedbackVideo, type FeedbackAsset } from "../../reviewer-feedback-contract";
import { audioByteRange } from "../../reviewer-feedback-range";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { client } = await requireOverviewAccess();
  const { id } = await params;
  const url = new URL(request.url);
  const fileId = url.searchParams.get("file") ?? "";
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin", "Content-Security-Policy": "default-src 'none'; sandbox" };
  const missing = () => new Response(null, { status: 404, headers });
  if (!isRequestId(id) || !isRequestId(fileId)) return missing();
  const { data, error } = await client.from("approval_review_feedback").select("files").eq("request_id", id).maybeSingle();
  if (error || !Array.isArray(data?.files)) return missing();
  const asset = (data.files as FeedbackAsset[]).find(file => file.id === fileId);
  if (!asset) return missing();
  // The session-scoped Storage policy checks the same committed metadata and
  // the same approval request RLS as the metadata query above.
  const { data: file, error: downloadError } = await client.storage.from(feedbackBucket).download(asset.path);
  if (downloadError || !file || file.size !== asset.bytes) return missing();
  const inline = url.searchParams.has("play") && (isFeedbackAudio(asset.mime) || isFeedbackVideo(asset.mime));
  const responseHeaders = {
    ...headers,
    "Content-Type": inline ? asset.mime : "application/octet-stream",
    "Content-Disposition": (inline ? "inline" : "attachment") + "; filename*=UTF-8''" + encodeURIComponent(asset.name),
    "Content-Length": String(file.size),
    ...(inline ? { "Accept-Ranges": "bytes" } : {}),
  };
  if (inline && request.headers.has("range")) {
    const range = audioByteRange(request.headers.get("range") ?? "", file.size);
    if (!range) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${file.size}` } });
    return new Response(file.slice(range.start, range.end + 1, asset.mime), {
      status: 206, headers: { ...responseHeaders, "Content-Length": String(range.end - range.start + 1), "Content-Range": `bytes ${range.start}-${range.end}/${file.size}` },
    });
  }
  return new Response(file, { headers: responseHeaders });
}
