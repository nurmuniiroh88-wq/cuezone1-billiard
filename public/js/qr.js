// Zero-dependency standards-compliant QR Code (Model 2, Byte Mode, EC Level L)
// + EMVCo / QRIS payload builder with CRC16-CCITT checksum.
(function (global) {
  'use strict';

  // GF(256) with primitive polynomial 0x11D
  const EXP = new Array(512);
  const LOG = new Array(256).fill(0);
  {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  }
  function gfMul(a, b) { return (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]]; }
  function polyMul(p, q) {
    const out = new Array(p.length + q.length - 1).fill(0);
    for (let i = 0; i < p.length; i++) {
      for (let j = 0; j < q.length; j++) {
        out[i + j] ^= gfMul(p[i], q[j]);
      }
    }
    return out;
  }
  function rsGenPoly(degree) {
    let g = [1];
    for (let i = 0; i < degree; i++) g = polyMul(g, [1, EXP[i]]);
    return g;
  }
  function rsEncode(data, ecLen) {
    const gen = rsGenPoly(ecLen);
    const buf = data.concat(new Array(ecLen).fill(0));
    for (let i = 0; i < data.length; i++) {
      const factor = buf[i];
      if (factor !== 0) {
        for (let j = 0; j < gen.length; j++) {
          buf[i + j] ^= gfMul(gen[j], factor);
        }
      }
    }
    return buf.slice(data.length);
  }

  // Version table for EC Level L: [size, dataCodewords, ecPerBlock, blocks]
  // Covers payloads up to 271 bytes (Version 10) — plenty for QRIS & booking codes.
  const VER_L = [
    null,
    [21, 19, 7, 1],    // v1: max 17 bytes
    [25, 34, 10, 1],   // v2: max 32 bytes
    [29, 55, 15, 1],   // v3: max 53 bytes
    [33, 80, 20, 1],   // v4: max 78 bytes
    [37, 108, 26, 1],  // v5: max 106 bytes
    [41, 136, 18, 2],  // v6: max 134 bytes
    [45, 156, 20, 2],  // v7: max 154 bytes
    [49, 194, 24, 2],  // v8: max 192 bytes
    [53, 232, 30, 2],  // v9: max 230 bytes
    [57, 274, 18, 4]   // v10: max 271 bytes
  ];
  const ALIGN = [
    null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]
  ];

  // BCH format info for EC level L (01) and mask 0..7, pre-masked with 0x5412
  function computeFormatBits(mask) {
    const data = (1 << 3) | mask; // EC L = 01
    let d = data << 10;
    const g = 0x537;
    for (let i = 14; i >= 10; i--) {
      if ((d >> i) & 1) d ^= g << (i - 10);
    }
    return ((data << 10) | d) ^ 0x5412;
  }

  function computeVersionBits(ver) {
    let d = ver << 12;
    const g = 0x1f25;
    for (let i = 17; i >= 12; i--) {
      if ((d >> i) & 1) d ^= g << (i - 12);
    }
    return (ver << 12) | d;
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(str));
    const s = unescape(encodeURIComponent(str));
    const out = [];
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }

  function buildCodewords(bytes, ver) {
    const [, totalDataCW, ecPerBlock, numBlocks] = VER_L[ver];
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, ver < 10 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);
    const maxBits = totalDataCW * 8;
    const term = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCW = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataCW.push(b);
    }
    let padToggle = 0;
    while (dataCW.length < totalDataCW) {
      dataCW.push(padToggle ? 0x11 : 0xec);
      padToggle ^= 1;
    }

    // Split into blocks (for v1..v10 with EC L, handle unequal block lengths cleanly)
    const shortLen = Math.floor(totalDataCW / numBlocks);
    const numLong = totalDataCW % numBlocks;
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let b = 0; b < numBlocks; b++) {
      const len = shortLen + (b >= numBlocks - numLong ? 1 : 0);
      const blk = dataCW.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecPerBlock));
    }

    const result = [];
    const maxBlockLen = shortLen + (numLong > 0 ? 1 : 0);
    for (let i = 0; i < maxBlockLen; i++) {
      for (let b = 0; b < numBlocks; b++) {
        if (i < dataBlocks[b].length) result.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let b = 0; b < numBlocks; b++) result.push(ecBlocks[b][i]);
    }
    return result;
  }

  function makeMatrix(size) {
    return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  }

  function placeFinder(mat, fn, r0, c0) {
    const size = mat.length;
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        let dark = 0;
        if (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) {
          if (dr === 0 || dr === 6 || dc === 0 || dc === 6) dark = 1;
          else if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) dark = 1;
        }
        mat[r][c] = dark;
        fn[r][c] = 1;
      }
    }
  }

  function placeAlignment(mat, fn, cr, cc) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const r = cr + dr, c = cc + dc;
        const dark = (Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0)) ? 1 : 0;
        mat[r][c] = dark;
        fn[r][c] = 1;
      }
    }
  }

  function maskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  }

  function placeFormat(mat, fn, mask) {
    const size = mat.length;
    const bits = computeFormatBits(mask);
    for (let i = 0; i < 15; i++) {
      const bit = (bits >> i) & 1;
      // Vertical top-left / bottom-left
      if (i < 6) { mat[i][8] = bit; fn[i][8] = 1; }
      else if (i < 8) { mat[i + 1][8] = bit; fn[i + 1][8] = 1; }
      else { mat[size - 15 + i][8] = bit; fn[size - 15 + i][8] = 1; }
      // Horizontal top-right / top-left
      if (i < 8) { mat[8][size - i - 1] = bit; fn[8][size - i - 1] = 1; }
      else if (i < 9) { mat[8][7] = bit; fn[8][7] = 1; }
      else { mat[8][14 - i] = bit; fn[8][14 - i] = 1; }
    }
    mat[size - 8][8] = 1;
    fn[size - 8][8] = 1;
  }

  function placeVersion(mat, fn, ver) {
    if (ver < 7) return;
    const size = mat.length;
    const bits = computeVersionBits(ver);
    for (let i = 0; i < 18; i++) {
      const bit = (bits >> i) & 1;
      const a = Math.floor(i / 3);
      const b = i % 3;
      mat[size - 11 + b][a] = bit; fn[size - 11 + b][a] = 1;
      mat[a][size - 11 + b] = bit; fn[a][size - 11 + b] = 1;
    }
  }

  function penaltyScore(mat) {
    const n = mat.length;
    let score = 0;
    for (let r = 0; r < n; r++) {
      let run = 1;
      for (let c = 1; c < n; c++) {
        if (mat[r][c] === mat[r][c - 1]) { run++; if (run === 5) score += 3; else if (run > 5) score += 1; }
        else run = 1;
      }
    }
    for (let c = 0; c < n; c++) {
      let run = 1;
      for (let r = 1; r < n; r++) {
        if (mat[r][c] === mat[r - 1][c]) { run++; if (run === 5) score += 3; else if (run > 5) score += 1; }
        else run = 1;
      }
    }
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const s = mat[r][c] + mat[r][c + 1] + mat[r + 1][c] + mat[r + 1][c + 1];
        if (s === 0 || s === 4) score += 3;
      }
    }
    return score;
  }

  function encodeQR(text) {
    const bytes = utf8Bytes(String(text || ''));
    let ver = 1;
    while (ver <= 10) {
      const cap = VER_L[ver][1] - (ver < 10 ? 2 : 3);
      if (bytes.length <= cap) break;
      ver++;
    }
    if (ver > 10) ver = 10;
    const size = VER_L[ver][0];
    const cw = buildCodewords(bytes.slice(0, VER_L[ver][1] - (ver < 10 ? 2 : 3)), ver);

    const base = makeMatrix(size);
    const fn = makeMatrix(size);
    placeFinder(base, fn, 0, 0);
    placeFinder(base, fn, 0, size - 7);
    placeFinder(base, fn, size - 7, 0);

    const align = ALIGN[ver];
    for (let i = 0; i < align.length; i++) {
      for (let j = 0; j < align.length; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) continue;
        placeAlignment(base, fn, align[i], align[j]);
      }
    }
    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      if (fn[6][i] === -1) { base[6][i] = i % 2 === 0 ? 1 : 0; fn[6][i] = 1; }
      if (fn[i][6] === -1) { base[i][6] = i % 2 === 0 ? 1 : 0; fn[i][6] = 1; }
    }
    // Reserve format & version areas
    placeFormat(base, fn, 0);
    placeVersion(base, fn, ver);

    // Place data bits in zig-zag
    let bitIdx = 0;
    const totalBits = cw.length * 8;
    let up = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = up ? size - 1 - step : step;
        for (let lr = 0; lr < 2; lr++) {
          const c = right - lr;
          if (fn[r][c] === 1) continue;
          const bit = bitIdx < totalBits ? ((cw[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) : 0;
          base[r][c] = bit;
          bitIdx++;
        }
      }
      up = !up;
    }

    // Choose best mask
    let bestMat = null;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      const m = base.map(row => Int8Array.from(row));
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (fn[r][c] !== 1 && maskBit(mask, r, c)) m[r][c] ^= 1;
        }
      }
      placeFormat(m, makeMatrix(size), mask);
      const sc = penaltyScore(m);
      if (sc < bestScore) { bestScore = sc; bestMat = m; }
    }
    return bestMat;
  }

  function qrSvg(text, opts = {}) {
    const mat = encodeQR(text);
    const n = mat.length;
    const quiet = opts.quiet ?? 2;
    const total = n + quiet * 2;
    const size = opts.size || 200;
    const fg = opts.fg || '#0b1c17';
    const bg = opts.bg || '#ffffff';
    let pathD = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c] === 1) {
          pathD += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="QR Code">
      <rect width="${total}" height="${total}" fill="${bg}"/>
      <path d="${pathD}" fill="${fg}"/>
    </svg>`;
  }

  // EMVCo / QRIS TLV helper + CRC16-CCITT
  function tlv(id, val) {
    const s = String(val ?? '');
    return id + String(s.length).padStart(2, '0') + s;
  }
  function crc16Ccitt(str) {
    let crc = 0xffff;
    for (let i = 0; i < str.length; i++) {
      crc ^= str.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) {
        crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
        crc &= 0xffff;
      }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }
  function buildQrisPayload({ merchantName = 'CUEZONE BILLIARD', city = 'JAKARTA', nmid = 'ID1026000889900', amount = 0, refCode = '' }) {
    const mName = String(merchantName).toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 25) || 'CUEZONE';
    const mCity = String(city).toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 15) || 'JAKARTA';
    const mai = tlv('00', 'ID.CO.QRIS.WWW') + tlv('01', String(nmid).slice(0, 25)) + tlv('03', 'UMI');
    let raw = tlv('00', '01')
      + tlv('01', amount > 0 ? '12' : '11')
      + tlv('26', mai)
      + tlv('52', '7932') // Billiard & Pool Establishments MCC
      + tlv('53', '360')  // IDR
      + (amount > 0 ? tlv('54', String(Math.round(amount))) : '')
      + tlv('58', 'ID')
      + tlv('59', mName)
      + tlv('60', mCity)
      + (refCode ? tlv('62', tlv('05', String(refCode).slice(0, 20))) : '')
      + '6304';
    return raw + crc16Ccitt(raw);
  }

  global.CZQR = { encodeQR, qrSvg, buildQrisPayload, crc16Ccitt };
})(window);
