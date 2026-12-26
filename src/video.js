// Turns a series of canvas pictures into an H.264 MP4. Uses the browser's own encoder where it has one, and otherwise a
// slower encoder that ships inside this page, so the file is a normal MP4 that opens everywhere.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

export async function makeEncoder(W, H, fps, short, force) {
  if (force !== 'wasm' && typeof VideoEncoder === 'function') {
    for (const hw of ['no-preference', 'prefer-software']) for (const codec of ['avc1.640033', 'avc1.64002a', 'avc1.640028', 'avc1.4d0028', 'avc1.42e028']) {
      const cfg = { codec, width: W, height: H, framerate: fps, bitrate: short >= 1080 ? 14e6 : 7e6, latencyMode: 'quality', hardwareAcceleration: hw,
        contentHint: 'detail' }; // tuned for thin lines on flat colour; without it moving lines leave specks behind
      try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return native(cfg, W, H, fps); } catch { /* try the next one */ }
    }
  }
  return wasm(W, H, fps);
}
function native(cfg, W, H, fps) {
  const target = new ArrayBufferTarget(), mux = new Muxer({ target, fastStart: 'in-memory', video: { codec: 'avc', width: W, height: H, frameRate: fps } }); let err = null;
  const enc = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error: e => { err = e; } }); enc.configure(cfg);
  return {
    kind: 'native',
    async add(canvas, i) { if (err) throw err; const f = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps), alpha: 'discard' }); enc.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close(); while (enc.encodeQueueSize > 6 && !err) await new Promise(r => { const t = setTimeout(r, 200); enc.addEventListener('dequeue', () => { clearTimeout(t); r(); }, { once: true }); }); if (err) throw err; },
    async finish() { await enc.flush(); if (err) throw err; mux.finalize(); return new Blob([target.buffer], { type: 'video/mp4' }); },
    close() { if (enc.state !== 'closed') enc.close(); },
  };
}
async function wasm(W, H, fps) {
  if (!window.HME) { const s = document.createElement('script'); s.textContent = document.getElementById('h264').textContent; document.head.append(s); }
  if (!window.HME) throw new Error('this browser has no MP4 encoder. Try Chrome or Edge.');
  const e = await window.HME.createH264MP4Encoder(); Object.assign(e, { width: W, height: H, frameRate: fps, quantizationParameter: 20, speed: 5, groupOfPictures: fps * 2 }); e.initialize(); let open = true;
  return {
    kind: 'wasm',
    async add(canvas) { e.addFrameRgba(canvas.getContext('2d').getImageData(0, 0, W, H).data); },
    async finish() { e.finalize(); const b = e.FS.readFile(e.outputFilename); return new Blob([b], { type: 'video/mp4' }); },
    close() { if (open) { open = false; try { e.delete(); } catch { /* already gone */ } } },
  };
}
