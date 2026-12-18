import { requireOverviewAccess } from "../../../access";
import { isClientId } from "../../directory";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { client } = await requireOverviewAccess();
  const { id } = await params;
  if (!isClientId(id)) return new Response("Not found", { status: 404, headers });
  const { data: asset } = await client.from("client_reference_assets").select("object_path,filename,content_type")
    .eq("id", id).maybeSingle();
  if (!asset) return new Response("Not found", { status: 404, headers });
  const { data, error } = await client.storage.from("client-reference-assets").download(asset.object_path);
  if (error || !data) return new Response("Not found", { status: 404, headers });
  const safeName = asset.filename.replace(/[\r\n"\\]/g, "_");
  return new Response(data, { headers: {
    ...headers,
    "Content-Type": asset.content_type,
    "Content-Disposition": `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(asset.filename)}`,
  } });
}
