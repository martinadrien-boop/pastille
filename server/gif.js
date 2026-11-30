// PGIF : lire, rogner, réduire et réécrire un GIF animé directement dans le téléphone.
// Pas de backtick ni de « dollar-accolade » ici : ce fichier est collé tel quel dans le serveur.
window.PGIF = (function () {
  // ---------- Lecture ----------
  function lzwDecode(minSize, data, n) {
    const out = new Uint8Array(n);
    const clear = 1 << minSize, eoi = clear + 1;
    const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
    for (let i = 0; i < clear; i++) suffix[i] = i;
    let size = minSize + 1, mask = (1 << size) - 1, avail = clear + 2, old = -1, first = 0;
    let bits = 0, datum = 0, op = 0, ip = 0, top = 0;
    while (op < n) {
      if (top === 0) {
        while (bits < size) { if (ip >= data.length) return out; datum |= data[ip++] << bits; bits += 8; }
        let code = datum & mask; datum >>= size; bits -= size;
        if (code === clear) { size = minSize + 1; mask = (1 << size) - 1; avail = clear + 2; old = -1; continue; }
        if (code === eoi) break;
        if (old === -1) { out[op++] = suffix[code]; old = code; first = code; continue; }
        const inCode = code;
        if (code >= avail) { stack[top++] = first; code = old; }
        while (code > clear) { stack[top++] = suffix[code]; code = prefix[code]; }
        first = suffix[code];
        stack[top++] = first;
        if (avail < 4096) {
          prefix[avail] = old; suffix[avail] = first; avail++;
          if ((avail & mask) === 0 && avail < 4096) { size++; mask += avail; }
        }
        old = inCode;
      }
      top--; out[op++] = stack[top];
    }
    return out;
  }

  // Parcourt les blocs du GIF ; onImage reçoit chaque image (si wantData, avec ses pixels).
  function walk(u8, onImage, wantData) {
    let p = 6;
    const rd16 = () => { const v = u8[p] | (u8[p + 1] << 8); p += 2; return v; };
    const W = rd16(), H = rd16(), f = u8[p++]; p += 2;
    let gct = null;
    if (f & 0x80) { const n = 1 << ((f & 7) + 1); gct = u8.subarray(p, p + n * 3); p += n * 3; }
    let gce = { disp: 0, trans: -1, delay: 10 };
    while (p < u8.length) {
      const b = u8[p++];
      if (b === 0x3B) break;
      if (b === 0x21) {
        const lab = u8[p++];
        if (lab === 0xF9 && u8[p] === 4) {
          const pf = u8[p + 1], d = u8[p + 2] | (u8[p + 3] << 8), ti = u8[p + 4];
          gce = { disp: (pf >> 2) & 7, trans: (pf & 1) ? ti : -1, delay: d };
          p += 5;
        }
        let s; while (p < u8.length && (s = u8[p++])) p += s;
        continue;
      }
      if (b === 0x2C) {
        const x = rd16(), y = rd16(), w = rd16(), h = rd16(), lf = u8[p++];
        let ct = gct;
        if (lf & 0x80) { const n = 1 << ((lf & 7) + 1); ct = u8.subarray(p, p + n * 3); p += n * 3; }
        const mcs = u8[p++];
        const start = p; let tot = 0, s;
        while (p < u8.length && (s = u8[p++])) { tot += s; p += s; }
        let data = null;
        if (wantData) {
          data = new Uint8Array(tot); let q = start, o = 0;
          while ((s = u8[q++])) { data.set(u8.subarray(q, q + s), o); o += s; q += s; }
        }
        if (onImage({ x, y, w, h, ct, inter: !!(lf & 0x40), mcs, data, gce }) === false) break;
        gce = { disp: 0, trans: -1, delay: 10 };
        continue;
      }
      break;
    }
    return { W, H };
  }

  // Décode en images complètes RGBA. Si le GIF est très long, on garde une image sur « pas ».
  function decode(u8, maxPixels) {
    const head = String.fromCharCode.apply(null, Array.from(u8.subarray(0, 6)));
    if (head !== "GIF87a" && head !== "GIF89a") throw new Error("pas un GIF");
    let count = 0;
    const dims = walk(u8, () => { count++; }, false);
    const W = dims.W, H = dims.H;
    if (!W || !H || !count) throw new Error("GIF vide");
    const step = Math.max(1, Math.ceil(count * W * H / (maxPixels || 24e6)));
    const canvas = new Uint8ClampedArray(W * H * 4);
    const frames = [];
    let i = 0, pending = 0;
    walk(u8, (im) => {
      const g = im.gce;
      const prev = g.disp === 3 ? canvas.slice(0) : null;
      const idx = lzwDecode(im.mcs, im.data, im.w * im.h);
      const rows = [];
      if (im.inter) { [[0, 8], [4, 8], [2, 4], [1, 2]].forEach((ps) => { for (let r = ps[0]; r < im.h; r += ps[1]) rows.push(r); }); }
      for (let r = 0; r < im.h; r++) {
        const dy = im.inter ? rows[r] : r, yy = im.y + dy;
        if (yy >= H) continue;
        for (let c = 0; c < im.w; c++) {
          const k = idx[r * im.w + c], xx = im.x + c;
          if (k === g.trans || xx >= W || !im.ct || k * 3 + 2 >= im.ct.length) continue;
          const o = (yy * W + xx) * 4;
          canvas[o] = im.ct[k * 3]; canvas[o + 1] = im.ct[k * 3 + 1]; canvas[o + 2] = im.ct[k * 3 + 2]; canvas[o + 3] = 255;
        }
      }
      pending += (g.delay < 2 ? 10 : g.delay) * 10;
      if (i % step === 0) { frames.push({ rgba: canvas.slice(0), delay: pending }); pending = 0; }
      else if (frames.length) { frames[frames.length - 1].delay += pending; pending = 0; }
      i++;
      if (g.disp === 2) {
        for (let r = im.y; r < Math.min(H, im.y + im.h); r++) canvas.fill(0, (r * W + im.x) * 4, (r * W + Math.min(W, im.x + im.w)) * 4);
      } else if (g.disp === 3 && prev) canvas.set(prev);
    }, true);
    return { w: W, h: H, frames, count };
  }

  // Une image fixe (photo, PNG...) devient un GIF d'une seule image.
  async function fromImageFile(file) {
    const bmp = await createImageBitmap(file);
    const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
    const x = c.getContext("2d"); x.drawImage(bmp, 0, 0);
    return { w: c.width, h: c.height, frames: [{ rgba: x.getImageData(0, 0, c.width, c.height).data, delay: 1000 }], count: 1 };
  }

  // ---------- Écriture ----------
  function medianCut(samples, n) {
    let boxes = [Array.from({ length: samples.length / 3 }, (_, i) => i)];
    const range = (b, ch) => { let lo = 255, hi = 0; for (const i of b) { const v = samples[i * 3 + ch]; if (v < lo) lo = v; if (v > hi) hi = v; } return [hi - lo, lo, hi]; };
    while (boxes.length < n) {
      let best = -1, bestScore = -1, bestCh = 0;
      boxes.forEach((b, bi) => {
        if (b.length < 2) return;
        for (let ch = 0; ch < 3; ch++) { const r = range(b, ch)[0] * Math.sqrt(b.length); if (r > bestScore) { bestScore = r; best = bi; bestCh = ch; } }
      });
      if (best < 0 || bestScore <= 0) break;
      const b = boxes[best].sort((a, c) => samples[a * 3 + bestCh] - samples[c * 3 + bestCh]);
      const mid = b.length >> 1;
      boxes.splice(best, 1, b.slice(0, mid), b.slice(mid));
    }
    return boxes.map((b) => { let r = 0, g = 0, bl = 0; for (const i of b) { r += samples[i * 3]; g += samples[i * 3 + 1]; bl += samples[i * 3 + 2]; } const n2 = b.length || 1; return [Math.round(r / n2), Math.round(g / n2), Math.round(bl / n2)]; });
  }

  function writer() {
    let buf = new Uint8Array(1 << 16), len = 0;
    const grow = (n) => { if (len + n > buf.length) { let s = buf.length * 2; while (s < len + n) s *= 2; const nb = new Uint8Array(s); nb.set(buf.subarray(0, len)); buf = nb; } };
    return {
      byte(b) { grow(1); buf[len++] = b; },
      word(w) { grow(2); buf[len++] = w & 255; buf[len++] = (w >> 8) & 255; },
      bytes(a, n) { grow(n); buf.set(a.subarray(0, n), len); len += n; },
      str(s) { for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); },
      out() { return buf.slice(0, len); }
    };
  }

  function lzwEncode(idx, minSize, wr) {
    wr.byte(minSize);
    const clear = 1 << minSize, eoi = clear + 1;
    let size = minSize + 1, next = eoi + 1, dict = new Map();
    let cur = 0, nbits = 0, bl = 0;
    const blk = new Uint8Array(255);
    const emit = (code) => {
      cur |= code << nbits; nbits += size;
      while (nbits >= 8) { blk[bl++] = cur & 255; cur >>>= 8; nbits -= 8; if (bl === 255) { wr.byte(255); wr.bytes(blk, 255); bl = 0; } }
    };
    emit(clear);
    let prefix = idx[0];
    for (let i = 1; i < idx.length; i++) {
      const k = idx[i], key = prefix * 256 + k, v = dict.get(key);
      if (v !== undefined) { prefix = v; continue; }
      emit(prefix);
      if (next === 4096) { emit(clear); dict = new Map(); size = minSize + 1; next = eoi + 1; }
      else { if (next >= (1 << size)) size++; dict.set(key, next++); }
      prefix = k;
    }
    emit(prefix); emit(eoi);
    if (nbits > 0) { blk[bl++] = cur & 255; if (bl === 255) { wr.byte(255); wr.bytes(blk, 255); bl = 0; } }
    if (bl) { wr.byte(bl); wr.bytes(blk, bl); }
    wr.byte(0);
  }

  // frames : [{ rgba, delay }] déjà à la taille w × h. Le transparent devient noir (comme la vitre).
  // Chaque image a sa propre palette : les couleurs restent fidèles même si la scène change.
  function encode(frames, w, h, colors) {
    let bits = 1; while ((1 << bits) < colors) bits++;
    const size = 1 << bits;
    const wr = writer();
    wr.str("GIF89a"); wr.word(w); wr.word(h); wr.byte(0x70); wr.byte(0); wr.byte(0);
    if (frames.length > 1) { wr.byte(0x21); wr.byte(0xFF); wr.byte(11); wr.str("NETSCAPE2.0"); wr.byte(3); wr.byte(1); wr.word(0); wr.byte(0); }
    const idx = new Uint8Array(w * h), cache = new Int16Array(32768);
    const every = Math.max(1, Math.floor(w * h / 12000));
    frames.forEach((f) => {
      const px = f.rgba, samples = [];
      for (let i = 0; i < w * h; i += every) { const a = px[i * 4 + 3] / 255; samples.push(px[i * 4] * a, px[i * 4 + 1] * a, px[i * 4 + 2] * a); }
      const pal = medianCut(Uint8Array.from(samples), colors);
      cache.fill(-1);
      for (let i = 0; i < w * h; i++) {
        const a = px[i * 4 + 3] / 255, r = px[i * 4] * a, g = px[i * 4 + 1] * a, b = px[i * 4 + 2] * a;
        const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        let v = cache[key];
        if (v < 0) {
          let bd = 1e9; v = 0;
          for (let j = 0; j < pal.length; j++) { const dr = pal[j][0] - r, dg = pal[j][1] - g, db = pal[j][2] - b, d = dr * dr * 2 + dg * dg * 4 + db * db * 3; if (d < bd) { bd = d; v = j; } }
          cache[key] = v;
        }
        idx[i] = v;
      }
      wr.byte(0x21); wr.byte(0xF9); wr.byte(4); wr.byte(0x04); wr.word(Math.max(2, Math.round(f.delay / 10))); wr.byte(0); wr.byte(0);
      wr.byte(0x2C); wr.word(0); wr.word(0); wr.word(w); wr.word(h); wr.byte(0x80 | (bits - 1));
      for (let j = 0; j < size; j++) { const c = pal[j] || [0, 0, 0]; wr.byte(c[0]); wr.byte(c[1]); wr.byte(c[2]); }
      lzwEncode(idx, Math.max(2, bits), wr);
    });
    wr.byte(0x3B);
    return wr.out();
  }

  // Rogne puis réduit à la taille voulue, sur fond noir.
  function resample(src, crop, ow, oh) {
    const sc = document.createElement("canvas"); sc.width = src.w; sc.height = src.h;
    const sx = sc.getContext("2d");
    const dc = document.createElement("canvas"); dc.width = ow; dc.height = oh;
    const dx = dc.getContext("2d", { willReadFrequently: true }); dx.imageSmoothingQuality = "high";
    return src.frames.map((f) => {
      sx.putImageData(new ImageData(f.rgba, src.w, src.h), 0, 0);
      dx.fillStyle = "#000"; dx.fillRect(0, 0, ow, oh);
      dx.drawImage(sc, crop.x, crop.y, crop.w, crop.h, 0, 0, ow, oh);
      return { rgba: dx.getImageData(0, 0, ow, oh).data, delay: f.delay };
    });
  }
  function keepEvery(frames, k) {
    if (k <= 1) return frames;
    const out = [];
    frames.forEach((f, i) => { if (i % k === 0) out.push({ rgba: f.rgba, delay: f.delay }); else out[out.length - 1].delay += f.delay; });
    return out;
  }

  // Rogne, réduit et compresse jusqu'à passer sous « limit » octets.
  async function process(src, crop, maxW, maxH, limit, maxFrames) {
    const pause = () => new Promise((r) => setTimeout(r, 0));
    let frames0 = src.frames;
    if (maxFrames && frames0.length > maxFrames) frames0 = keepEvery(frames0, Math.ceil(frames0.length / maxFrames));
    const base = { w: src.w, h: src.h, frames: frames0 };
    const fit = Math.min(1, maxW / crop.w, maxH / crop.h);
    const tries = [[1, 128, 1], [1, 64, 1], [1, 64, 2], [0.8, 48, 2], [0.65, 32, 2], [0.5, 32, 3], [0.4, 16, 4]];
    let last = null, cache = {};
    for (const t of tries) {
      const ow = Math.max(8, Math.round(crop.w * fit * t[0])), oh = Math.max(8, Math.round(crop.h * fit * t[0]));
      const key = ow + "x" + oh;
      if (!cache[key]) { await pause(); cache = {}; cache[key] = resample(base, crop, ow, oh); }
      await pause();
      const fr = keepEvery(cache[key], t[2]);
      const bytes = encode(fr, ow, oh, t[1]);
      last = { bytes, w: ow, h: oh, frames: fr.length };
      if (bytes.length <= limit) return last;
    }
    return last;
  }

  // Le GIF à sa taille finale sur la pastille, avec les coins arrondis (en noir, comme l'écran).
  async function toBox(src, w, h, radius, limit, maxFrames) {
    const pause = () => new Promise((r) => setTimeout(r, 0));
    let fr = src.frames;
    if (maxFrames && fr.length > maxFrames) fr = keepEvery(fr, Math.ceil(fr.length / maxFrames));
    await pause();
    const frames = resample({ w: src.w, h: src.h, frames: fr }, { x: 0, y: 0, w: src.w, h: src.h }, w, h);
    const r = Math.min(radius, w / 2, h / 2);
    if (r > 0) {
      for (let y = 0; y < h; y++) {
        const dy = y < r ? r - y - 0.5 : y > h - r - 1 ? y - (h - r) + 0.5 : -1;
        if (dy < 0) continue;
        const cut = Math.ceil(r - Math.sqrt(Math.max(0, r * r - dy * dy)));
        for (const f of frames) for (let x = 0; x < cut; x++) for (const xx of [x, w - 1 - x]) { const o = (y * w + xx) * 4; f.rgba[o] = f.rgba[o + 1] = f.rgba[o + 2] = 0; f.rgba[o + 3] = 255; }
      }
    }
    let last = null;
    for (const t of [[128, 1], [64, 1], [64, 2], [32, 2], [32, 3], [16, 4]]) {
      await pause();
      const f2 = keepEvery(frames, t[1]);
      const bytes = encode(f2, w, h, t[0]);
      last = bytes;
      if (bytes.length <= limit) return bytes;
    }
    return last;
  }

  function toBase64(u8) {
    let bin = "";
    for (let i = 0; i < u8.length; i += 32768) bin += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + 32768)));
    return btoa(bin);
  }

  return { decode, fromImageFile, encode, process, toBox, toBase64 };
})();
