import { gamesAdmin, gamesAuth, noStore } from "../../server";

export async function GET() {
  const auth = await gamesAuth();
  if (!auth) return Response.json({ error: "Sign in with an active Hub account." }, { status: 401, headers: noStore });
  const admin = gamesAdmin();
  if (!admin) return Response.json({ error: "Game invitations are temporarily unavailable." }, { status: 503, headers: noStore });
  const { data, error } = await admin.rpc("games_my_challenges", { p_actor: auth.user.id });
  if (error) return Response.json({ error: "Game invitations couldn’t be loaded." }, { status: 503, headers: noStore });
  return Response.json({ challenges: data ?? [] }, { headers: noStore });
}
