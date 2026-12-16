import { createSocket } from "node:dgram";
import { parsePacket } from "./parse.js";
import type { Packet, ParseResult } from "./types.js";

export interface ListenOptions {
  /** The port set in the game's telemetry settings. Default 20777. */
  port?: number;
  /** The address to listen on. Default "0.0.0.0" (any network card, needed for consoles on the LAN). */
  address?: string;
  /** Called for every packet that decodes. */
  onPacket: (packet: Packet) => void;
  /** Called for packets that don't decode (another format, a packet type this library skips...). */
  onSkip?: (result: Extract<ParseResult, { ok: false }>, data: Buffer) => void;
  /** Socket errors after the listener started. */
  onError?: (error: Error) => void;
}

export interface Listener {
  port: number;
  close(): Promise<void>;
}

/**
 * Listens for the game's UDP telemetry and decodes each packet. Resolves once
 * the port is open; rejects if it can't be opened (for example when another
 * program already uses it).
 */
export function listen(options: ListenOptions): Promise<Listener> {
  const socket = createSocket("udp4");
  socket.on("message", (data) => {
    const result = parsePacket(data);
    if (result.ok) options.onPacket(result.packet);
    else options.onSkip?.(result, data);
  });

  return new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(options.port ?? 20777, options.address ?? "0.0.0.0", () => {
      socket.off("error", reject);
      socket.on("error", (error) => options.onError?.(error));
      resolve({
        port: socket.address().port,
        close: () => new Promise((done) => socket.close(() => done())),
      });
    });
  });
}
