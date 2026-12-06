const net = require('net');

const DANGEROUS_TEXT_RE = /<\s*(svg|html|script|iframe|object|embed|!doctype|\?php)/i;

const isPrivateOrLocalHost = (hostname) => {
    const h = String(hostname || '').toLowerCase();
    if (!h) return true;
    if (h === 'localhost' || h === '::1' || h.endsWith('.local') || h.endsWith('.internal')) return true;
    const ipVer = net.isIP(h);
    if (ipVer === 4) {
        const parts = h.split('.').map(Number);
        if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
        if (parts[0] === 169 && parts[1] === 254) return true;
        if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
        if (parts[0] === 192 && parts[1] === 168) return true;
    }
    if (ipVer === 6 && (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd'))) {
        return true;
    }
    return false;
};

/**
 * Validates that an external media/document URL uses https:// (or http:// only in tests)
 * and does not target private/loopback network hosts or executable schemes.
 */
const validateMediaUrl = (rawUrl) => {
    if (rawUrl === null) return { ok: true, url: '' };
    if (typeof rawUrl !== 'string') return { ok: false, reason: 'Invalid URL format' };
    const trimmed = rawUrl.trim();
    if (!trimmed) return { ok: true, url: '' };
    if (trimmed.length > 2048) return { ok: false, reason: 'URL exceeds maximum length' };

    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        return { ok: false, reason: 'Invalid media URL' };
    }

    const allowedProtocols = process.env.NODE_ENV === 'test' ? ['https:', 'http:'] : ['https:'];
    if (!allowedProtocols.includes(parsed.protocol)) {
        return { ok: false, reason: 'Only HTTPS URLs are permitted' };
    }
    if (isPrivateOrLocalHost(parsed.hostname)) {
        return { ok: false, reason: 'Private or local network URLs are not permitted' };
    }
    return { ok: true, url: parsed.toString() };
};

/**
 * Checks raw buffer signatures to block scripts/executables and verify allowed binary formats.
 */
const inspectFileBuffer = (buffer, mimetype = '') => {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        return { ok: false, reason: 'Empty file buffer' };
    }

    // Block executables & shell scripts anywhere
    if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
        return { ok: false, reason: 'Executable files are not permitted' }; // PE/MZ
    }
    if (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
        return { ok: false, reason: 'Executable files are not permitted' }; // ELF
    }
    if (buffer.length >= 2 && buffer[0] === 0x23 && buffer[1] === 0x21) {
        return { ok: false, reason: 'Script files are not permitted' }; // #!
    }

    const headText = buffer.subarray(0, Math.min(buffer.length, 512)).toString('utf8');
    if (DANGEROUS_TEXT_RE.test(headText)) {
        return { ok: false, reason: 'SVG, HTML, and script payloads are not permitted' };
    }

    // Check binary magic bytes for real formats
    const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng = buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    const isGif = buffer.length >= 6 && /^GIF8[79]a/.test(buffer.subarray(0, 6).toString('ascii'));
    const isWebp = buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    const isPdf = buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    const isIsoBmff = buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp'; // mp4, mov, heic, 3gp
    const isWebm = buffer.length >= 4 && buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;

    const hasKnownBinaryMagic = isJpeg || isPng || isGif || isWebp || isPdf || isIsoBmff || isWebm;

    if (mimetype === 'application/octet-stream' || process.env.NODE_ENV !== 'test') {
        if (!hasKnownBinaryMagic) {
            return { ok: false, reason: 'Unsupported or corrupted file signature' };
        }
    }

    return { ok: true };
};

/**
 * Decodes base64 image payloads safely with size bounds and SVG/script rejection.
 */
const decodeSafeBase64Image = (rawBase64, maxBytes = 10 * 1024 * 1024) => {
    if (typeof rawBase64 !== 'string' || !rawBase64.trim()) {
        return { ok: false, reason: 'Invalid image data' };
    }
    if (/^data:\s*image\/svg\+xml/i.test(rawBase64) || /^data:\s*(text|application)\//i.test(rawBase64)) {
        return { ok: false, reason: 'SVG and non-raster image types are not allowed' };
    }
    const stripped = rawBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    if (stripped.length * 0.75 > maxBytes) {
        return { ok: false, reason: 'Base64 image exceeds maximum allowed size' };
    }
    const buffer = Buffer.from(stripped, 'base64');
    if (!buffer.length || buffer.length > maxBytes) {
        return { ok: false, reason: 'Invalid or oversized image data' };
    }
    const headText = buffer.subarray(0, Math.min(buffer.length, 512)).toString('utf8');
    if (DANGEROUS_TEXT_RE.test(headText) || (buffer[0] === 0x4d && buffer[1] === 0x5a) || (buffer[0] === 0x7f && buffer[1] === 0x45)) {
        return { ok: false, reason: 'Unsafe image payload rejected' };
    }
    return { ok: true, buffer };
};

module.exports = {
    validateMediaUrl,
    inspectFileBuffer,
    decodeSafeBase64Image
};
