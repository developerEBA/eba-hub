"use client";

import { useActionState } from "react";
import { uploadClientAsset } from "./actions";

const types = [
  ["logo", "Logo"], ["photo", "Profile or brand photo"], ["design_file", "Design file (PDF or image)"], ["background", "Approved background"], ["brand_guide", "Brand guide"],
  ["brand_asset", "Brand asset"], ["media_kit", "Media kit"], ["portfolio", "Portfolio"], ["reference", "Reference"],
];

export function ClientAssetUpload({ clientId }: { clientId: string }) {
  const [message, action, pending] = useActionState(uploadClientAsset.bind(null, clientId), null);
  return <form action={action} className="eba-client-reference__upload">
    <label>Asset type<select name="asset_type" defaultValue="brand_asset"><option value="" disabled>Choose a type</option>{types.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
    <label>File (PDF or image, up to 10 MB)<input name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required /></label>
    <button type="submit" disabled={pending}>{pending ? "Uploading…" : "Upload asset"}</button>
    {message && <p role="status">{message}</p>}
  </form>;
}
