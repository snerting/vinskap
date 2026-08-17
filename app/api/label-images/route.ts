import { getLabelBucket } from "@/db/runtime";
import { detectImageMime, extensionForMime, MAX_SERVER_IMAGE_BYTES, sha256Hex } from "@/lib/label-image-security";
import { normalizeBarcode } from "@/lib/wine-logic";
import { ensureAppUser, getAppUser, jsonError, requireCellarEditor } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

const LABEL_SESSION_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function labelSessionKey(value: string): string | null {
  return LABEL_SESSION_PATTERN.test(value) ? `label-session:${value.toLowerCase()}` : null;
}

function value(form: FormData, key: string, maximum = 100): string {
  const entry = form.get(key);
  return typeof entry === "string" ? entry.trim().slice(0, maximum) : "";
}

function integer(value: string, maximum = 10_000): number | null {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= maximum ? number : null;
}

export async function POST(request: Request) {
  try {
    const user = await getAppUser();
    if (!user) return Response.json({ error: "Du må logge inn." }, { status: 401 });
    const database = await ensureAppUser(user);
    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_SERVER_IMAGE_BYTES + 50_000) {
      return Response.json({ error: "Bildet er for stort." }, { status: 413 });
    }
    const form = await request.formData();
    const cellarId = value(form, "cellarId", 80);
    await requireCellarEditor(database, user.userId, cellarId);
    const rawBarcode = value(form, "barcode", 40);
    const rawLabelSessionId = value(form, "labelSessionId", 60);
    const barcode = rawBarcode ? normalizeBarcode(rawBarcode) : null;
    if (rawBarcode && !barcode) return Response.json({ error: "Strekkoden er ugyldig." }, { status: 400 });
    if (rawBarcode && rawLabelSessionId) {
      return Response.json({ error: "Bildet kunne ikke knyttes til flasken. Start på nytt og prøv igjen." }, { status: 400 });
    }
    const sessionKey = rawBarcode ? null : labelSessionKey(rawLabelSessionId);
    if (!barcode && !sessionKey) {
      return Response.json({ error: "Vi mistet koblingen til etikettbildet. Gå tilbake og ta bildet på nytt." }, { status: 400 });
    }
    const imageLinkKey = barcode ?? sessionKey;
    const labelType = value(form, "labelType", 20);
    if (!(["front", "back", "extra"] as const).includes(labelType as "front" | "back" | "extra")) {
      return Response.json({ error: "Bildetypen er ugyldig." }, { status: 400 });
    }
    const image = form.get("image");
    if (!(image instanceof File) || image.size < 1 || image.size > MAX_SERVER_IMAGE_BYTES) {
      return Response.json({ error: "Velg et gyldig bilde under 5 MB." }, { status: 400 });
    }
    const bytes = await image.arrayBuffer();
    const mimeType = detectImageMime(new Uint8Array(bytes));
    if (!mimeType) return Response.json({ error: "Filinnholdet må være JPEG, PNG eller WebP." }, { status: 415 });

    const id = crypto.randomUUID();
    const sha256 = await sha256Hex(bytes);
    const r2Key = `${cellarId}/labels/${new Date().toISOString().slice(0, 7)}/${id}.${extensionForMime(mimeType)}`;
    const bucket = getLabelBucket();
    await bucket.put(r2Key, bytes, {
      httpMetadata: { contentType: mimeType, cacheControl: "private, no-store" },
      customMetadata: { cellarId, uploadedBy: user.userId, labelType, sha256 },
    });

    try {
      await database.prepare(`INSERT INTO label_images
        (id, cellar_id, uploaded_by, barcode, r2_key, label_type, size_bytes, mime_type, sha256, width, height)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`) 
        .bind(
          id,
          cellarId,
          user.userId,
          imageLinkKey,
          r2Key,
          labelType,
          image.size,
          mimeType,
          sha256,
          integer(value(form, "width", 8)),
          integer(value(form, "height", 8)),
        )
        .run();
    } catch (error) {
      await bucket.delete(r2Key);
      throw error;
    }

    return Response.json({
      id,
      labelType,
      sizeBytes: image.size,
      mimeType,
      sha256,
      url: `/api/label-images/${encodeURIComponent(id)}`,
    }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
