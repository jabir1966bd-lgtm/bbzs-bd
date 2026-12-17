/**
 * Client-side photo & brand logo compression so mobile/desktop uploads
 * stay fast, sharp, and well below database document limits.
 */
async function readAndDecodeImage(file: File): Promise<{ dataUrl: string; img: HTMLImageElement }> {
  const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowed.includes(file.type)) {
    throw new Error('UNSUPPORTED_IMAGE_TYPE');
  }
  if (file.size > 15_000_000) {
    throw new Error('IMAGE_TOO_LARGE');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('IMAGE_READ_FAILED'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
    el.src = dataUrl;
  });

  return { dataUrl, img };
}

function fitDimensions(width: number, height: number, maxDimension: number) {
  let w = width;
  let h = height;
  if (w > maxDimension || h > maxDimension) {
    if (w >= h) {
      h = Math.round((h * maxDimension) / w);
      w = maxDimension;
    } else {
      w = Math.round((w * maxDimension) / h);
      h = maxDimension;
    }
  }
  return { width: Math.max(1, w), height: Math.max(1, h) };
}

export async function compressMemberPhoto(file: File, maxDimension = 480, quality = 0.84): Promise<string> {
  const { dataUrl, img } = await readAndDecodeImage(file);
  const { width, height } = fitDimensions(img.width, img.height, maxDimension);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  return canvas.toDataURL('image/jpeg', quality);
}

export async function compressBrandLogo(file: File, maxDimension = 512): Promise<string> {
  const { dataUrl, img } = await readAndDecodeImage(file);
  const { width, height } = fitDimensions(img.width, img.height, maxDimension);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  // Preserve transparency for PNG/WEBP brand logos while keeping size under 300KB for Firestore
  if (file.type === 'image/png' || file.type === 'image/webp') {
    const webp = canvas.toDataURL('image/webp', 0.88);
    if (webp.startsWith('data:image/webp') && webp.length <= 320_000) {
      return webp;
    }
    const png = canvas.toDataURL('image/png');
    if (png.length <= 320_000) {
      return png;
    }
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.86);
}
