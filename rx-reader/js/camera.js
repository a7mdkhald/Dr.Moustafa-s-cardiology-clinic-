// Camera capture + redaction canvas.

const MAX_SIDE = 2400; // keep enough detail for handwriting, but limit upload size

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
  }

  get supported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  async start() {
    if (!this.supported) throw new Error('This browser cannot open the camera here. Use "Use phone camera app" instead.');
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    });
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  stop() {
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  snap() {
    const v = this.video;
    if (!v.videoWidth) throw new Error('Camera is not ready yet.');
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    return scaleCanvas(c);
  }
}

export function scaleCanvas(src) {
  const s = Math.min(1, MAX_SIDE / Math.max(src.width, src.height));
  if (s === 1) return src;
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * s);
  c.height = Math.round(src.height * s);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export function fileToCanvas(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0); // browsers apply EXIF orientation for <img>
      URL.revokeObjectURL(url);
      resolve(scaleCanvas(c));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image file.')); };
    img.src = url;
  });
}

/**
 * Shows a source image on a canvas and lets the user drag black boxes over it.
 */
export class Redactor {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.source = null;
    this.boxes = [];
    this.drag = null;
    canvas.addEventListener('pointerdown', e => this.onDown(e));
    canvas.addEventListener('pointermove', e => this.onMove(e));
    window.addEventListener('pointerup', () => this.onUp());
    canvas.addEventListener('pointercancel', () => { this.drag = null; this.render(); });
  }

  setSource(srcCanvas) {
    this.source = srcCanvas;
    this.boxes = [];
    this.canvas.width = srcCanvas.width;
    this.canvas.height = srcCanvas.height;
    this.render();
  }

  rotate() {
    if (!this.source) return;
    const s = this.source;
    const c = document.createElement('canvas');
    c.width = s.height;
    c.height = s.width;
    const ctx = c.getContext('2d');
    ctx.translate(c.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(s, 0, 0);
    // rotate existing boxes 90° clockwise too
    const H = s.height;
    const boxes = this.boxes.map(b => ({ x: H - (b.y + b.h), y: b.x, w: b.h, h: b.w }));
    this.setSource(c);
    this.boxes = boxes;
    this.render();
  }

  undo() { this.boxes.pop(); this.render(); }
  clear() { this.boxes = []; this.render(); }

  point(e) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (this.canvas.width / r.width),
      y: (e.clientY - r.top) * (this.canvas.height / r.height),
    };
  }

  onDown(e) {
    if (!this.source) return;
    e.preventDefault();
    this.canvas.setPointerCapture?.(e.pointerId);
    const p = this.point(e);
    this.drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  }

  onMove(e) {
    if (!this.drag) return;
    const p = this.point(e);
    this.drag.x1 = p.x;
    this.drag.y1 = p.y;
    this.render();
  }

  onUp() {
    if (!this.drag) return;
    const b = norm(this.drag);
    this.drag = null;
    if (b.w > 8 && b.h > 8) this.boxes.push(b);
    this.render();
  }

  render(final = false) {
    const { ctx, canvas, source } = this;
    if (!source) return;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    for (const b of this.boxes) ctx.fillRect(b.x, b.y, b.w, b.h);
    if (this.drag && !final) {
      const b = norm(this.drag);
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeStyle = '#ffd400';
      ctx.lineWidth = Math.max(2, canvas.width / 400);
      ctx.strokeRect(b.x, b.y, b.w, b.h);
    }
  }

  /** Redacted image as a JPEG blob (boxes are burned into the pixels). */
  toBlob(quality = 0.9) {
    this.render(true);
    return new Promise((resolve, reject) => {
      this.canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/jpeg', quality);
    });
  }
}

function norm(d) {
  return {
    x: Math.min(d.x0, d.x1),
    y: Math.min(d.y0, d.y1),
    w: Math.abs(d.x1 - d.x0),
    h: Math.abs(d.y1 - d.y0),
  };
}
