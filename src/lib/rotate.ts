/**
 * Turning photos and videos a quarter turn without touching their image data.
 *
 * Only the orientation metadata changes, so nothing is re-encoded:
 *  - JPEG: the EXIF Orientation tag (added when missing)
 *  - PNG: the EXIF Orientation tag in an eXIf chunk before the image data
 *  - MP4 / MOV: the display matrix of each video track
 *  - WebP: an EXIF chunk (browsers don't read it yet; Photos, Lightroom and others may)
 *  - WebM / MKV: Matroska's ProjectionPoseRoll (a few desktop players read it). Only done
 *    when the file has reserved padding (a Void element) to absorb the extra bytes.
 * Everything else keeps its original orientation.
 *
 * The result is a new Blob made of slices of the original File plus a few changed bytes,
 * so it costs almost nothing, even for a large video. The original is never written to.
 */

export type Rotation = 0 | 90 | 180 | 270;

/** How a format takes a rotation: shown upright everywhere, a tag many apps ignore, or not at all. */
export type RotateSupport = 'lossless' | 'tag' | 'none';

/** What actually happened to one file. */
export type RotateOutcome = 'rotated' | 'tagged' | 'unchanged';

type Format = 'jpeg' | 'png' | 'webp' | 'mp4' | 'mkv';

const extOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
const FORMATS: Record<string, Format> = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp', mp4: 'mp4', m4v: 'mp4', mov: 'mp4', webm: 'mkv', mkv: 'mkv' };

const LABELS: Record<string, string> = { webp: 'WebP', webm: 'WebM', jpeg: 'JPEG', jpg: 'JPEG' };
export const formatLabel = (name: string) => LABELS[extOf(name)] ?? extOf(name).toUpperCase();

export function rotateSupport(name: string): RotateSupport {
  const f = FORMATS[extOf(name)];
  return f === 'jpeg' || f === 'png' || f === 'mp4' ? 'lossless' : f ? 'tag' : 'none';
}

export const turn = (r: Rotation, quarterTurnsCw: number): Rotation => ((((r + quarterTurnsCw * 90) % 360) + 360) % 360) as Rotation;

export async function rotateFile(file: File, rot: Rotation): Promise<{ file: File; outcome: RotateOutcome }> {
  const f = FORMATS[extOf(file.name)];
  if (!rot || !f) return { file, outcome: 'unchanged' };
  try {
    const parts = await PATCHERS[f](file, rot);
    if (!parts) return { file, outcome: 'unchanged' };
    const out = new File(parts, file.name, { type: file.type, lastModified: file.lastModified });
    return { file: out, outcome: f === 'webp' || f === 'mkv' ? 'tagged' : 'rotated' };
  } catch (e) {
    // Never the file name: it would end up in shared console logs and bug reports.
    console.warn(`[burst] could not rotate a ${f} file`, e);
    return { file, outcome: 'unchanged' };
  }
}

/**
 * rotateFile, remembered per item and turn: the preview, the video player and a save all
 * use the same turned copy. The copies are mostly slices of the original File, so cheap.
 */
const turned = new Map<string, Promise<{ file: File; outcome: RotateOutcome }>>();
export function rotateItemFile(id: string, file: File, rot: Rotation) {
  if (!rot) return Promise.resolve({ file, outcome: 'unchanged' as RotateOutcome });
  const key = `${id}@${rot}`;
  let p = turned.get(key);
  if (!p) {
    p = rotateFile(file, rot);
    turned.set(key, p);
    if (turned.size > 400) turned.delete(turned.keys().next().value!);
  }
  return p;
}

type Parts = BlobPart[];
const PATCHERS: Record<Format, (file: File, rot: Rotation) => Promise<Parts | null>> = {
  jpeg: patchJpeg,
  png: patchPng,
  webp: patchWebp,
  mp4: patchMp4,
  mkv: patchMkv,
};

const read = async (b: Blob, start: number, end: number) => new Uint8Array(await b.slice(start, end).arrayBuffer());
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const concat = (...arrs: Uint8Array[]) => {
  const out = new Uint8Array(arrs.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of arrs) {
    out.set(a, o);
    o += a.length;
  }
  return out;
};
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

// ---------------------------------------------------------------------------
// EXIF orientation (TIFF IFD0, tag 0x0112)

/** Each EXIF orientation as a 2×2 matrix from stored to displayed pixels (y pointing down). */
const ORIENT: Record<number, [number, number, number, number]> = {
  1: [1, 0, 0, 1],
  2: [-1, 0, 0, 1],
  3: [-1, 0, 0, -1],
  4: [1, 0, 0, -1],
  5: [0, 1, 1, 0],
  6: [0, -1, 1, 0],
  7: [0, -1, -1, 0],
  8: [0, 1, -1, 0],
};

/** The orientation that shows the image as `orientation` does, then turned `rot` clockwise. */
export function composeOrientation(orientation: number, rot: Rotation): number {
  const [a, b, c, d] = ORIENT[orientation] ?? ORIENT[1];
  const [p, q, r, s] = ORIENT[{ 0: 1, 90: 6, 180: 3, 270: 8 }[rot]];
  const m = [p * a + q * c, p * b + q * d, r * a + s * c, r * b + s * d];
  return Number(Object.keys(ORIENT).find((k) => ORIENT[+k].every((v, i) => v === m[i])) ?? 1);
}

/** A TIFF block holding only IFD0 with an Orientation tag. */
function minimalTiff(orientation: number) {
  const t = new Uint8Array(26);
  t.set(ascii('MM\0*'));
  const v = view(t);
  v.setUint32(4, 8);
  v.setUint16(8, 1);
  v.setUint16(10, 0x0112);
  v.setUint16(12, 3);
  v.setUint32(14, 1);
  v.setUint16(18, orientation);
  v.setUint32(22, 0);
  return t;
}

function tiffOrientation(tiff: Uint8Array): number {
  const { le, v, ifd } = tiffHead(tiff);
  const n = v.getUint16(ifd, le);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + 12 * i;
    if (v.getUint16(e, le) === 0x0112) return v.getUint16(e + 8, le);
  }
  return 1;
}

function tiffHead(tiff: Uint8Array) {
  const mark = text(tiff, 0, 2);
  if (mark !== 'II' && mark !== 'MM') throw new Error('not a TIFF block');
  const le = mark === 'II';
  const v = view(tiff);
  const ifd = v.getUint32(4, le);
  if (ifd + 2 > tiff.length) throw new Error('IFD0 out of range');
  return { le, v, ifd };
}

/**
 * Set IFD0's Orientation. When the tag is there it's changed in place; otherwise a copy of
 * IFD0 with the tag added goes at the end and the header points to it. Nothing else moves,
 * so every offset elsewhere in the block stays valid.
 */
export function setTiffOrientation(tiff: Uint8Array, orientation: number): Uint8Array {
  const { le, v, ifd } = tiffHead(tiff);
  const n = v.getUint16(ifd, le);
  if (ifd + 2 + 12 * n + 4 > tiff.length) throw new Error('IFD0 out of range');
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + 12 * i;
    if (v.getUint16(e, le) === 0x0112) {
      const out = tiff.slice();
      const ov = view(out);
      ov.setUint16(e + 2, 3, le);
      ov.setUint32(e + 4, 1, le);
      ov.setUint32(e + 8, 0, le);
      ov.setUint16(e + 8, orientation, le);
      return out;
    }
  }
  const entries: Uint8Array[] = [];
  for (let i = 0; i < n; i++) entries.push(tiff.slice(ifd + 2 + 12 * i, ifd + 14 + 12 * i));
  const add = new Uint8Array(12);
  const av = view(add);
  av.setUint16(0, 0x0112, le);
  av.setUint16(2, 3, le);
  av.setUint32(4, 1, le);
  av.setUint16(8, orientation, le);
  const at = entries.findIndex((e) => view(e).getUint16(0, le) > 0x0112);
  entries.splice(at < 0 ? entries.length : at, 0, add);
  const start = tiff.length + (tiff.length % 2);
  const ifdBytes = new Uint8Array(2 + 12 * entries.length + 4);
  const iv = view(ifdBytes);
  iv.setUint16(0, entries.length, le);
  entries.forEach((e, i) => ifdBytes.set(e, 2 + 12 * i));
  iv.setUint32(2 + 12 * entries.length, v.getUint32(ifd + 2 + 12 * n, le), le);
  const out = new Uint8Array(start + ifdBytes.length);
  out.set(tiff);
  out.set(ifdBytes, start);
  view(out).setUint32(4, start, le);
  return out;
}

const EXIF_ID = ascii('Exif\0\0');
const startsWith = (b: Uint8Array, prefix: Uint8Array, at = 0) => prefix.every((x, i) => b[at + i] === x);

// ---------------------------------------------------------------------------
// JPEG

async function patchJpeg(file: File, rot: Rotation): Promise<Parts | null> {
  const head = await read(file, 0, Math.min(file.size, 4 << 20));
  if (head[0] !== 0xff || head[1] !== 0xd8) return null;
  const v = view(head);
  let pos = 2;
  let insertAt = 2;
  while (pos + 4 <= head.length) {
    if (head[pos] !== 0xff) return null;
    const m = head[pos + 1];
    if (m === 0xff) {
      pos++; // fill byte
      continue;
    }
    if (m === 0xda || m === 0xd9) break; // image data starts: no EXIF
    const len = v.getUint16(pos + 2);
    const end = pos + 2 + len;
    if (end > head.length) return null;
    if (m === 0xe1 && startsWith(head, EXIF_ID, pos + 4)) {
      const tiff = head.subarray(pos + 10, end);
      const next = setTiffOrientation(tiff, composeOrientation(tiffOrientation(tiff), rot));
      const seg = app1(next);
      return seg ? [file.slice(0, pos), seg, file.slice(end)] : null;
    }
    // Keep a JFIF APP0 first, as its spec asks.
    if (m === 0xe0 && pos === 2) insertAt = end;
    pos = end;
  }
  const seg = app1(minimalTiff(composeOrientation(1, rot)));
  return seg && [file.slice(0, insertAt), seg, file.slice(insertAt)];
}

function app1(tiff: Uint8Array) {
  const len = 2 + EXIF_ID.length + tiff.length;
  if (len > 0xffff) return null;
  const seg = new Uint8Array(2 + len);
  seg[0] = 0xff;
  seg[1] = 0xe1;
  view(seg).setUint16(2, len);
  seg.set(EXIF_ID, 4);
  seg.set(tiff, 10);
  return seg;
}

// ---------------------------------------------------------------------------
// PNG

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(...chunks: Uint8Array[]) {
  let c = 0xffffffff;
  for (const b of chunks) for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const v = view(out);
  v.setUint32(0, data.length);
  out.set(ascii(type), 4);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(ascii(type), data));
  return out;
}

async function patchPng(file: File, rot: Rotation): Promise<Parts | null> {
  const sig = await read(file, 0, 8);
  if (!startsWith(sig, Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))) return null;
  let pos = 8;
  let afterIhdr = -1;
  while (pos + 8 <= file.size) {
    const h = await read(file, pos, pos + 8);
    const len = view(h).getUint32(0);
    const type = text(h, 4, 4);
    const end = pos + 12 + len;
    if (type === 'IHDR') afterIhdr = end;
    if (type === 'IDAT' || type === 'IEND') break;
    if (type === 'eXIf') {
      const tiff = await read(file, pos + 8, pos + 8 + len);
      const next = setTiffOrientation(tiff, composeOrientation(tiffOrientation(tiff), rot));
      return [file.slice(0, pos), pngChunk('eXIf', next), file.slice(end)];
    }
    pos = end;
  }
  if (afterIhdr < 0) return null;
  // Right after IHDR: before the image data, where Safari looks for it.
  return [file.slice(0, afterIhdr), pngChunk('eXIf', minimalTiff(composeOrientation(1, rot))), file.slice(afterIhdr)];
}

// ---------------------------------------------------------------------------
// WebP (RIFF)

async function patchWebp(file: File, rot: Rotation): Promise<Parts | null> {
  const hdr = await read(file, 0, 12);
  if (text(hdr, 0, 4) !== 'RIFF' || text(hdr, 8, 4) !== 'WEBP') return null;
  const riffEnd = Math.min(file.size, 8 + view(hdr).getUint32(4, true));
  const chunks: Array<{ type: string; start: number; end: number; size: number }> = [];
  for (let pos = 12; pos + 8 <= riffEnd; ) {
    const h = await read(file, pos, pos + 8);
    const size = view(h).getUint32(4, true);
    const end = pos + 8 + size + (size & 1);
    chunks.push({ type: text(h, 0, 4), start: pos, end: Math.min(end, riffEnd), size });
    pos = end;
  }
  if (!chunks.length) return null;

  const out: BlobPart[] = [];
  let total = 4; // 'WEBP'
  const push = (p: Blob | Uint8Array) => {
    out.push(p as BlobPart);
    total += p instanceof Blob ? p.size : p.length;
  };

  let vp8x = chunks[0].type === 'VP8X' ? await read(file, chunks[0].start, chunks[0].end) : null;
  if (!vp8x) {
    // A simple WebP: become an extended one, which can carry EXIF. Needs the canvas size.
    const c = chunks[0];
    const d = await read(file, c.start + 8, Math.min(c.end, c.start + 8 + 16));
    let w: number;
    let h: number;
    let alpha = false;
    if (c.type === 'VP8 ') {
      w = view(d).getUint16(6, true) & 0x3fff;
      h = view(d).getUint16(8, true) & 0x3fff;
    } else if (c.type === 'VP8L' && d[0] === 0x2f) {
      const bits = view(d).getUint32(1, true);
      w = (bits & 0x3fff) + 1;
      h = ((bits >>> 14) & 0x3fff) + 1;
      alpha = !!((bits >>> 28) & 1);
    } else return null;
    vp8x = new Uint8Array(18);
    vp8x.set(ascii('VP8X'));
    view(vp8x).setUint32(4, 10, true);
    vp8x[8] = alpha ? 0x10 : 0;
    const wv = w - 1;
    const hv = h - 1;
    vp8x.set([wv & 0xff, (wv >> 8) & 0xff, (wv >> 16) & 0xff, hv & 0xff, (hv >> 8) & 0xff, (hv >> 16) & 0xff], 12);
  }
  vp8x = vp8x.slice();
  vp8x[8] |= 0x08; // EXIF present
  push(vp8x);

  let exif: Uint8Array | null = null;
  for (const c of chunks) {
    if (c.type === 'VP8X') continue;
    if (c.type === 'EXIF') {
      exif = await read(file, c.start + 8, c.start + 8 + c.size);
      continue;
    }
    push(file.slice(c.start, c.end));
  }
  // Some writers put an "Exif\0\0" prefix in front of the TIFF block; keep it if so.
  const prefixed = !!exif && startsWith(exif, EXIF_ID);
  const tiff = exif ? exif.subarray(prefixed ? 6 : 0) : null;
  const next = tiff ? setTiffOrientation(tiff, composeOrientation(tiffOrientation(tiff), rot)) : minimalTiff(composeOrientation(1, rot));
  const data = prefixed ? concat(EXIF_ID, next) : next;
  const chunk = new Uint8Array(8 + data.length + (data.length & 1));
  chunk.set(ascii('EXIF'));
  view(chunk).setUint32(4, data.length, true);
  chunk.set(data, 8);
  push(chunk);

  const riff = new Uint8Array(12);
  riff.set(ascii('RIFF'));
  view(riff).setUint32(4, total, true);
  riff.set(ascii('WEBP'), 8);
  return [riff, ...out, file.slice(riffEnd)];
}

// ---------------------------------------------------------------------------
// MP4 / MOV (ISO base media)

interface Box {
  type: string;
  start: number; // offset of the box header
  data: number; // offset of the box's contents
  end: number;
}

function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  const v = view(b);
  for (let pos = from; pos + 8 <= to; ) {
    let size = v.getUint32(pos);
    let data = pos + 8;
    if (size === 1) {
      size = Number(v.getBigUint64(pos + 8));
      data += 8;
    } else if (size === 0) size = to - pos;
    if (size < 8 || pos + size > to) break;
    out.push({ type: text(b, pos + 4, 4), start: pos, data, end: pos + size });
    pos += size;
  }
  return out;
}
const child = (b: Uint8Array, box: Box | undefined, type: string, skip = 0) => (box ? boxes(b, box.data + skip, box.end).find((x) => x.type === type) : undefined);

async function patchMp4(file: File, rot: Rotation): Promise<Parts | null> {
  // Find moov among the top-level boxes (it may sit at the end, after the media data).
  let moovAt = -1;
  let moovSize = 0;
  for (let pos = 0; pos + 8 <= file.size; ) {
    const h = await read(file, pos, pos + 16);
    const hv = view(h);
    let size = hv.getUint32(0);
    if (size === 1) size = Number(hv.getBigUint64(8));
    else if (size === 0) size = file.size - pos;
    if (size < 8) return null;
    if (text(h, 4, 4) === 'moov') {
      moovAt = pos;
      moovSize = size;
      break;
    }
    pos += size;
  }
  if (moovAt < 0 || moovSize > 256 << 20) return null;
  const moov = await read(file, moovAt, moovAt + moovSize);
  const root = boxes(moov, 0, moov.length)[0];
  const v = view(moov);
  const patches: Array<[number, Uint8Array]> = [];

  for (const trak of boxes(moov, root.data, root.end).filter((x) => x.type === 'trak')) {
    const mdia = child(moov, trak, 'mdia');
    const hdlr = child(moov, mdia, 'hdlr');
    if (!hdlr || text(moov, hdlr.data + 8, 4) !== 'vide') continue;
    const tkhd = child(moov, trak, 'tkhd');
    if (!tkhd) continue;
    const m = tkhd.data + (moov[tkhd.data] === 1 ? 52 : 40);
    if (m + 36 > tkhd.end) continue;
    // The coded picture size, for the translation that keeps the turned picture in place.
    const stsd = child(moov, child(moov, child(moov, mdia, 'minf'), 'stbl'), 'stsd');
    const entry = stsd ? stsd.data + 8 : -1;
    const w = entry > 0 && entry + 36 <= stsd!.end ? v.getUint16(entry + 32) : v.getUint32(tkhd.end - 8) >>> 16;
    const h = entry > 0 && entry + 36 <= stsd!.end ? v.getUint16(entry + 34) : v.getUint32(tkhd.end - 4) >>> 16;

    // QuickTime matrix: [a b u; c d v; x y w], points as row vectors: x' = a·x + c·y + tx.
    let [a, b, c, d] = [v.getInt32(m), v.getInt32(m + 4), v.getInt32(m + 12), v.getInt32(m + 16)];
    // One clockwise quarter turn is [0 1; -1 0] on the right.
    for (let k = 0; k < rot / 90; k++) [a, b, c, d] = [-b, a, -d, c];
    const xs = [0, a * w, c * h, a * w + c * h];
    const ys = [0, b * w, d * h, b * w + d * h];
    const out = moov.slice(m, m + 36);
    const ov = view(out);
    ov.setInt32(0, a);
    ov.setInt32(4, b);
    ov.setInt32(12, c);
    ov.setInt32(16, d);
    ov.setInt32(24, -Math.min(...xs));
    ov.setInt32(28, -Math.min(...ys));
    patches.push([moovAt + m, out]);
  }
  if (!patches.length) return null;
  const parts: BlobPart[] = [];
  let at = 0;
  for (const [off, bytes] of patches) {
    parts.push(file.slice(at, off), bytes as BlobPart);
    at = off + bytes.length;
  }
  parts.push(file.slice(at));
  return parts;
}

// ---------------------------------------------------------------------------
// Matroska / WebM (EBML)

interface El {
  id: number;
  start: number;
  sizeAt: number; // offset of the size field
  sizeLen: number;
  data: number;
  end: number;
}

function vint(b: Uint8Array, at: number, keepMarker: boolean): { value: number; len: number; unknown: boolean } | null {
  const first = b[at];
  if (first === undefined || first === 0) return null;
  const len = Math.clz32(first) - 23;
  if (at + len > b.length || len > 8) return null;
  let value = keepMarker ? first : first & (0xff >> len);
  let ones = value === 0xff >> len;
  for (let i = 1; i < len; i++) {
    value = value * 256 + b[at + i];
    if (b[at + i] !== 0xff) ones = false;
  }
  return { value, len, unknown: !keepMarker && ones };
}

function el(b: Uint8Array, at: number): El | null {
  const id = vint(b, at, true);
  if (!id) return null;
  const size = vint(b, at + id.len, false);
  if (!size) return null;
  const data = at + id.len + size.len;
  return { id: id.value, start: at, sizeAt: at + id.len, sizeLen: size.len, data, end: size.unknown ? Infinity : data + size.value };
}

function children(b: Uint8Array, parent: El, stopAt = Infinity): El[] {
  const out: El[] = [];
  for (let pos = parent.data; pos < Math.min(parent.end, b.length); ) {
    const e = el(b, pos);
    if (!e) break;
    out.push(e);
    if (e.id === stopAt || e.end === Infinity) break;
    pos = e.end;
  }
  return out;
}

function writeSize(b: Uint8Array, at: number, len: number, value: number) {
  if (value >= 2 ** (7 * len) - 1) throw new Error('size does not fit');
  for (let i = len - 1; i >= 0; i--) {
    b[at + i] = value % 256;
    value = Math.floor(value / 256);
  }
  b[at] |= 0x80 >> (len - 1);
}

const ID = { Segment: 0x18538067, SeekHead: 0x114d9b74, Seek: 0x4dbb, SeekPosition: 0x53ac, Tracks: 0x1654ae6b, TrackEntry: 0xae, TrackType: 0x83, Video: 0xe0, Projection: 0x7670, PoseRoll: 0x7675, Void: 0xec, Cluster: 0x1f43b675, Crc: 0xbf };

function uint(b: Uint8Array, e: El) {
  let v = 0;
  for (let i = e.data; i < e.end; i++) v = v * 256 + b[i];
  return v;
}

async function patchMkv(file: File, rot: Rotation): Promise<Parts | null> {
  const head = await read(file, 0, Math.min(file.size, 8 << 20));
  const ebml = el(head, 0);
  if (!ebml || ebml.id !== 0x1a45dfa3) return null;
  const seg = el(head, ebml.end);
  if (!seg || seg.id !== ID.Segment) return null;
  const top = children(head, seg, ID.Cluster);
  const cluster = top.find((e) => e.id === ID.Cluster);
  if (!cluster) return null; // headers longer than we read: leave it
  const headLen = cluster.start;
  const tracks = top.find((e) => e.id === ID.Tracks);
  if (!tracks || tracks.end > headLen) return null;
  const entry = children(head, tracks).find((t) => t.id === ID.TrackEntry && children(head, t).some((c) => c.id === ID.TrackType && uint(head, c) === 1));
  const video = entry && children(head, entry).find((c) => c.id === ID.Video);
  if (!entry || !video) return null;
  const projection = children(head, video).find((c) => c.id === ID.Projection);
  const pose = projection && children(head, projection).find((c) => c.id === ID.PoseRoll);

  // Roll is counter-clockwise, in degrees, -180…180.
  const rollOf = (current: number) => {
    let r = current - rot;
    while (r <= -180) r += 360;
    while (r > 180) r -= 360;
    return r;
  };

  if (pose && (pose.end - pose.data === 4 || pose.end - pose.data === 8)) {
    const out = head.slice(0, headLen);
    const v = view(out);
    const n = pose.end - pose.data;
    const current = n === 4 ? v.getFloat32(pose.data) : v.getFloat64(pose.data);
    if (n === 4) v.setFloat32(pose.data, rollOf(current));
    else v.setFloat64(pose.data, rollOf(current));
    return [out, file.slice(headLen)];
  }

  // Insert a PoseRoll (into an existing Projection) or a whole Projection into Video.
  const roll = new Uint8Array(7);
  roll.set([0x76, 0x75, 0x84]);
  view(roll).setFloat32(3, rollOf(0));
  const insert = projection ? roll : concat(Uint8Array.of(0x76, 0x70, 0x80 | roll.length), roll);
  const parentsOfInsert = projection ? [projection, video, entry, tracks] : [video, entry, tracks];
  const insertAt = parentsOfInsert[0].end;
  const delta = insert.length;

  // Absorb the extra bytes in a Void at the Segment's top level, so the clusters, and
  // every offset that points at them, stay where they are.
  const voids = top.filter((e) => e.id === ID.Void && e.end - e.data >= delta && e.end <= headLen);
  const pad = voids.sort((x, y) => Math.abs(x.start - insertAt) - Math.abs(y.start - insertAt))[0];
  if (!pad) return null;

  const old = head.subarray(0, headLen);
  const fixed = old.slice();
  for (const p of parentsOfInsert) writeSize(fixed, p.sizeAt, p.sizeLen, p.end - p.data + delta);
  writeSize(fixed, pad.sizeAt, pad.sizeLen, pad.end - pad.data - delta);

  // Top-level elements between the Void and the insertion point move by delta.
  const before = pad.start < insertAt;
  const [lo, hi, shift] = before ? [pad.end, insertAt, -delta] : [insertAt, pad.start, delta];
  for (const sh of top.filter((e) => e.id === ID.SeekHead)) {
    for (const s of children(old, sh).filter((c) => c.id === ID.Seek)) {
      const p = children(old, s).find((c) => c.id === ID.SeekPosition);
      if (!p) continue;
      const pos = uint(old, p) + seg.data;
      if (pos >= lo && pos < hi) {
        let value = pos - seg.data + shift;
        if (value < 0 || value >= 2 ** (8 * (p.end - p.data))) return null;
        for (let i = p.end - 1; i >= p.data; i--) {
          fixed[i] = value % 256;
          value = Math.floor(value / 256);
        }
      }
    }
  }

  // Now splice, in old coordinates: drop delta bytes from the Void's padding, add the element.
  const out = before
    ? concat(fixed.subarray(0, pad.end - delta), fixed.subarray(pad.end, insertAt), insert, fixed.subarray(insertAt))
    : concat(fixed.subarray(0, insertAt), insert, fixed.subarray(insertAt, pad.end - delta), fixed.subarray(pad.end));
  if (out.length !== headLen) return null;

  // Re-check the layout, and refresh CRC-32s of the top-level elements we changed.
  const seg2 = el(out, ebml.end)!;
  const top2 = children(out, seg2, ID.Cluster);
  if (top2[top2.length - 1]?.end !== headLen) return null;
  for (const e of top2) {
    if (e.id !== ID.Tracks && e.id !== ID.SeekHead && e.id !== ID.Void) continue;
    const kids = children(out, e);
    if (kids[0]?.id === ID.Crc && kids[0].end - kids[0].data === 4) view(out).setUint32(kids[0].data, crc32(out.subarray(kids[0].end, e.end)), true);
  }
  return [out, file.slice(headLen)];
}

// ---------------------------------------------------------------------------
// Reading the orientation back (tests and checks)

export async function readOrientation(file: Blob): Promise<number | null> {
  const name = file instanceof File ? file.name : '';
  const f = FORMATS[extOf(name)];
  const b = await read(file, 0, Math.min(file.size, 4 << 20));
  if (f === 'jpeg') {
    for (let pos = 2; pos + 4 <= b.length; ) {
      const m = b[pos + 1];
      if (m === 0xda) break;
      const len = view(b).getUint16(pos + 2);
      if (m === 0xe1 && startsWith(b, EXIF_ID, pos + 4)) return tiffOrientation(b.subarray(pos + 10, pos + 2 + len));
      pos += 2 + len;
    }
    return 1;
  }
  if (f === 'png') {
    for (let pos = 8; pos + 8 <= b.length; ) {
      const len = view(b).getUint32(pos);
      if (text(b, pos + 4, 4) === 'eXIf') return tiffOrientation(b.subarray(pos + 8, pos + 8 + len));
      pos += 12 + len;
    }
    return 1;
  }
  if (f === 'webp') {
    for (let pos = 12; pos + 8 <= b.length; ) {
      const size = view(b).getUint32(pos + 4, true);
      if (text(b, pos, 4) === 'EXIF') {
        const d = b.subarray(pos + 8, pos + 8 + size);
        return tiffOrientation(d.subarray(startsWith(d, EXIF_ID) ? 6 : 0));
      }
      pos += 8 + size + (size & 1);
    }
    return 1;
  }
  return null;
}
