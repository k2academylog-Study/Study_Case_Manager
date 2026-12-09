import { getCloudflareContext } from "@opennextjs/cloudflare";

const maxPixels = 40_000_000;
const maxSide = 1800;
const quality = 86;

function imagesBinding() {
  try {
    return getCloudflareContext().env.IMAGES;
  } catch {
    return undefined;
  }
}

function animatedPng(bytes: Buffer) {
  // APNG declares animation in an acTL chunk before the first IDAT chunk.
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    if (type === "acTL") return true;
    if (type === "IDAT") return false;
    offset += bytes.readUInt32BE(offset) + 12;
  }
  throw new Error("Missing PNG image data.");
}

function webpPixels(bytes: Buffer) {
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) !== bytes.length - 8) {
    throw new Error("Invalid WebP container.");
  }
  // Preserve WebP pixels and transparency. Omit any metadata the encoder retained.
  const parts = [Buffer.from(bytes.subarray(0, 12))];
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) throw new Error("Invalid WebP chunk.");
    const type = bytes.toString("ascii", offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const end = offset + 8 + length + (length % 2);
    if (end > bytes.length || (type === "VP8X" && length !== 10)) throw new Error("Invalid WebP chunk.");
    if (type === "ANIM" || type === "ANMF") return null;
    if (["VP8 ", "VP8L", "ALPH", "VP8X"].includes(type)) {
      const chunk = Buffer.from(bytes.subarray(offset, end));
      if (type === "VP8X") {
        if (chunk[8] & 0x02) return null;
        chunk[8] &= 0x10; // Keep the alpha flag.
      }
      parts.push(chunk);
    }
    offset = end;
  }
  const output = Buffer.concat(parts);
  output.writeUInt32LE(output.length - 8, 4);
  return output;
}

export async function prepareUpload(file: File): Promise<Buffer | null> {
  const images = imagesBinding();
  if (!images) {
    const { default: sharp } = await import("sharp");
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: maxPixels, animated: false });
    const metadata = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1) return null;
    return image.rotate().resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true }).webp({ quality }).toBuffer();
  }

  const { format, width, height } = await images.info(file.stream());
  if (!["image/jpeg", "image/png", "image/webp"].includes(format) || !(width > 0 && height > 0 && width * height <= maxPixels)) return null;
  if (format === "image/png" && animatedPng(Buffer.from(await file.arrayBuffer()))) return null;
  if (format === "image/webp" && !webpPixels(Buffer.from(await file.arrayBuffer()))) return null;

  const result = await images.input(file.stream())
    .transform({ width: maxSide, height: maxSide, fit: "scale-down" })
    .output({ format: "image/webp", quality, anim: false });
  const response = result.response();
  if (!response.ok) throw new Error("Cloudflare Images could not process the upload.");
  return webpPixels(Buffer.from(await response.arrayBuffer()));
}
