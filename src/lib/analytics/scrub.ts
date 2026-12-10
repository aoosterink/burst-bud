/**
 * Names never leave the browser. Every folder and file name the app has seen this Visit is kept in
 * memory (never stored), and scrub() replaces them, plus anything shaped like a path or a media
 * file name, in any text about to be sent.
 */

const names = new Set<string>();
let ordered: string[] | null = null;

/** Shorter names would wreck ordinary words; the path and file-name patterns still catch them. */
const MIN_NAME = 3;

const MEDIA_EXT =
  'jpe?g|png|webp|avif|hei[cf]|gif|tiff?|cr[23w]|nef|nrw|arw|srf|sr2|raf|orf|rw2|dng|pef|srw|x3f|mp4|mov|m4v|webm|mkv|avi|mts|m2ts|3gp|xmp|zip';
/** A file name with a media extension: `IMG_0845.JPG`, `my photo.heic`. */
const FILE_RE = new RegExp(`[^\\s\\\\/"'\`<>|:*?()\\[\\]{},;]*[^\\s\\\\/"'\`<>|:*?()\\[\\]{},;.]\\.(?:${MEDIA_EXT})\\b`, 'gi');
/** Something path-shaped (`/Users/a/b`, `C:\\x\\y`, `~/x/y`, `folder/sub/file`), but not a URL. */
const PATH_RE = /(?<![\w:/.@-])(?:[A-Za-z]:|~)?(?:[\\/][^\s\\/"'`<>|]+){2,}[\\/]?|(?<![\w:/.@-])[^\s\\/"'`<>|:]+(?:[\\/][^\s\\/"'`<>|:]+){2,}/g;

export const NAME = '<name>';
export const FILE = '<file>';
export const PATH = '<path>';

/** Remember the names in these relative paths (every folder, the file, the file without its extension). */
export function rememberNames(paths: Iterable<string>, root?: string) {
  const before = names.size;
  const add = (s: string | undefined) => {
    const t = s?.trim();
    if (t && t.length >= MIN_NAME) names.add(t.toLowerCase());
  };
  add(root);
  for (const p of paths) {
    add(p);
    for (const part of p.split(/[\\/]/)) {
      add(part);
      const dot = part.lastIndexOf('.');
      if (dot > 0) add(part.slice(0, dot));
    }
  }
  if (names.size !== before) ordered = null;
}

/** For tests. */
export function forgetNames() {
  names.clear();
  ordered = null;
}

function replaceNames(s: string): string {
  if (!names.size) return s;
  ordered ??= [...names].sort((a, b) => b.length - a.length);
  let lower = s.toLowerCase();
  for (const n of ordered) {
    if (!lower.includes(n)) continue;
    let out = '';
    let from = 0;
    for (let i = lower.indexOf(n); i !== -1; i = lower.indexOf(n, from)) {
      out += s.slice(from, i) + NAME;
      from = i + n.length;
    }
    s = out + s.slice(from);
    lower = s.toLowerCase();
  }
  return s;
}

/** Names, media file names and paths in a piece of text, replaced. */
export function scrub(s: string): string {
  return replaceNames(s).replace(FILE_RE, FILE).replace(PATH_RE, PATH);
}

/** Only the names: for URLs, where the path pattern would also hit the address itself. */
export const scrubNamesOnly = (s: string) => replaceNames(s);

/** Tests and the leak checks use these to look for anything that slipped through. */
export const LEAK_PATTERNS = {
  file: new RegExp(`\\.(?:${MEDIA_EXT})\\b`, 'i'),
  path: /(?<![\w:/.@-])(?:[A-Za-z]:|~)?(?:[\\/][^\s\\/"'`<>|]+){2,}/,
  ip: /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])|\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b/i,
};
