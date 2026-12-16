import * as f2026 from "./format2026.js";
import { readHeader } from "./reader.js";
import type { Packet, PacketType, ParseResult } from "./types.js";

type Decoders = { [T in PacketType]: (data: Uint8Array) => Extract<Packet, { type: T }>["data"] };

const DECODERS: Decoders = {
  motion: f2026.decodeMotion,
  session: f2026.decodeSession,
  lapData: f2026.decodeLapData,
  event: f2026.decodeEvent,
  participants: f2026.decodeParticipants,
  carSetups: f2026.decodeCarSetups,
  carTelemetry: f2026.decodeCarTelemetry,
  finalClassification: f2026.decodeFinalClassification,
  lobbyInfo: f2026.decodeLobbyInfo,
  carDamage: f2026.decodeCarDamage,
  sessionHistory: f2026.decodeSessionHistory,
  tyreSets: f2026.decodeTyreSets,
  timeTrial: f2026.decodeTimeTrial,
  lapPositions: f2026.decodeLapPositions,
  carTelemetry2: f2026.decodeCarTelemetry2,
};

const TYPE_BY_ID = new Map<number, PacketType>(Object.entries(f2026.PacketId).map(([type, id]) => [id, type as PacketType]));

/** The UDP formats this library reads. */
export const SUPPORTED_FORMATS = [f2026.FORMAT];

/**
 * Decodes one UDP packet. Never throws for bad input: anything that can't be
 * decoded comes back with `ok: false` and the reason, plus the header when
 * there was one.
 */
export function parsePacket(data: Uint8Array): ParseResult {
  const header = readHeader(data);
  if (!header) return { ok: false, reason: "too-short", header: null };
  if (!SUPPORTED_FORMATS.includes(header.packetFormat)) return { ok: false, reason: "unsupported-format", header };
  const type = TYPE_BY_ID.get(header.packetId);
  if (!type) return { ok: false, reason: "unsupported-packet", header };
  if (data.length !== f2026.PACKET_SIZES[type]) return { ok: false, reason: "wrong-size", header };
  const decoded = DECODERS[type](data);
  return { ok: true, packet: { type, header, data: decoded } as Packet };
}
