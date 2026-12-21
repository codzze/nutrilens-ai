/**
 * NutriLens AI — Rear-Camera-First Live Viewfinder (getUserMedia)
 *
 * Explicitly requests `facingMode: { exact: "environment" }` first so Android
 * Chrome & iOS Safari always open the physical back camera instead of defaulting
 * to the front selfie camera (which many Android OEMs do with <input capture>).
 */

/**
 * Starts a MediaStream prioritizing the physical back/rear camera.
 */
export async function startCameraStream(preferredFacing = 'environment') {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Live camera API is unavailable in this browser.');
  }

  const attempts =
    preferredFacing === 'environment'
      ? [
          {
            video: {
              facingMode: { exact: 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1080 }
            },
            audio: false
          },
          {
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 }
            },
            audio: false
          },
          { video: true, audio: false }
        ]
      : [
          {
            video: {
              facingMode: { exact: 'user' },
              width: { ideal: 1280 },
              height: { ideal: 720 }
            },
            audio: false
          },
          {
            video: { facingMode: { ideal: 'user' } },
            audio: false
          }
        ];

  let lastError = null;
  for (const constraints of attempts) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings?.() || {};
      return {
        stream,
        facingMode: settings.facingMode || preferredFacing
      };
    } catch (err) {
      lastError = err;
      // If user explicitly denied camera permission, don't keep retrying
      if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') {
        throw err;
      }
    }
  }

  throw lastError || new Error('Could not access camera.');
}

export function stopCameraStream(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore
    }
  }
}

/**
 * Captures the current <video> frame onto an HTML5 <canvas>, resized to
 * maxWidth 1024px (JPEG 0.8 quality) plus a lightweight 144px thumbnail.
 */
export function captureVideoFrame(videoEl, { maxWidth = 1024, quality = 0.8 } = {}) {
  const vw = videoEl.videoWidth || 1280;
  const vh = videoEl.videoHeight || 720;
  const scale = vw > maxWidth ? maxWidth / vw : 1;

  const targetWidth = Math.max(1, Math.round(vw * scale));
  const targetHeight = Math.max(1, Math.round(vh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(videoEl, 0, 0, targetWidth, targetHeight);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.split(',')[1];
  const compressedBytes = Math.round((base64.length * 3) / 4);

  // Compact thumbnail for meal log card
  const thumbScale = Math.min(1, 144 / Math.max(vw, vh));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(vw * thumbScale));
  thumbCanvas.height = Math.max(1, Math.round(vh * thumbScale));
  thumbCanvas.getContext('2d').drawImage(videoEl, 0, 0, thumbCanvas.width, thumbCanvas.height);
  const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.65);

  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
    thumbnailDataUrl,
    width: targetWidth,
    height: targetHeight,
    originalBytes: vw * vh * 3,
    compressedBytes
  };
}
