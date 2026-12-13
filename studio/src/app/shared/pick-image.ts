// Picks a picture from the person's files and keeps it small: drawn down to
// fit `max` (never up), as a data: URL to keep in the project. A card is
// a few hundred pixels at most on any screen; a 4000-pixel photo kept whole
// would be most of a project's size for nothing.

export async function pickImage(max: { width: number; height: number }): Promise<string | null> {
  const file = await new Promise<File | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
  return file ? shrinkImage(file, max) : null;
}

/** A picture drawn down to fit `max`, as a data: URL - PNG, so line art and transparency survive. */
export async function shrinkImage(file: Blob, max: { width: number; height: number }): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const w = image.naturalWidth || max.width;
    const h = image.naturalHeight || max.height;
    const k = Math.min(1, max.width / w, max.height / h);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    const pen = canvas.getContext('2d')!;
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** How much of the project a data: URL is: "42 KB". */
export function dataSize(url: string): string {
  const bytes = Math.round((url.length - url.indexOf(',') - 1) * 0.75);
  return bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`;
}
