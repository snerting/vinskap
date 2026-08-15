export const MAX_LABEL_IMAGES = 4;
export const MAX_SOURCE_IMAGE_BYTES = 12 * 1024 * 1024;
export const MAX_UPLOAD_IMAGE_BYTES = 4_500_000;
export const MIN_IMAGE_WIDTH = 900;
export const MIN_IMAGE_HEIGHT = 600;

export type LabelImageType = "front" | "back" | "extra";

export type ImageQualityIssue = {
  code: "invalid_type" | "too_large" | "too_small" | "too_dark" | "blurry" | "glare" | "overexposed" | "label_too_small" | "decode_failed";
  message: string;
  severity: "error" | "warning";
};

export function blocksWineOverviewImage(issue: ImageQualityIssue): boolean {
  return issue.severity === "error" && issue.code !== "too_small";
}

export type ImageQualityMetrics = {
  meanLuminance: number;
  darkPixelFraction: number;
  brightPixelFraction: number;
  glareBlockFraction: number;
  laplacianVariance: number;
  edgeDensity: number;
  centralEdgeShare: number;
};

export type PreparedLabelImage = {
  blob: Blob;
  width: number;
  height: number;
  originalBytes: number;
  issues: ImageQualityIssue[];
  metrics: ImageQualityMetrics;
};

type PixelInput = { data: Uint8ClampedArray; width: number; height: number };

function luminance(data: Uint8ClampedArray, offset: number): number {
  return 0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2];
}

export function analyzeImagePixels({ data, width, height }: PixelInput): ImageQualityMetrics {
  const pixelCount = Math.max(1, width * height);
  const gray = new Float32Array(pixelCount);
  let luminanceTotal = 0;
  let darkPixels = 0;
  let brightPixels = 0;

  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const value = luminance(data, pixel * 4);
    gray[pixel] = value;
    luminanceTotal += value;
    if (value < 42) darkPixels += 1;
    if (value > 245) brightPixels += 1;
  }

  let laplacianTotal = 0;
  let laplacianSquaredTotal = 0;
  let laplacianSamples = 0;
  let edgePixels = 0;
  let centralEdges = 0;
  const centralLeft = Math.floor(width * 0.15);
  const centralRight = Math.ceil(width * 0.85);
  const centralTop = Math.floor(height * 0.12);
  const centralBottom = Math.ceil(height * 0.88);

  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const offset = y * width + x;
      const laplacian = gray[offset - 1] + gray[offset + 1] + gray[offset - width] + gray[offset + width] - 4 * gray[offset];
      laplacianTotal += laplacian;
      laplacianSquaredTotal += laplacian * laplacian;
      laplacianSamples += 1;
      if (Math.abs(laplacian) > 24) {
        edgePixels += 1;
        if (x >= centralLeft && x <= centralRight && y >= centralTop && y <= centralBottom) centralEdges += 1;
      }
    }
  }

  const laplacianMean = laplacianSamples ? laplacianTotal / laplacianSamples : 0;
  const laplacianVariance = laplacianSamples
    ? Math.max(0, laplacianSquaredTotal / laplacianSamples - laplacianMean * laplacianMean)
    : 0;

  const blocksX = 12;
  const blocksY = 12;
  let glareBlocks = 0;
  for (let blockY = 0; blockY < blocksY; blockY += 1) {
    for (let blockX = 0; blockX < blocksX; blockX += 1) {
      const startX = Math.floor((blockX * width) / blocksX);
      const endX = Math.max(startX + 1, Math.floor(((blockX + 1) * width) / blocksX));
      const startY = Math.floor((blockY * height) / blocksY);
      const endY = Math.max(startY + 1, Math.floor(((blockY + 1) * height) / blocksY));
      let count = 0;
      let sum = 0;
      let sumSquares = 0;
      let nearWhite = 0;
      for (let y = startY; y < endY; y += 2) {
        for (let x = startX; x < endX; x += 2) {
          const value = gray[y * width + x];
          count += 1;
          sum += value;
          sumSquares += value * value;
          if (value > 238) nearWhite += 1;
        }
      }
      const mean = count ? sum / count : 0;
      const variance = count ? Math.max(0, sumSquares / count - mean * mean) : 0;
      if (count && nearWhite / count > 0.62 && mean > 228 && variance < 280) glareBlocks += 1;
    }
  }

  return {
    meanLuminance: luminanceTotal / pixelCount,
    darkPixelFraction: darkPixels / pixelCount,
    brightPixelFraction: brightPixels / pixelCount,
    glareBlockFraction: glareBlocks / (blocksX * blocksY),
    laplacianVariance,
    edgeDensity: laplacianSamples ? edgePixels / laplacianSamples : 0,
    centralEdgeShare: edgePixels ? centralEdges / edgePixels : 0,
  };
}

export function imageQualityIssues(
  metrics: ImageQualityMetrics,
  width: number,
  height: number,
): ImageQualityIssue[] {
  const issues: ImageQualityIssue[] = [];
  if (width < MIN_IMAGE_WIDTH || height < MIN_IMAGE_HEIGHT) {
    issues.push({ code: "too_small", message: "Bildet har for lav oppløsning. Gå nærmere etiketten.", severity: "error" });
  }
  if (metrics.meanLuminance < 62 || metrics.darkPixelFraction > 0.58) {
    issues.push({ code: "too_dark", message: "Bildet er for mørkt.", severity: "warning" });
  }
  if (metrics.laplacianVariance < 115) {
    issues.push({ code: "blurry", message: "Hold kameraet roligere.", severity: "warning" });
  }
  if (metrics.glareBlockFraction > 0.075) {
    issues.push({ code: "glare", message: "Flytt lyset for å redusere gjenskinn.", severity: "warning" });
  } else if (metrics.brightPixelFraction > 0.16) {
    issues.push({ code: "overexposed", message: "Deler av bildet er utbrent. Demp eller flytt lyset.", severity: "warning" });
  }
  if (metrics.edgeDensity < 0.055 || metrics.centralEdgeShare < 0.42) {
    issues.push({ code: "label_too_small", message: "Gå nærmere etiketten.", severity: "warning" });
  }
  return issues;
}

function detectedMime(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "image/webp";
  return null;
}

async function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Bildet kunne ikke klargjøres.")), "image/jpeg", quality);
  });
}

export async function prepareLabelImage(file: File): Promise<PreparedLabelImage> {
  if (file.size > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error("Bildet er for stort. Velg et bilde under 12 MB.");
  }
  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (!detectedMime(header)) throw new Error("Bruk JPEG, PNG eller WebP.");

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Bildet kunne ikke åpnes. Ta et nytt bilde.");
  }

  try {
    const analysisScale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
    const analysisWidth = Math.max(1, Math.round(bitmap.width * analysisScale));
    const analysisHeight = Math.max(1, Math.round(bitmap.height * analysisScale));
    const analysisCanvas = document.createElement("canvas");
    analysisCanvas.width = analysisWidth;
    analysisCanvas.height = analysisHeight;
    const analysisContext = analysisCanvas.getContext("2d", { willReadFrequently: true });
    if (!analysisContext) throw new Error("Nettleseren kunne ikke kontrollere bildet.");
    analysisContext.drawImage(bitmap, 0, 0, analysisWidth, analysisHeight);
    const metrics = analyzeImagePixels(analysisContext.getImageData(0, 0, analysisWidth, analysisHeight));
    const issues = imageQualityIssues(metrics, bitmap.width, bitmap.height);

    const outputScale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
    const outputCanvas = document.createElement("canvas");
    outputCanvas.width = Math.max(1, Math.round(bitmap.width * outputScale));
    outputCanvas.height = Math.max(1, Math.round(bitmap.height * outputScale));
    const outputContext = outputCanvas.getContext("2d");
    if (!outputContext) throw new Error("Nettleseren kunne ikke klargjøre bildet.");
    outputContext.drawImage(bitmap, 0, 0, outputCanvas.width, outputCanvas.height);
    let blob = await canvasBlob(outputCanvas, 0.86);
    if (blob.size > MAX_UPLOAD_IMAGE_BYTES) blob = await canvasBlob(outputCanvas, 0.7);
    if (blob.size > MAX_UPLOAD_IMAGE_BYTES) throw new Error("Bildet er fortsatt for stort etter klargjøring. Ta et nytt bilde nærmere etiketten.");

    return {
      blob,
      width: outputCanvas.width,
      height: outputCanvas.height,
      originalBytes: file.size,
      issues,
      metrics,
    };
  } finally {
    bitmap.close();
  }
}
