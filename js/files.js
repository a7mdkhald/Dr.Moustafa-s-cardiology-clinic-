// Image compression + upload, shared by the patient file and the visit form.

import { api } from './api.js';
import { errorMessage, toast } from './ui.js';

const MAX_SIDE = 2000;

/** Shrink photos to ~2000 px JPEG (keeps handwriting and echo text readable). PDFs pass through. */
export function compressImage(file) {
  return new Promise(resolve => {
    if (!file.type.startsWith('image/') || file.type === 'image/gif') return resolve(file);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s);
      c.height = Math.round(img.naturalHeight * s);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => resolve(b && b.size < file.size ? b : file), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}

/**
 * Upload files to a patient. query: { kind, investigation_id, visit_id, page } (page auto-increments).
 * Returns the number uploaded; errors are shown as toasts and do not stop the rest.
 */
export async function uploadFiles(patientId, files, query = {}, onProgress = () => {}) {
  let done = 0;
  for (const [i, f] of [...files].entries()) {
    onProgress(i + 1, files.length);
    try {
      const blob = await compressImage(f);
      let type = blob.type || f.type;
      if (type === 'image/jpg') type = 'image/jpeg';
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v == null || v === '') continue;
        q.set(k, k === 'page' ? String(Number(v) + i) : v);
      }
      await api.upload(`/api/patients/${patientId}/attachments?${q}`, blob, type, { 'X-Filename': encodeURIComponent(f.name) });
      done++;
    } catch (e) {
      toast(`${f.name}: ${errorMessage(e)}`, 'error', 6000);
    }
  }
  return done;
}
