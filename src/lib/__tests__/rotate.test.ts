import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { composeOrientation, readOrientation, rotateFile, setTiffOrientation, type Rotation } from '../rotate';

const img = () => sharp({ create: { width: 40, height: 20, channels: 3, background: '#c33' } });
const asFile = (buf: Buffer | Uint8Array, name: string) => new File([buf as BlobPart], name, { lastModified: 1_700_000_000_000 });
const bytes = async (f: Blob) => Buffer.from(await f.arrayBuffer());

describe('composeOrientation', () => {
  it('turns the plain orientation', () => {
    expect([0, 90, 180, 270].map((r) => composeOrientation(1, r as Rotation))).toEqual([1, 6, 3, 8]);
  });
  it('adds turns to an existing one', () => {
    expect(composeOrientation(6, 90)).toBe(3);
    expect(composeOrientation(8, 90)).toBe(1);
    expect(composeOrientation(3, 270)).toBe(6);
  });
  it('keeps a mirror', () => {
    expect(composeOrientation(2, 90)).toBe(7);
    expect(composeOrientation(2, 180)).toBe(4);
  });
});

describe('setTiffOrientation', () => {
  it('adds the tag to an IFD0 without one, keeping the other entries', () => {
    // II*, IFD0 at 8 with one entry (ImageWidth = 40), next IFD 0.
    const t = new Uint8Array(26);
    const v = new DataView(t.buffer);
    t.set([0x49, 0x49, 0x2a, 0]);
    v.setUint32(4, 8, true);
    v.setUint16(8, 1, true);
    v.setUint16(10, 0x0100, true);
    v.setUint16(12, 3, true);
    v.setUint32(14, 1, true);
    v.setUint16(18, 40, true);
    const out = setTiffOrientation(t, 6);
    const ov = new DataView(out.buffer);
    const ifd = ov.getUint32(4, true);
    expect(ov.getUint16(ifd, true)).toBe(2);
    expect(ov.getUint16(ifd + 2, true)).toBe(0x0100);
    expect(ov.getUint16(ifd + 14, true)).toBe(0x0112);
    expect(ov.getUint16(ifd + 22, true)).toBe(6);
  });
});

describe('rotateFile: photos', () => {
  it('JPEG without EXIF gets an orientation, image data untouched', async () => {
    const src = await img().jpeg().toBuffer();
    const { file, outcome } = await rotateFile(asFile(src, 'a.jpg'), 90);
    expect(outcome).toBe('rotated');
    expect(await readOrientation(file)).toBe(6);
    expect((await sharp(await bytes(file)).metadata()).orientation).toBe(6);
    expect(file.lastModified).toBe(1_700_000_000_000);
    // Same scan data: the original's bytes after its header are all still there.
    expect((await bytes(file)).includes(src.subarray(src.length - 200))).toBe(true);
  });

  it('JPEG with an orientation adds to it, keeping the size', async () => {
    const src = await img().jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const { file } = await rotateFile(asFile(src, 'a.JPG'), 90);
    expect(await readOrientation(file)).toBe(3);
    expect(file.size).toBe(src.length);
    const back = await rotateFile(asFile(await bytes(file), 'a.jpg'), 270);
    expect(await readOrientation(back.file)).toBe(6);
  });

  it('PNG gets an eXIf chunk before the image data', async () => {
    const src = await img().png().toBuffer();
    const { file, outcome } = await rotateFile(asFile(src, 'a.png'), 270);
    expect(outcome).toBe('rotated');
    expect(await readOrientation(file)).toBe(8);
    const buf = await bytes(file);
    expect(buf.indexOf('eXIf')).toBeLessThan(buf.indexOf('IDAT'));
    expect((await sharp(buf).metadata()).orientation).toBe(8);
    // Turning again replaces the chunk instead of adding another.
    const again = await rotateFile(asFile(buf, 'a.png'), 90);
    expect(await readOrientation(again.file)).toBe(1);
    expect((await bytes(again.file)).toString('latin1').split('eXIf').length).toBe(2);
  });

  it('WebP (simple and extended) gets an EXIF chunk', async () => {
    for (const lossless of [false, true]) {
      const src = await img().webp({ lossless }).toBuffer();
      const { file, outcome } = await rotateFile(asFile(src, 'a.webp'), 180);
      expect(outcome).toBe('tagged');
      expect(await readOrientation(file)).toBe(3);
      const meta = await sharp(await bytes(file)).metadata();
      expect([meta.width, meta.height, meta.orientation]).toEqual([40, 20, 3]);
    }
    const ext = await img().webp().withMetadata({ orientation: 6 }).toBuffer();
    const { file } = await rotateFile(asFile(ext, 'b.webp'), 90);
    expect((await sharp(await bytes(file)).metadata()).orientation).toBe(3);
  });

  it('leaves other formats alone', async () => {
    const f = asFile(Buffer.from('x'), 'a.heic');
    expect(await rotateFile(f, 90)).toEqual({ file: f, outcome: 'unchanged' });
  });
});

const hasFfmpeg = (() => {
  try {
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

/** ffprobe's rotation for the first video stream (counter-clockwise degrees, as ffmpeg reports it). */
function probeRotation(path: string): number {
  const out = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', path]).toString());
  const sd = out.streams[0].side_data_list?.find((s: { rotation?: number }) => s.rotation !== undefined);
  return sd ? sd.rotation : 0;
}

describe.skipIf(!hasFfmpeg)('rotateFile: videos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'burst-rotate-'));
  const make = (name: string, args: string[]) => {
    const p = join(dir, name);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=64x36:rate=10:duration=1', ...args, p]);
    return p;
  };
  const roundTrip = async (path: string, rot: Rotation) => {
    const { file, outcome } = await rotateFile(asFile(readFileSync(path), path.split('/').pop()!), rot);
    const out = path.replace(/(\.\w+)$/, `-r${rot}$1`);
    writeFileSync(out, await bytes(file));
    return { out, outcome, size: file.size };
  };

  it('MP4: sets the display matrix, same size, still decodes', async () => {
    const p = make('a.mp4', ['-pix_fmt', 'yuv420p']);
    for (const [rot, want] of [[90, -90], [180, 180], [270, 90]] as const) {
      const { out, outcome, size } = await roundTrip(p, rot);
      expect(outcome).toBe('rotated');
      expect(size).toBe(readFileSync(p).length);
      expect(Math.abs(probeRotation(out))).toBe(Math.abs(want));
      if (rot !== 180) expect(Math.sign(probeRotation(out))).toBe(Math.sign(want));
      execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-f', 'null', '-']);
    }
  });

  it('MP4 that is already turned: adds to it', async () => {
    const p = make('b.mov', ['-pix_fmt', 'yuv420p']);
    const once = await roundTrip(p, 90);
    const twice = await roundTrip(once.out, 90);
    expect(Math.abs(probeRotation(twice.out))).toBe(180);
  });

  it('MKV / WebM: writes ProjectionPoseRoll into the padding, file still decodes', async () => {
    for (const name of ['c.mkv', 'd.webm']) {
      const p = make(name, name.endsWith('webm') ? ['-c:v', 'libvpx-vp9', '-reserve_index_space', '200'] : ['-reserve_index_space', '200']);
      const { out, outcome, size } = await roundTrip(p, 90);
      expect(size).toBe(readFileSync(p).length);
      expect(outcome).toBe('tagged');
      // ffmpeg reads the roll as the same display rotation an MP4 turned 90° clockwise gets.
      expect(probeRotation(out)).toBe(-90);
      {
        // Still a valid file that decodes end to end.
        execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-f', 'null', '-']);
        const again = await roundTrip(out, 90);
        expect(again.outcome).toBe('tagged');
        execFileSync('ffmpeg', ['-v', 'error', '-i', again.out, '-f', 'null', '-']);
      }
    }
  });
});
