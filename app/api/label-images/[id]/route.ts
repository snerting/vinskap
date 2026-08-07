import { getLabelBucket } from "@/db/runtime";
import { ensureAppUser, getAppUser, jsonError, requireMember } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

type ImageRow = { id: string; cellarId: string; r2Key: string; mimeType: string; analysisRunId: string | null; analysisStatus: string | null };

async function authorizedImage(id: string) {
  const user = await getAppUser();
  if (!user) return { response: Response.json({ error: "Du må logge inn." }, { status: 401 }) };
  const database = await ensureAppUser(user);
  const image = await database.prepare(`SELECT id, cellar_id AS cellarId, r2_key AS r2Key,
    mime_type AS mimeType, analysis_run_id AS analysisRunId,
    (SELECT status FROM identification_runs WHERE id = label_images.analysis_run_id) AS analysisStatus
    FROM label_images WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<ImageRow>();
  if (!image) return { response: Response.json({ error: "Bildet finnes ikke." }, { status: 404 }) };
  await requireMember(database, user.userId, image.cellarId);
  return { user, database, image };
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const authorized = await authorizedImage(id);
    if ("response" in authorized) return authorized.response;
    const object = await getLabelBucket().get(authorized.image.r2Key);
    if (!object) return Response.json({ error: "Bildet finnes ikke." }, { status: 404 });
    return new Response(object.body, {
      headers: {
        "content-type": authorized.image.mimeType,
        "cache-control": "private, no-store",
        "content-security-policy": "default-src 'none'",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const authorized = await authorizedImage(id);
    if ("response" in authorized) return authorized.response;
    if (authorized.image.analysisRunId && authorized.image.analysisStatus !== "failed") {
      return Response.json({ error: "Bildet er allerede knyttet til en analyse." }, { status: 409 });
    }
    await authorized.database.prepare("DELETE FROM label_images WHERE id = ? AND cellar_id = ?")
      .bind(id, authorized.image.cellarId)
      .run();
    await getLabelBucket().delete(authorized.image.r2Key);
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
