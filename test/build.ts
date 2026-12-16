/**
 * Builds synthetic packets for the tests. Each packet is written byte by byte
 * at the places the 2026 spec gives, without the library's own reader, so a
 * decoder reading a field from the wrong place shows up as a failing test.
 * All names and values are made up.
 */

export const HEADER = 29;

/** Writes values one after another from a starting place. */
export class Writer {
  constructor(
    public buf: Buffer,
    public at = HEADER
  ) {}
  u8(v: number) { this.at = this.buf.writeUInt8(v, this.at); return this; }
  i8(v: number) { this.at = this.buf.writeInt8(v, this.at); return this; }
  u16(v: number) { this.at = this.buf.writeUInt16LE(v, this.at); return this; }
  i16(v: number) { this.at = this.buf.writeInt16LE(v, this.at); return this; }
  u32(v: number) { this.at = this.buf.writeUInt32LE(v, this.at); return this; }
  f32(v: number) { this.at = this.buf.writeFloatLE(v, this.at); return this; }
  f64(v: number) { this.at = this.buf.writeDoubleLE(v, this.at); return this; }
  text(v: string, size: number) { Buffer.from(v, "utf8").copy(this.buf, this.at, 0, size); this.at += size; return this; }
  ascii(v: string) { this.at += this.buf.write(v, this.at, "latin1"); return this; }
  skip(n: number) { this.at += n; return this; }
  goto(offset: number) { this.at = offset; return this; }
}

export interface HeaderOptions {
  format?: number;
  sessionUid?: bigint;
  sessionTime?: number;
  frame?: number;
  playerCarIndex?: number;
}

/** A blank packet of `size` bytes with a header filled in. */
export function packet(size: number, packetId: number, opts: HeaderOptions = {}): Buffer {
  const b = Buffer.alloc(size);
  b.writeUInt16LE(opts.format ?? 2026, 0);
  b.writeUInt8(26, 2); // game year
  b.writeUInt8(1, 3); // version 1.04
  b.writeUInt8(4, 4);
  b.writeUInt8(1, 5); // packet version
  b.writeUInt8(packetId, 6);
  b.writeBigUInt64LE(opts.sessionUid ?? 1234567890123456789n, 7);
  b.writeFloatLE(opts.sessionTime ?? 12.5, 15);
  b.writeUInt32LE(opts.frame ?? 600, 19);
  b.writeUInt32LE(opts.frame ?? 600, 23);
  b.writeUInt8(opts.playerCarIndex ?? 0, 27);
  b.writeUInt8(255, 28);
  return b;
}

/** A writer placed at car slot `carIndex` of a per-car packet whose cars are `size` bytes each. */
export const car = (b: Buffer, carIndex: number, size: number) => new Writer(b, HEADER + carIndex * size);
