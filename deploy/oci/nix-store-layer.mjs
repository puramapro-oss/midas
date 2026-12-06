function octalField(value, width) {
  if (!Number.isInteger(value) || value < 0) throw new Error('USTAR_INTEGER');
  const digits = value.toString(8);
  if (digits.length >= width) throw new Error('USTAR_NUMERIC_RANGE');
  return `${'0'.repeat(width - 1 - digits.length)}${digits}\0`;
}

export function nixStoreModeLayer(metadata, mode = 0o1755) {
  const header = Buffer.alloc(512);
  header.write('nix/store/', 0, 'ascii');
  header.write(octalField(mode, 8), 100, 'ascii');
  header.write(octalField(metadata.uid, 8), 108, 'ascii');
  header.write(octalField(metadata.gid, 8), 116, 'ascii');
  header.write(octalField(0, 12), 124, 'ascii');
  header.write(octalField(metadata.mtime, 12), 136, 'ascii');
  header.write('        ', 148, 'ascii');
  header[156] = 0x35;
  header.write('ustar\0', 257, 'ascii');
  header[263] = 0x30;
  header[264] = 0x30;
  header.write(octalField(0, 8), 329, 'ascii');
  header.write(octalField(0, 8), 337, 'ascii');
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  const digits = checksum.toString(8).padStart(6, '0');
  if (digits.length !== 6) throw new Error('USTAR_CHECKSUM_RANGE');
  header.write(`${digits}\0 `, 148, 'ascii');
  return Buffer.concat([header, Buffer.alloc(1024)]);
}
