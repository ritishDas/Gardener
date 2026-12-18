import crypto from "crypto";
import path from "path";
import fsp from "fs/promises";
import sharp from "sharp";

export default async function generateWebP(
  inputPath: string,
  outputPath: string,
  width: number,
  height: number
): Promise<void> {
  const cacheDir = path.dirname(outputPath);
  await fsp.mkdir(cacheDir, { recursive: true });

  const tmpPath = `${outputPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await sharp(inputPath)
      .resize(width, height, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toFile(tmpPath);

    await fsp.rename(tmpPath, outputPath);
    console.log("✅ Image successfully generated");
  } catch (err) {
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

