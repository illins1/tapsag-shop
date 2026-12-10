// _media.js — the permanent media rule, enforced on the server.
// A gift MUST carry a real photo or video. Text alone (verse + note) is never a gift.
// We check the declared type, the data-URL header AND the file's actual leading bytes
// ("magic numbers"), so a renamed/forged payload is rejected.

const MEDIA_REQUIRED_MSG = 'Please add at least one photo or video before sending your gift.';
const MAX_MEDIA_CHARS = 6_000_000; // Netlify buffered request limit is ~6MB; stay at/under it
const MIN_MEDIA_BYTES = 100;

const DATA_URL_RE = /^data:([a-z]+\/[a-z0-9.+-]+)(?:;[a-z0-9=._-]+)*;base64,/i;

const IMAGE_MIMES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'];
const VIDEO_MIMES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v', 'video/3gpp'];

function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image';            // JPEG
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image'; // PNG
  if (buf.slice(0, 3).toString('latin1') === 'GIF') return 'image';                      // GIF
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'image'; // WebP
  if (buf.slice(4, 8).toString('latin1') === 'ftyp') {                                  // ISO-BMFF: mp4/mov/heic
    const brand = buf.slice(8, 12).toString('latin1');
    return /^(heic|heix|hevc|heim|heis|mif1|msf1)/.test(brand) ? 'image' : 'video';
  }
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video'; // WebM/Matroska
  return null;
}

// Returns { ok:true, kind, bytes } or { ok:false, status, error }.
function validateMedia(mediaType, mediaData) {
  const missing = { ok: false, status: 400, error: MEDIA_REQUIRED_MSG };
  if (mediaType !== 'photo' && mediaType !== 'video') return missing;
  if (typeof mediaData !== 'string' || mediaData.length === 0) return missing;
  if (mediaData.length > MAX_MEDIA_CHARS) {
    return { ok: false, status: 413, error: 'Media file too large. Try a shorter video or a photo instead.' };
  }
  const m = DATA_URL_RE.exec(mediaData);
  if (!m) return missing;
  const mime = m[1].toLowerCase();
  const declared = IMAGE_MIMES.includes(mime) ? 'image' : VIDEO_MIMES.includes(mime) ? 'video' : null;
  const expected = mediaType === 'photo' ? 'image' : 'video';
  if (declared !== expected) return { ok: false, status: 415, error: 'That file type isn’t supported. Please use a photo or a video.' };

  const b64 = mediaData.slice(m[0].length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 === 1) return missing; // corrupt / truncated upload
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < MIN_MEDIA_BYTES) return missing;
  const actual = sniff(buf);
  if (actual !== expected) return { ok: false, status: 415, error: 'That file doesn’t look like a valid ' + (expected === 'image' ? 'photo' : 'video') + '. Please try another.' };
  return { ok: true, kind: expected, bytes: buf.length };
}

module.exports = { validateMedia, MEDIA_REQUIRED_MSG, MAX_MEDIA_CHARS };
