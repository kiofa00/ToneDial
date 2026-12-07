const fs = require('fs');
const path = require('path');

const BASE_GENRE_PREFIXES = new Set([
  'VIE', 'ENG', 'ENGLISH', 'CHINA', 'JAPAN', 'KOREA',
  'SPAIN', 'SPANISH', 'FRENCH', 'RUSSIA', 'THAI', 'POR', 'PHI', 'INDO',
  'CHILL', 'LOFI', 'LOL'
]);

const HEADER_READ_BYTES = 16384;

function readSyncsafeInt(buf, offset) {
  return (
    ((buf[offset] & 0x7f) << 21) |
    ((buf[offset + 1] & 0x7f) << 14) |
    ((buf[offset + 2] & 0x7f) << 7) |
    (buf[offset + 3] & 0x7f)
  );
}

function decodeTextFrame(buf) {
  if (!buf || buf.length === 0) return '';
  const encoding = buf[0];
  const payload = buf.subarray(1);
  let text = '';
  if (encoding === 0) {
    // ISO-8859-1 / Latin1
    text = payload.toString('latin1');
  } else if (encoding === 1) {
    // UTF-16 with BOM
    if (payload.length >= 2) {
      if (payload[0] === 0xff && payload[1] === 0xfe) {
        text = payload.subarray(2).toString('utf16le');
      } else if (payload[0] === 0xfe && payload[1] === 0xff) {
        text = swapUtf16BeToLe(payload.subarray(2)).toString('utf16le');
      } else {
        text = payload.toString('utf16le');
      }
    }
  } else if (encoding === 2) {
    // UTF-16BE without BOM
    text = swapUtf16BeToLe(payload).toString('utf16le');
  } else if (encoding === 3) {
    // UTF-8
    text = payload.toString('utf8');
  } else {
    text = payload.toString('utf8');
  }
  return text.replace(/\0+$/g, '').replace(/\0/g, ' ').trim();
}

function swapUtf16BeToLe(buf) {
  const evenLen = buf.length - (buf.length % 2);
  const out = Buffer.allocUnsafe(evenLen);
  for (let i = 0; i < evenLen; i += 2) {
    out[i] = buf[i + 1];
    out[i + 1] = buf[i];
  }
  return out;
}

const BITRATES_MPEG1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_MPEG2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLERATES_MPEG1 = [44100, 48000, 32000, 0];
const SAMPLERATES_MPEG2 = [22050, 24000, 16000, 0];
const SAMPLERATES_MPEG25 = [11025, 12000, 8000, 0];

function estimateDurationFromMpeg(buf, startOffset, statSize, id3TotalSize) {
  const limit = Math.min(buf.length - 4, startOffset + 4096);
  for (let i = Math.max(0, startOffset); i < limit; i++) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) continue;

    const b1 = buf[i + 1];
    const b2 = buf[i + 2];
    const b3 = buf[i + 3];

    const versionBits = (b1 >> 3) & 0x03; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
    const layerBits = (b1 >> 1) & 0x03;   // 1 = Layer III
    const bitrateIdx = (b2 >> 4) & 0x0f;
    const sampleIdx = (b2 >> 2) & 0x03;
    const channelMode = (b3 >> 6) & 0x03; // 3 = mono

    if (versionBits === 1 || layerBits !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || sampleIdx === 3) {
      continue;
    }

    const isMpeg1 = versionBits === 3;
    const bitrateKbps = isMpeg1 ? BITRATES_MPEG1_L3[bitrateIdx] : BITRATES_MPEG2_L3[bitrateIdx];
    const sampleRate =
      versionBits === 3
        ? SAMPLERATES_MPEG1[sampleIdx]
        : versionBits === 2
          ? SAMPLERATES_MPEG2[sampleIdx]
          : SAMPLERATES_MPEG25[sampleIdx];

    if (!bitrateKbps || !sampleRate) continue;

    // Check Xing / Info VBR header
    const sideInfoSize = isMpeg1 ? (channelMode === 3 ? 17 : 32) : (channelMode === 3 ? 9 : 17);
    const xingOffset = i + 4 + sideInfoSize;
    if (xingOffset + 12 <= buf.length) {
      const tag = buf.toString('ascii', xingOffset, xingOffset + 4);
      if (tag === 'Xing' || tag === 'Info') {
        const flags = buf.readUInt32BE(xingOffset + 4);
        if (flags & 0x01 && xingOffset + 12 <= buf.length) {
          const frames = buf.readUInt32BE(xingOffset + 8);
          if (frames > 0) {
            const samplesPerFrame = isMpeg1 ? 1152 : 576;
            const dur = (frames * samplesPerFrame) / sampleRate;
            if (dur > 0 && dur < 7200) return Math.round(dur * 10) / 10;
          }
        }
      }
    }

    // Check VBRI header
    const vbriOffset = i + 4 + 32;
    if (vbriOffset + 18 <= buf.length && buf.toString('ascii', vbriOffset, vbriOffset + 4) === 'VBRI') {
      const frames = buf.readUInt32BE(vbriOffset + 14);
      if (frames > 0) {
        const samplesPerFrame = isMpeg1 ? 1152 : 576;
        const dur = (frames * samplesPerFrame) / sampleRate;
        if (dur > 0 && dur < 7200) return Math.round(dur * 10) / 10;
      }
    }

    // Fallback CBR estimate
    if (statSize > id3TotalSize) {
      const audioBytes = statSize - id3TotalSize;
      const dur = (audioBytes * 8) / (bitrateKbps * 1000);
      if (dur > 0 && dur < 7200) return Math.round(dur * 10) / 10;
    }
    break;
  }
  return 0;
}

function parseFilenameParts(filename) {
  const base = path.basename(filename, path.extname(filename));
  const match = filename.match(/^\[([^\]]+)\]\s+(.+)\.mp3$/i);
  if (match) {
    const prefix = match[1].trim();
    const titleFromName = match[2].trim();
    const isBaseGenre = BASE_GENRE_PREFIXES.has(prefix.toUpperCase());
    return {
      prefix,
      titleFromName,
      isFeaturedArtist: !isBaseGenre
    };
  }
  return {
    prefix: 'OTHER',
    titleFromName: base,
    isFeaturedArtist: false
  };
}

async function parseMp3Header(filePath, statSize) {
  const filename = path.basename(filePath);
  const nameInfo = parseFilenameParts(filename);

  let title = '';
  let artist = '';
  let genre = '';
  let tlenMs = 0;
  let id3TotalSize = 0;
  let buf = Buffer.alloc(0);

  let fh;
  try {
    fh = await fs.promises.open(filePath, 'r');
    const readBuf = Buffer.allocUnsafe(HEADER_READ_BYTES);
    const { bytesRead } = await fh.read(readBuf, 0, HEADER_READ_BYTES, 0);
    buf = readBuf.subarray(0, bytesRead);
  } finally {
    if (fh) await fh.close().catch(() => {});
  }

  if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'ID3') {
    const majorVersion = buf[3];
    const flags = buf[5];
    const tagSize = readSyncsafeInt(buf, 6);
    id3TotalSize = 10 + tagSize;

    // If ID3 tag happens to exceed 16KB (rare here since cover art is stripped), read full tag up to 256KB
    if (id3TotalSize > buf.length && id3TotalSize <= 262144) {
      let fh2;
      try {
        fh2 = await fs.promises.open(filePath, 'r');
        const larger = Buffer.allocUnsafe(Math.min(statSize, id3TotalSize + 4096));
        const { bytesRead } = await fh2.read(larger, 0, larger.length, 0);
        buf = larger.subarray(0, bytesRead);
      } catch {
        // continue with initial buffer
      } finally {
        if (fh2) await fh2.close().catch(() => {});
      }
    }

    let pos = 10;
    const hasExtendedHeader = (flags & 0x40) !== 0;
    if (hasExtendedHeader && pos + 4 <= buf.length) {
      const extSize = majorVersion === 4 ? readSyncsafeInt(buf, pos) : buf.readUInt32BE(pos);
      pos += majorVersion === 4 ? extSize : extSize + 4;
    }

    const endPos = Math.min(buf.length, id3TotalSize);
    while (pos + 10 <= endPos) {
      const frameId = buf.toString('ascii', pos, pos + 4);
      if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

      const frameSize =
        majorVersion >= 4 ? readSyncsafeInt(buf, pos + 4) : buf.readUInt32BE(pos + 4);
      if (frameSize <= 0 || pos + 10 + frameSize > endPos + 1) break;

      const dataStart = pos + 10;
      const dataEnd = Math.min(endPos, dataStart + frameSize);
      const frameData = buf.subarray(dataStart, dataEnd);

      if (frameId === 'TIT2' && !title) {
        title = decodeTextFrame(frameData);
      } else if (frameId === 'TPE1' && !artist) {
        artist = decodeTextFrame(frameData);
      } else if (frameId === 'TCON' && !genre) {
        genre = decodeTextFrame(frameData).replace(/^\(\d+\)/, '').trim();
      } else if (frameId === 'TLEN' && !tlenMs) {
        const parsed = parseInt(decodeTextFrame(frameData), 10);
        if (Number.isFinite(parsed) && parsed > 0) tlenMs = parsed;
      }

      pos = dataStart + frameSize;
    }
  }

  let duration = tlenMs > 0 ? Math.round((tlenMs / 1000) * 10) / 10 : 0;
  if (!duration) {
    duration = estimateDurationFromMpeg(buf, id3TotalSize, statSize, id3TotalSize);
  }
  if (!duration && statSize > id3TotalSize) {
    // Fallback assuming ~220kbps VBR
    duration = Math.round((((statSize - id3TotalSize) * 8) / 220000) * 10) / 10;
  }

  const normalizedGenre = (
    genre ||
    (nameInfo.isFeaturedArtist ? '' : nameInfo.prefix) ||
    'OTHER'
  ).toUpperCase();

  return {
    file: filename,
    prefix: nameInfo.prefix,
    isFeaturedArtist: nameInfo.isFeaturedArtist,
    title: title || nameInfo.titleFromName,
    artist: artist || (nameInfo.isFeaturedArtist ? nameInfo.prefix : 'Unknown Artist'),
    genre: normalizedGenre,
    duration: duration || 0
  };
}

module.exports = {
  parseMp3Header,
  parseFilenameParts,
  BASE_GENRE_PREFIXES
};
