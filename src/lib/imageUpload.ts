const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_INPUT_BYTES = 10 * 1024 * 1024; // 10 MB source limit
const MAX_DATA_URL_LENGTH = 240_000; // Fits safely inside DynamoDB 400 KB item limit
const MAX_WIDTH = 480;
const MAX_HEIGHT = 720;

export async function processPosterImageFile(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    throw new Error('Please upload a JPG, PNG, or WebP poster image.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('Image file must be 10 MB or smaller.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to read image file.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, MAX_WIDTH / img.width, MAX_HEIGHT / img.height);
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas unavailable for image processing.');
    }

    // Fill white background before drawing in case of transparent PNGs
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    for (const quality of [0.84, 0.72, 0.58, 0.45]) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= MAX_DATA_URL_LENGTH) {
        return dataUrl;
      }
    }

    throw new Error(
      'Processed image exceeds storage limit. Please try a smaller image.',
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
