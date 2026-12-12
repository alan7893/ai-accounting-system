/**
 * Phone photos are often 2–4 MB. Uploading that on mobile data is most of the
 * wait before the AI can read a receipt. Large photos are resized in the
 * browser before upload; text stays sharp at 2000px on the long side.
 */

export const SHRINK_MIN_BYTES = 1_200_000;
export const SHRINK_MAX_SIDE = 2000;
export const SHRINK_QUALITY = 0.85;

const SHRINKABLE = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif"]);

export function shouldShrink(type: string, size: number): boolean {
  return SHRINKABLE.has(type.toLowerCase()) && size >= SHRINK_MIN_BYTES;
}

/** Size that fits inside maxSide on the long side, keeping the shape. */
export function fitWithin(width: number, height: number, maxSide = SHRINK_MAX_SIDE): { width: number; height: number } {
  const long = Math.max(width, height);
  if (long <= maxSide) return { width, height };
  const scale = maxSide / long;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export function jpegName(name: string): string {
  const base = name.replace(/\.[^.]+$/, "") || "photo";
  return `${base}.jpg`;
}

/** Returns a smaller JPEG, or the original file if it is small, not a photo, or can't be decoded. */
export async function shrinkImage(file: File): Promise<File> {
  if (typeof window === "undefined" || !shouldShrink(file.type, file.size)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const size = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", SHRINK_QUALITY),
    );
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  }
}
