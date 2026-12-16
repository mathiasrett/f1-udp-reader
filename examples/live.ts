/**
 * Prints a live timing line for the player's car once a second.
 * Run: npm run example, then start a session with UDP telemetry on (format 2026, port 20777).
 */
import { listen, type CarLapData, type Session } from "../src/index.js";

let session: Session | null = null;
let lap: CarLapData | null = null;
let speedKmh = 0;
let gear = 0;

const formatMs = (ms: number) => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, "0")}`;

const listener = await listen({
  onPacket: (packet) => {
    const me = packet.header.playerCarIndex;
    if (packet.type === "session") session = packet.data;
    if (packet.type === "lapData") lap = packet.data.cars[me] ?? null;
    if (packet.type === "carTelemetry" && packet.data.cars[me]) ({ speedKmh, gear } = packet.data.cars[me]);
    if (packet.type === "event" && packet.data.code === "FTLP" && "lapMs" in packet.data) {
      console.log(`Fastest lap: car ${packet.data.carIndex}, ${formatMs(packet.data.lapMs)}`);
    }
  },
});

console.log(`Listening on UDP port ${listener.port}. Ctrl+C to stop.`);
setInterval(() => {
  if (!lap) return;
  const track = session?.trackName ?? "unknown track";
  console.log(`${track}  P${lap.position}  lap ${lap.lap}  ${formatMs(lap.currentLapMs)}  last ${formatMs(lap.lastLapMs)}  ${speedKmh} km/h  gear ${gear}`);
}, 1000);
