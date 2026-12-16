/**
 * The header every packet starts with, and a small cursor that walks a packet
 * field by field. All values are little-endian and packed (no padding), so the
 * decoders read fields in the same order the game's spec lists them.
 */

/** Size of the packet header in bytes. The layout has been the same since the 2023 format. */
export const HEADER_SIZE = 29;

export interface PacketHeader {
  /** The UDP format chosen in the game's telemetry settings, e.g. 2026. */
  packetFormat: number;
  /** Last two digits of the game year. */
  gameYear: number;
  /** The game's own version, e.g. 1 and 26 for v1.26. */
  gameMajorVersion: number;
  gameMinorVersion: number;
  /** Version of this packet type. */
  packetVersion: number;
  /** Which packet this is (see `PacketId`). */
  packetId: number;
  /** The session's id: a 64-bit number, kept as a string so no precision is lost. */
  sessionUid: string;
  /** The game's session clock in seconds. Goes back after a flashback. */
  sessionTime: number;
  /** Frame counter. Goes back after a flashback. */
  frameIdentifier: number;
  /** Frame counter that never goes back. */
  overallFrameIdentifier: number;
  /** The player's car index (255 while spectating). */
  playerCarIndex: number;
  /** The second player's car index in split screen (255 when there is none). */
  secondaryPlayerCarIndex: number;
}

/** Reads a packet's header, or returns null if the data is too short to hold one. */
export function readHeader(data: Uint8Array): PacketHeader | null {
  if (data.length < HEADER_SIZE) return null;
  const r = new PacketCursor(data, 0);
  return {
    packetFormat: r.u16(),
    gameYear: r.u8(),
    gameMajorVersion: r.u8(),
    gameMinorVersion: r.u8(),
    packetVersion: r.u8(),
    packetId: r.u8(),
    sessionUid: r.u64(),
    sessionTime: r.f32(),
    frameIdentifier: r.u32(),
    overallFrameIdentifier: r.u32(),
    playerCarIndex: r.u8(),
    secondaryPlayerCarIndex: r.u8(),
  };
}

/** Reads values one after another from a packet. Every read moves the cursor past the value. */
export class PacketCursor {
  private view: DataView;

  constructor(
    private data: Uint8Array,
    private offset = HEADER_SIZE
  ) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  /** Moves to an absolute place in the packet (counted from the packet's first byte). */
  at(offset: number): this {
    this.offset = offset;
    return this;
  }

  skip(bytes: number): this {
    this.offset += bytes;
    return this;
  }

  get position(): number {
    return this.offset;
  }

  u8(): number {
    return this.view.getUint8(this.offset++);
  }

  i8(): number {
    return this.view.getInt8(this.offset++);
  }

  u16(): number {
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  i16(): number {
    const value = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return value;
  }

  u32(): number {
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  /** A 64-bit unsigned number as a decimal string. */
  u64(): string {
    const value = this.view.getBigUint64(this.offset, true);
    this.offset += 8;
    return value.toString();
  }

  f32(): number {
    const value = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return value;
  }

  f64(): number {
    const value = this.view.getFloat64(this.offset, true);
    this.offset += 8;
    return value;
  }

  bool(): boolean {
    return this.u8() === 1;
  }

  /** A fixed-size UTF-8 text field, cut at its first zero byte. */
  text(bytes: number): string {
    const field = this.data.subarray(this.offset, this.offset + bytes);
    this.offset += bytes;
    const end = field.indexOf(0);
    return new TextDecoder().decode(field.subarray(0, end === -1 ? bytes : end));
  }

  /** `count` unsigned bytes as numbers. */
  bytes(count: number): number[] {
    const values = Array.from(this.data.subarray(this.offset, this.offset + count));
    this.offset += count;
    return values;
  }

  /** Four-letter ASCII code (event packets). */
  code(): string {
    return String.fromCharCode(...this.bytes(4));
  }
}
