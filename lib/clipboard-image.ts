const SUPPORTED_CLIPBOARD_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

function fileExtension(type: (typeof SUPPORTED_CLIPBOARD_IMAGE_TYPES)[number]): string {
  if (type === "image/jpeg") return "jpg";
  if (type === "image/webp") return "webp";
  return "png";
}

export async function readClipboardImageFile(): Promise<File> {
  if (typeof navigator === "undefined" || typeof navigator.clipboard?.read !== "function") {
    throw new Error("Nettleseren støtter ikke å lime inn bilder her. Ta eller velg et bilde i stedet.");
  }

  let clipboardItems: ClipboardItems;
  try {
    clipboardItems = await navigator.clipboard.read();
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      throw new Error("Nettleseren ga ikke tilgang til utklippstavlen. Tillat tilgang, eller ta eller velg et bilde i stedet.");
    }
    throw new Error("Utklippstavlen kunne ikke leses. Kopier bildet på nytt og prøv igjen.");
  }

  let containsUnsupportedImage = false;
  for (const item of clipboardItems) {
    if (item.types.some((type) => type.startsWith("image/"))) containsUnsupportedImage = true;
    const type = SUPPORTED_CLIPBOARD_IMAGE_TYPES.find((candidate) => item.types.includes(candidate));
    if (!type) continue;

    try {
      const blob = await item.getType(type);
      return new File([blob], `frontetikett.${fileExtension(type)}`, { type });
    } catch {
      throw new Error("Bildet i utklippstavlen kunne ikke leses. Kopier det på nytt og prøv igjen.");
    }
  }

  if (containsUnsupportedImage) {
    throw new Error("Bildet i utklippstavlen må være JPEG, PNG eller WebP.");
  }
  throw new Error("Utklippstavlen inneholder ikke et bilde. Kopier et bilde og prøv igjen.");
}
