const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  return crc;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

export function zipFiles(files) {
  if (files.length > 65535) throw new Error('The ZIP output contains too many files.');
  let dataSize = 0;
  let directorySize = 0;
  const entries = files.map(file => {
    const name = encoder.encode(file.name);
    const bytes = file.bytes;
    if (name.length > 65535) throw new Error('A ZIP filename is too long.');
    const offset = dataSize;
    dataSize += 30 + name.length + bytes.byteLength;
    directorySize += 46 + name.length;
    return { name, bytes, offset, crc: crc32(bytes) };
  });
  if (dataSize + directorySize + 22 > 0xffffffff) throw new Error('The ZIP output exceeds 4 GB.');
  const output = new Uint8Array(dataSize + directorySize + 22);
  const view = new DataView(output.buffer);
  const word = (offset, value) => view.setUint16(offset, value, true);
  const dword = (offset, value) => view.setUint32(offset, value, true);
  let central = dataSize;
  for (const { name, bytes, offset, crc } of entries) {
    dword(offset, 0x04034b50);
    word(offset + 4, 20);
    word(offset + 6, 0x0800);
    word(offset + 12, 33);
    dword(offset + 14, crc);
    dword(offset + 18, bytes.length);
    dword(offset + 22, bytes.length);
    word(offset + 26, name.length);
    output.set(name, offset + 30);
    output.set(bytes, offset + 30 + name.length);
    dword(central, 0x02014b50);
    word(central + 4, 20);
    word(central + 6, 20);
    word(central + 8, 0x0800);
    word(central + 14, 33);
    dword(central + 16, crc);
    dword(central + 20, bytes.length);
    dword(central + 24, bytes.length);
    word(central + 28, name.length);
    dword(central + 42, offset);
    output.set(name, central + 46);
    central += 46 + name.length;
  }
  dword(central, 0x06054b50);
  word(central + 8, entries.length);
  word(central + 10, entries.length);
  dword(central + 12, directorySize);
  dword(central + 16, dataSize);
  return output;
}
