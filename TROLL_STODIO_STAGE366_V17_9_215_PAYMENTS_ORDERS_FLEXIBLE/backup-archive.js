import crypto from 'node:crypto';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function safeArchiveName(name) {
  if (typeof name !== 'string' || !name || name.length > 1024 || name.includes('\\') || /[\u0000-\u001f\u007f]/.test(name)) return false;
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return false;
  const parts = name.split('/');
  return parts.every(part => part && part !== '.' && part !== '..');
}

function dosDateTime(date) {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  return {
    time: ((date.getHours() & 31) << 11) | ((date.getMinutes() & 63) << 5) | (Math.floor(date.getSeconds() / 2) & 31),
    date: (((year - 1980) & 127) << 9) | (((date.getMonth() + 1) & 15) << 5) | (date.getDate() & 31)
  };
}

/** Build a deterministic, UTF-8 ZIP archive in memory. Entries are regular files only. */
export function createZipArchive(entries, { createdAt = new Date(), maxEntries = 20000, maxTotalBytes = 1024 * 1024 * 1024 } = {}) {
  if (!Array.isArray(entries) || entries.length > maxEntries) throw new TypeError('INVALID_ARCHIVE_ENTRIES');
  const names = new Set();
  let totalBytes = 0;
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const stamp = dosDateTime(createdAt instanceof Date ? createdAt : new Date(createdAt));

  for (const entry of entries) {
    if (!entry || !safeArchiveName(entry.name) || names.has(entry.name)) throw new TypeError('INVALID_ARCHIVE_ENTRY_NAME');
    names.add(entry.name);
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? '');
    totalBytes += data.length;
    if (totalBytes > maxTotalBytes) throw new RangeError('ARCHIVE_SIZE_LIMIT_EXCEEDED');
    const name = Buffer.from(entry.name, 'utf8');
    const compressed = zlib.deflateRawSync(data, { level: 6 });
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4); // Unix host, ZIP 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(stamp.time, 12);
    central.writeUInt16LE(stamp.date, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0x81a40000, 38); // regular file, 0644
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

/** Parse only safe regular-file ZIP entries; enforce size, count, method and CRC limits. */
export function readZipArchive(buffer, { maxEntries = 20000, maxTotalUncompressedBytes = 1024 * 1024 * 1024, maxEntryBytes = 256 * 1024 * 1024 } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw new TypeError('INVALID_ARCHIVE');
  const minEocd = Math.max(0, buffer.length - 22 - 65535);
  let eocd = -1;
  for (let i = buffer.length - 22; i >= minEocd; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0 || eocd + 22 > buffer.length) throw new Error('INVALID_ARCHIVE_DIRECTORY');
  if (buffer.readUInt16LE(eocd + 4) !== 0 || buffer.readUInt16LE(eocd + 6) !== 0) throw new Error('MULTI_DISK_ARCHIVE_UNSUPPORTED');
  const count = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (count > maxEntries || centralOffset + centralSize > eocd) throw new Error('ARCHIVE_LIMIT_OR_DIRECTORY_ERROR');
  const entries = new Map();
  let cursor = centralOffset;
  let total = 0;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('INVALID_ARCHIVE_ENTRY');
    const madeBy = buffer.readUInt16LE(cursor + 4);
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const externalAttributes = buffer.readUInt32LE(cursor + 38);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > buffer.length || flags & 1 || (method !== 0 && method !== 8)) throw new Error('UNSUPPORTED_ARCHIVE_ENTRY');
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
    if (!safeArchiveName(name) || entries.has(name)) throw new Error('UNSAFE_ARCHIVE_ENTRY_NAME');
    const unixMode = madeBy >>> 8 === 3 ? (externalAttributes >>> 16) & 0xffff : 0;
    if (unixMode && ((unixMode & 0xf000) !== 0x8000 || (unixMode & 0o170000) === 0o120000)) throw new Error('NON_REGULAR_ARCHIVE_ENTRY');
    if (uncompressedSize > maxEntryBytes || total + uncompressedSize > maxTotalUncompressedBytes) throw new Error('ARCHIVE_UNCOMPRESSED_SIZE_LIMIT');
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('INVALID_ARCHIVE_LOCAL_HEADER');
    const localFlags = buffer.readUInt16LE(localOffset + 6);
    const localMethod = buffer.readUInt16LE(localOffset + 8);
    if (localFlags !== flags || localMethod !== method || (localFlags & 9)) throw new Error('ARCHIVE_HEADER_MISMATCH');
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const localName = buffer.subarray(localOffset + 30, localOffset + 30 + localNameLength).toString('utf8');
    if (localName !== name) throw new Error('ARCHIVE_NAME_MISMATCH');
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) throw new Error('TRUNCATED_ARCHIVE_ENTRY');
    const compressed = buffer.subarray(dataStart, dataEnd);
    let data;
    try { data = method === 0 ? Buffer.from(compressed) : zlib.inflateRawSync(compressed, { maxOutputLength: maxEntryBytes }); }
    catch { throw new Error('ARCHIVE_CHECKSUM_MISMATCH'); }
    if (data.length !== uncompressedSize || crc32(data) !== expectedCrc) throw new Error('ARCHIVE_CHECKSUM_MISMATCH');
    entries.set(name, data);
    total += data.length;
    cursor = end;
  }
  if (cursor !== centralOffset + centralSize) throw new Error('INVALID_ARCHIVE_DIRECTORY_SIZE');
  return entries;
}

export function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}
