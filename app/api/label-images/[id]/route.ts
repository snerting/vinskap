import { getLabelBucket } from "@/db/runtime";
import { labelImageUrl } from "@/lib/label-image-retention";
import { ensureAppUser, getAppUser, jsonError, requireCellarEditor, requireMember } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

type ImageRow = {
  id: string;
  cellarId: string;
  r2Key: string;
  mimeType: string;
  usedAsOverview: number;
};

async function authorizedImage(id: string) {
  const user = await getAppUser();
  if (!user) return { response: Response.json({ error: "Du må logge inn." }, { status: 401 }) };
  const database = await ensureAppUser(user);
  const image = await database.prepare(`SELECT id, cellar_id AS cellarId, r2_key AS r2Key,
    mime_type AS mimeType,
    EXISTS(SELECT 1 FROM wine_products p
      WHERE p.cellar_id = label_images.cellar_id AND p.image_url = ?) AS usedAsOverview
    FROM label_images WHERE id = ? LIMIT 1`)
    .bind(labelImageUrl(id), id)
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
    await requireCellarEditor(authorized.database, authorized.user.userId, authorized.image.cellarId);
    if (authorized.image.usedAsOverview) {
      return Response.json({ error: "Bildet brukes som oversiktsbilde for en vin." }, { status: 409 });
    }
    await getLabelBucket().delete(authorized.image.r2Key);
    await authorized.database.prepare("DELETE FROM label_images WHERE id = ? AND cellar_id = ?")
      .bind(id, authorized.image.cellarId)
      .run();
    return Response.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
