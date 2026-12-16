# f1-udp-reader

A small, typed TypeScript library that reads the UDP telemetry the F1 racing
game sends while you drive: car positions, lap times, inputs, tyres, damage,
session info and race events. No dependencies.

It reads the **2026 packet format** (F1 25 with the 2026 Season Pack, up to 24
cars, active aero and overtake mode). Set the game's UDP format to 2026.

Not on npm yet. To try it, clone the repo and run `npm install && npm run build`.

> Not affiliated with or endorsed by EA, Codemasters or Formula 1. "F1" is
> used only to describe which game's data format this reads.

## Quick start

In the game's telemetry settings, turn UDP on, set the format to 2026, the
port to 20777 and the IP to the computer running this. Then:

```ts
import { listen } from "f1-udp-reader";

const listener = await listen({
  port: 20777,
  onPacket: (packet) => {
    const me = packet.header.playerCarIndex;

    switch (packet.type) {
      case "session":
        console.log(`${packet.data.trackName}, ${packet.data.kind}, ${packet.data.totalLaps} laps`);
        break;
      case "lapData":
        console.log(`P${packet.data.cars[me].position}, lap ${packet.data.cars[me].lap}`);
        break;
      case "carTelemetry":
        console.log(`${packet.data.cars[me].speedKmh} km/h in gear ${packet.data.cars[me].gear}`);
        break;
      case "event":
        if (packet.data.code === "FTLP") console.log("Fastest lap!", packet.data);
        break;
    }
  },
});

// later
await listener.close();
```

`packet` is a discriminated union, so after `switch (packet.type)` TypeScript
knows the exact shape of `packet.data`.

There is a runnable version in [`examples/live.ts`](examples/live.ts)
(`npm run example`).

## Decoding packets yourself

If you already have the bytes (from your own socket, or a file of recorded
packets), use `parsePacket`. It never throws on bad input; it tells you why a
packet was skipped:

```ts
import { parsePacket } from "f1-udp-reader";

const result = parsePacket(bytes);
if (result.ok) {
  handle(result.packet);
} else {
  // "too-short" | "unsupported-format" | "unsupported-packet" | "wrong-size"
  console.warn("skipped:", result.reason, result.header?.packetId);
}
```

Each decoder is exported too (`decodeSession`, `decodeLapData`, ...), along
with `readHeader`, `PacketId`, `PACKET_SIZES`, the `TRACKS` and `TYRES`
tables, and `PacketCursor`, the little-endian reader they are built on.

## What it reads

| Id | `type`                | What's in it |
|----|-----------------------|--------------|
| 0  | `motion`              | World position, velocity, direction, g-forces, yaw/pitch/roll per car |
| 1  | `session`             | Track, weather and forecast, session type and time, marshal flags, safety car, assists, sector starts, aero and DRS zones |
| 2  | `lapData`             | Lap and sector times, gaps, position, pit state, penalties, warnings, speed trap per car |
| 3  | `event`               | Penalties, retirements, collisions, fastest laps, safety car, served penalties (other events keep their four-letter code) |
| 4  | `participants`        | Driver names, teams, race numbers, AI or human, platform, livery colours |
| 5  | `carSetups`           | Wings, differential, camber/toe, suspension, ride height, brakes, tyre pressures, fuel |
| 6  | `carTelemetry`        | Speed, throttle, brake, steering, gear, rpm, brake/tyre/engine temperatures, tyre pressures, surface under each wheel |
| 8  | `finalClassification` | Final order, points, best lap, race time, penalties, tyre stints |
| 9  | `lobbyInfo`           | Players in an online lobby and their ready state |
| 10 | `carDamage`           | Tyre wear and damage, wing, floor, sidepod and power unit wear |
| 11 | `sessionHistory`      | Every finished lap with sector times and validity, tyre stints |
| 12 | `tyreSets`            | All 20 tyre sets of a car: wear, life, lap delta, which is fitted |
| 14 | `timeTrial`           | Session best, personal best and rival lap in time trial |
| 15 | `lapPositions`        | Each car's position at the start of every lap |
| 16 | `carTelemetry2`       | 2026 active aero (corner/straight mode) and overtake mode |

Packets 7 (car status) and 13 (extra motion data for the player's car) aren't
decoded yet; they come back as `unsupported-packet`.

## Conventions

- **Car index:** per-car packets hold 24 slots. A car keeps its index for the
  whole session, and `header.playerCarIndex` is yours (255 while spectating).
- **Units:** times in milliseconds (`...Ms`), distances in metres (`...M`),
  speeds in km/h, temperatures in °C, angles in radians. The game's
  "minutes + milliseconds" pairs are combined into one millisecond value.
- **Four-wheel arrays** are in the game's order: rear left, rear right,
  front left, front right.
- **Codes** the game uses (team ids, nationality, penalty types...) are kept as
  numbers. Where the meaning is stable a word is added next to them
  (`weather: "light-rain"`, `kind: "race"`, `tyre: "soft"`, `resultStatus: "finished"`).
- **Laps** count from 1. Tyre stint end laps count from 1 too (the game sends
  them from 0); the set still on the car has `endLap: null`.
- `sessionUid` is a 64-bit number, so it is a string.

## Things worth knowing about the data

- The participants packet's car count is the number of cars *still running*,
  not the number of slots in use, and drivers aren't always in the first
  slots. This library reads every slot and drops empty ones.
- `sessionTime` and `frameIdentifier` go back after a flashback;
  `overallFrameIdentifier` never does.
- UDP can drop or reorder packets. The game repeats most packets many times a
  second, so keep the latest of each rather than relying on every one arriving.
- Players with "show online names" off are sent with a generic name.

## Develop

```
npm install
npm test          # Vitest
npm run typecheck
npm run build     # to dist/
```

The tests build packets byte by byte at the offsets from the spec, without
using the library's own reader, so a field read from the wrong place fails a
test. All test data is synthetic.

## Licence

MIT
