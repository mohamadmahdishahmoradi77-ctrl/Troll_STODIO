import test from 'node:test';
import assert from 'node:assert/strict';
import { createZipArchive, readZipArchive, sha256Hex, crc32 } from '../backup-archive.js';

const sampleEntries = () => [
  { name: 'database/snapshot.json', data: Buffer.from('{"version":1,"tables":{}}') },
  { name: 'uploads/game-cover.webp', data: Buffer.from([0, 1, 2, 3, 255, 10]) },
  { name: 'backup-manifest.json', data: Buffer.from('{"backup_id":"test-id"}') }
];

test('ZIP writer and reader round-trip UTF-8 paths and binary content with SHA-256 integrity', () => {
  const archive = createZipArchive(sampleEntries(), { createdAt: new Date('2026-10-31T12:00:00Z') });
  const entries = readZipArchive(archive);
  assert.equal(entries.size, 3);
  assert.equal(entries.get('database/snapshot.json').toString(), '{"version":1,"tables":{}}');
  assert.deepEqual(entries.get('uploads/game-cover.webp'), Buffer.from([0, 1, 2, 3, 255, 10]));
  assert.equal(sha256Hex(entries.get('uploads/game-cover.webp')), sha256Hex(sampleEntries()[1].data));
});

test('ZIP writer rejects traversal, absolute, duplicate and backslash paths', () => {
  for (const name of ['../escape', '/absolute', 'C:/drive', 'uploads/../secret', 'uploads\\secret']) {
    assert.throws(() => createZipArchive([{ name, data: 'x' }]), /INVALID_ARCHIVE_ENTRY_NAME/);
  }
  assert.throws(() => createZipArchive([{ name: 'same', data: 'a' }, { name: 'same', data: 'b' }]), /INVALID_ARCHIVE_ENTRY_NAME/);
});

test('ZIP writer enforces entry count and total uncompressed size limits', () => {
  assert.throws(() => createZipArchive([{ name: 'a', data: '1' }, { name: 'b', data: '2' }], { maxEntries: 1 }), /INVALID_ARCHIVE_ENTRIES/);
  assert.throws(() => createZipArchive([{ name: 'a', data: '1234' }], { maxTotalBytes: 3 }), /ARCHIVE_SIZE_LIMIT_EXCEEDED/);
});

test('ZIP reader rejects malformed, truncated and checksum-corrupted archives', () => {
  assert.throws(() => readZipArchive(Buffer.from('not a zip')), /INVALID_ARCHIVE/);
  const archive = createZipArchive(sampleEntries());
  assert.throws(() => readZipArchive(archive.subarray(0, archive.length - 8)), /INVALID_ARCHIVE_DIRECTORY/);
  const corrupted = Buffer.from(archive);
  const nameLength = corrupted.readUInt16LE(26);
  const extraLength = corrupted.readUInt16LE(28);
  const dataStart = 30 + nameLength + extraLength;
  corrupted[dataStart] ^= 0x01;
  assert.throws(() => readZipArchive(corrupted), /ARCHIVE_CHECKSUM_MISMATCH/);
});

test('ZIP reader rejects archives exceeding configured uncompressed limits', () => {
  const archive = createZipArchive([{ name: 'large.txt', data: 'a'.repeat(4096) }]);
  assert.throws(() => readZipArchive(archive, { maxEntryBytes: 100 }), /ARCHIVE_UNCOMPRESSED_SIZE_LIMIT/);
  assert.throws(() => readZipArchive(archive, { maxTotalUncompressedBytes: 100 }), /ARCHIVE_UNCOMPRESSED_SIZE_LIMIT/);
});

test('CRC32 implementation matches the standard check vector', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});
