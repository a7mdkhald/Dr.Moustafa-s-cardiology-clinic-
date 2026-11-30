// Take photos with the device camera (laptop webcam or phone camera) for cards, echo, labs…
// Resolves with an array of File objects (empty if cancelled).

import { t } from './i18n.js';
import { h, clear, modal } from './ui.js';

function fallbackPicker() {
  // Phones/tablets: opens the camera app directly. Desktops without a camera: normal file picker.
  return new Promise(resolve => {
    const input = h('input', { type: 'file', accept: 'image/*', capture: 'environment', multiple: true, hidden: true });
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

export async function takePhotos() {
  if (!navigator.mediaDevices?.getUserMedia) return fallbackPicker();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
    });
  } catch {
    return fallbackPicker();
  }

  return new Promise(resolve => {
    const shots = [];
    const video = h('video', { class: 'cam-video', autoplay: true, playsinline: true, muted: true });
    video.srcObject = stream;
    const strip = h('div', { class: 'cam-strip' });
    const useBtn = h('button', { type: 'button', class: 'btn primary', disabled: true }, t('use_photos', { n: 0 }));
    const snapBtn = h('button', { type: 'button', class: 'btn cam-snap', title: t('capture') }, '📷 ', t('capture'));
    let finished = false;

    const finish = files => {
      if (finished) return;
      finished = true;
      stream.getTracks().forEach(tr => tr.stop());
      resolve(files);
    };

    function renderStrip() {
      clear(strip, shots.map((f, i) => {
        const url = URL.createObjectURL(f);
        return h('div', { class: 'cam-shot' },
          h('img', { src: url, alt: '' }),
          h('button', { type: 'button', class: 'cam-del', title: t('remove'), onclick: () => { shots.splice(i, 1); URL.revokeObjectURL(url); renderStrip(); } }, '✕'));
      }));
      useBtn.disabled = !shots.length;
      useBtn.textContent = t('use_photos', { n: shots.length });
    }

    snapBtn.addEventListener('click', () => {
      if (!video.videoWidth) return;
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      c.toBlob(b => {
        if (!b) return;
        shots.push(new File([b], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' }));
        renderStrip();
        video.classList.add('flash');
        setTimeout(() => video.classList.remove('flash'), 150);
      }, 'image/jpeg', 0.9);
    });
    useBtn.addEventListener('click', () => { finish(shots.slice()); close(); }); // finish first: close() would resolve with []

    const onKey = e => { if (e.code === 'Space' && !e.repeat) { e.preventDefault(); snapBtn.click(); } };
    document.addEventListener('keydown', onKey);
    const close = modal(h('div', { class: 'camera' },
      h('h2', {}, t('take_photo')),
      h('div', { class: 'cam-frame' }, video),
      h('p', { class: 'muted small' }, t('camera_hint')),
      h('div', { class: 'actions' }, snapBtn, useBtn),
      strip), { wide: true, onClose: () => { document.removeEventListener('keydown', onKey); finish([]); } });
  });
}
