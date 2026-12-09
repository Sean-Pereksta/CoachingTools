const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();
const MAX_ARCHIVE_BYTES = 768 * 1024 * 1024;
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let code = index;
  for (let bit = 0; bit < 8; bit++) code = code & 1 ? 0xedb88320 ^ (code >>> 1) : code >>> 1;
  return code >>> 0;
});

export function bytesOf(input) {
  if (input instanceof Uint8Array) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (typeof input === 'string') return ENCODER.encode(input);
  throw new Error('Expected workbook bytes.');
}

function crc32(bytes) {
  let code = -1;
  for (const byte of bytes) code = (code >>> 8) ^ CRC_TABLE[(code ^ byte) & 255];
  return (code ^ -1) >>> 0;
}

export class XlsxArchive {
  constructor(data) {
    this.bytes = bytesOf(data);
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    this.entries = new Map();
    const end = this._end();
    const disks = this.view.getUint32(end + 4, true);
    const count = this.view.getUint16(end + 10, true);
    const directoryLength = this.view.getUint32(end + 12, true);
    let next = this.view.getUint32(end + 16, true);
    if (disks || count === 0xffff || next === 0xffffffff) throw new Error('Split and ZIP64 XLSX archives are unsupported.');
    if (next + directoryLength > end) throw new Error('The XLSX directory is truncated.');
    let uncompressed = 0;
    for (let index = 0; index < count; index++) {
      if (next + 46 > end || this.view.getUint32(next, true) !== 0x02014b50) throw new Error('The XLSX directory is invalid.');
      const flags = this.view.getUint16(next + 8, true);
      const method = this.view.getUint16(next + 10, true);
      const crc = this.view.getUint32(next + 16, true);
      const compressedSize = this.view.getUint32(next + 20, true);
      const size = this.view.getUint32(next + 24, true);
      const nameLength = this.view.getUint16(next + 28, true);
      const extraLength = this.view.getUint16(next + 30, true);
      const commentLength = this.view.getUint16(next + 32, true);
      const local = this.view.getUint32(next + 42, true);
      const name = DECODER.decode(this.bytes.subarray(next + 46, next + 46 + nameLength)).replace(/^\/+/, '');
      if (this.entries.has(name)) throw new Error(`Duplicate XLSX archive entry ${name}.`);
      if (flags & 1) throw new Error('Encrypted XLSX files must be unlocked before importing.');
      uncompressed += size;
      if (uncompressed > MAX_ARCHIVE_BYTES) throw new Error('The uncompressed workbook exceeds the 768 MB import limit.');
      if (local + 30 > end || this.view.getUint32(local, true) !== 0x04034b50) throw new Error(`The XLSX archive entry ${name} is invalid.`);
      const offset = local + 30 + this.view.getUint16(local + 26, true) + this.view.getUint16(local + 28, true);
      if (offset + compressedSize > end) throw new Error(`The XLSX archive entry ${name} is truncated.`);
      this.entries.set(name, { method, size, compressedSize, offset, crc });
      next += 46 + nameLength + extraLength + commentLength;
    }
  }

  _end() {
    const start = Math.max(0, this.bytes.length - 65557);
    for (let offset = this.bytes.length - 22; offset >= start; offset--) {
      if (this.view.getUint32(offset, true) === 0x06054b50 && offset + 22 + this.view.getUint16(offset + 20, true) === this.bytes.length) return offset;
    }
    throw new Error('This file is not an XLSX workbook, or its archive is damaged.');
  }

  async read(name) {
    const entry = this.entries.get(name);
    if (!entry) return undefined;
    const source = this.bytes.subarray(entry.offset, entry.offset + entry.compressedSize);
    let result;
    if (entry.method === 0) result = source;
    else if (entry.method === 8) result = await inflate(source, entry.size);
    else throw new Error(`Archive compression type ${entry.method} is unsupported.`);
    if (result.length !== entry.size || crc32(result) !== entry.crc) throw new Error(`The XLSX archive entry ${name} is damaged.`);
    return result;
  }

  async text(name) {
    const contents = await this.read(name);
    if (!contents) return '';
    if (contents[0] === 0xff && contents[1] === 0xfe) return new TextDecoder('utf-16le').decode(contents);
    if (contents[0] === 0xfe && contents[1] === 0xff) return new TextDecoder('utf-16be').decode(contents);
    return DECODER.decode(contents);
  }
}

async function inflate(source, size) {
  let decompressor;
  try { decompressor = new DecompressionStream('deflate-raw'); }
  catch { throw new Error('This browser cannot expand XLSX files. Open the application in a current version of Chrome, Edge, Firefox, or Safari.'); }
  const reader = new Blob([source]).stream().pipeThrough(decompressor).getReader();
  const output = new Uint8Array(size);
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > size) {
      await reader.cancel();
      throw new Error('The workbook expands beyond its declared archive size.');
    }
    output.set(value, offset);
    offset += value.length;
  }
  if (offset !== size) throw new Error('The workbook archive is truncated.');
  return output;
}

async function pack(source) {
  if (source.length < 120 || typeof CompressionStream !== 'function') return { bytes: source, method: 0 };
  let compressor;
  try { compressor = new CompressionStream('deflate-raw'); }
  catch { return { bytes: source, method: 0 }; }
  const compressed = new Uint8Array(await new Response(new Blob([source]).stream().pipeThrough(compressor)).arrayBuffer());
  return compressed.length < source.length ? { bytes: compressed, method: 8 } : { bytes: source, method: 0 };
}

export async function zipEntries(entries) {
  const parts = [];
  const directory = [];
  let offset = 0;
  let directoryLength = 0;
  if (entries.length >= 65535) throw new Error('There are too many files to package into one ZIP.');
  for (const [path, input] of entries) {
    const name = ENCODER.encode(path);
    const source = bytesOf(input);
    const { bytes, method } = await pack(source);
    const crc = crc32(source);
    const local = new Uint8Array(30 + name.length);
    const localHeader = new DataView(local.buffer);
    localHeader.setUint32(0, 0x04034b50, true);
    localHeader.setUint16(4, 20, true);
    localHeader.setUint16(6, 0x800, true);
    localHeader.setUint16(8, method, true);
    localHeader.setUint16(12, 0x21, true);
    localHeader.setUint32(14, crc, true);
    localHeader.setUint32(18, bytes.length, true);
    localHeader.setUint32(22, source.length, true);
    localHeader.setUint16(26, name.length, true);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.length);
    const centralHeader = new DataView(central.buffer);
    centralHeader.setUint32(0, 0x02014b50, true);
    centralHeader.setUint16(4, 20, true);
    central.set(local.subarray(4, 28), 6);
    centralHeader.setUint32(42, offset, true);
    central.set(name, 46);
    offset += local.length + bytes.length;
    directoryLength += central.length;
    if (offset + directoryLength > MAX_ARCHIVE_BYTES) throw new Error('The exported archive exceeds the 768 MB size limit.');
    parts.push(local, bytes);
    directory.push(central);
  }
  const end = new Uint8Array(22);
  const endHeader = new DataView(end.buffer);
  endHeader.setUint32(0, 0x06054b50, true);
  endHeader.setUint16(8, entries.length, true);
  endHeader.setUint16(10, entries.length, true);
  endHeader.setUint32(12, directoryLength, true);
  endHeader.setUint32(16, offset, true);
  const output = new Uint8Array(offset + directoryLength + end.length);
  let position = 0;
  for (const part of [...parts, ...directory, end]) {
    output.set(part, position);
    position += part.length;
  }
  return output;
}
