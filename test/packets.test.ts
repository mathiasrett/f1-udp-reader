import { describe, expect, it } from "vitest";
import { parsePacket, type PacketData, type PacketType } from "../src/index.js";
import { car, packet, Writer } from "./build.js";

/** Parses a packet the test expects to decode, and returns its data. */
function decode<T extends PacketType>(data: Buffer, type: T): PacketData<T> {
  const result = parsePacket(data);
  if (!result.ok) throw new Error(`expected a ${type} packet, got ${result.reason}`);
  expect(result.packet.type).toBe(type);
  return result.packet.data as PacketData<T>;
}

describe("header", () => {
  it("reads every header field", () => {
    const result = parsePacket(packet(45, 3, { sessionUid: 18446744073709551615n, sessionTime: 61.25, frame: 3000, playerCarIndex: 7 }));
    expect(result.ok && result.packet.header).toEqual({
      packetFormat: 2026,
      gameYear: 26,
      gameMajorVersion: 1,
      gameMinorVersion: 4,
      packetVersion: 1,
      packetId: 3,
      sessionUid: "18446744073709551615",
      sessionTime: 61.25,
      frameIdentifier: 3000,
      overallFrameIdentifier: 3000,
      playerCarIndex: 7,
      secondaryPlayerCarIndex: 255,
    });
  });
});

describe("parsePacket", () => {
  it("says why a packet is skipped", () => {
    expect(parsePacket(Buffer.alloc(10))).toEqual({ ok: false, reason: "too-short", header: null });
    expect(parsePacket(packet(1325, 0, { format: 2025 }))).toMatchObject({ ok: false, reason: "unsupported-format" });
    expect(parsePacket(packet(1239, 7))).toMatchObject({ ok: false, reason: "unsupported-packet", header: { packetId: 7 } });
    expect(parsePacket(packet(1324, 0))).toMatchObject({ ok: false, reason: "wrong-size" });
  });

  it("reads a packet that sits inside a larger buffer", () => {
    const outer = Buffer.alloc(45 + 16);
    const inner = packet(45, 3);
    new Writer(inner).ascii("SSTA");
    inner.copy(outer, 16);
    expect(decode(outer.subarray(16), "event")).toEqual({ code: "SSTA" });
  });
});

describe("motion", () => {
  it("reads position, direction, g-forces and angles per car", () => {
    const b = packet(1325, 0);
    car(b, 3, 54).f32(100.5).f32(-2).f32(300.25).f32(50).f32(0).f32(-10).i16(32767).i16(0).i16(0).i16(0).i16(0).i16(-32767).i16(2500).i16(-1200).i16(1000).f32(1.5).f32(-0.05).f32(0.02);
    const cars = decode(b, "motion");
    expect(cars).toHaveLength(24);
    expect(cars[3].position).toEqual({ x: 100.5, y: -2, z: 300.25 });
    expect(cars[3].velocity).toEqual({ x: 50, y: 0, z: -10 });
    expect(cars[3].forward).toEqual({ x: 1, y: 0, z: 0 });
    expect(cars[3].right).toEqual({ x: 0, y: 0, z: -1 });
    expect([cars[3].gForceLateral, cars[3].gForceLongitudinal, cars[3].gForceVertical]).toEqual([2.5, -1.2, 1]);
    expect(cars[3].yaw).toBe(1.5);
    expect(cars[3].pitch).toBeCloseTo(-0.05);
    expect(cars[3].roll).toBeCloseTo(0.02);
    expect(cars[0].position).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe("session", () => {
  function sessionPacket() {
    const b = packet(926, 1);
    const w = new Writer(b);
    w.u8(3).i8(28).i8(19).u8(57).u16(5891).u8(15).i8(7).u8(13).u16(3600).u16(7200).u8(80).u8(0).u8(1).u8(4).u8(0);
    // Two marshal zones, the second one yellow.
    w.u8(2).f32(0.1).i8(1).f32(0.5).i8(3).goto(153);
    w.u8(2).u8(1);
    // Forecast: one sample.
    w.u8(1).u8(15).u8(30).u8(4).i8(25).i8(-1).i8(18).i8(0).u8(80).goto(668);
    w.u8(1).u8(95);
    w.goto(682).u8(20).u8(30).u8(12);
    w.u8(0).u8(2).u8(3).u8(1).u8(0).u8(1).u8(0).u8(2).u8(1).u8(5).u8(0).u32(14 * 60).u8(6).skip(4).u8(1).u8(2).u8(0).u8(1).u8(1);
    w.goto(732).u8(3).u8(1).u8(5).u8(15);
    w.goto(745).f32(1900).f32(3900).u8(0).u8(2).f32(0.05).f32(0.2).f32(0.95).f32(0.02);
    w.goto(819).u8(1).f32(0.6).f32(0.7);
    w.goto(884).u8(1).f32(0.3).f32(0.4);
    w.goto(921).u8(1).u8(2);
    return b;
  }

  it("reads the track, weather and session settings", () => {
    const s = decode(sessionPacket(), "session");
    expect(s).toMatchObject({
      weather: "light-rain",
      trackTempC: 28,
      airTempC: 19,
      totalLaps: 57,
      trackLengthM: 5891,
      sessionType: 15,
      kind: "race",
      trackId: 7,
      trackName: "Silverstone",
      formula: 13,
      sessionTimeLeftS: 3600,
      sessionDurationS: 7200,
      pitSpeedLimitKmh: 80,
      paused: false,
      spectatorCarIndex: 4,
      safetyCarStatus: 2,
      online: true,
      forecastAccuracy: 1,
      aiDifficulty: 95,
      pitStopWindowIdealLap: 20,
      pitStopWindowLatestLap: 30,
      pitStopRejoinPosition: 12,
      gameMode: 5,
      timeOfDayMinutes: 840,
      sessionLength: 6,
      safetyCarsSoFar: 1,
      virtualSafetyCarsSoFar: 2,
      redFlagsSoFar: 0,
      equalCarPerformance: true,
      recoveryMode: 1,
      weekendStructure: [1, 5, 15],
      sector2StartM: 1900,
      sector3StartM: 3900,
    });
    expect(s.marshalZones).toEqual([
      { start: expect.closeTo(0.1), flag: 1 },
      { start: 0.5, flag: 3 },
    ]);
    expect(s.forecast).toEqual([{ sessionType: 15, minutesAhead: 30, weather: "heavy-rain", trackTempC: 25, trackTempChange: -1, airTempC: 18, airTempChange: 0, rainPercent: 80 }]);
    expect(s.assists).toEqual({ steering: false, braking: 2, gearbox: 3, pit: true, pitRelease: false, ers: true, drs: false, racingLine: 2, racingLineType: 1, abs: true, tractionControl: 2 });
    expect(s.aeroZonesFull.map((z) => z.map((v) => +v.toFixed(2)))).toEqual([[0.05, 0.2], [0.95, 0.02]]);
    expect(s.aeroZonesPartial.map((z) => z.map((v) => +v.toFixed(2)))).toEqual([[0.6, 0.7]]);
    expect(s.drsZones.map((z) => z.map((v) => +v.toFixed(2)))).toEqual([[0.3, 0.4]]);
  });

  it("knows unknown tracks and session types", () => {
    const b = sessionPacket();
    b.writeInt8(-1, 36);
    b.writeUInt8(99, 35);
    b.writeUInt8(0, 44); // not spectating
    const s = decode(b, "session");
    expect([s.trackName, s.kind, s.spectatorCarIndex]).toEqual([null, "unknown", null]);
  });
});

describe("lap data", () => {
  it("reads times, gaps and race state per car", () => {
    const b = packet(1399, 2);
    car(b, 1, 57)
      .u32(91_234).u32(45_000).u16(30_100).u8(0).u16(5_500).u8(1).u16(1_200).u8(0).u16(15_000).u8(0)
      .f32(2500.5).f32(18000).f32(0)
      .u8(2).u8(4).u8(0).u8(1).u8(1).u8(1).u8(5).u8(2).u8(1).u8(0).u8(0).u8(6).u8(4).u8(2)
      .u8(0).u16(0).u16(0).u8(0).f32(321.5).u8(3);
    new Writer(b, 29 + 24 * 57).u8(255).u8(9);
    const lap = decode(b, "lapData");
    expect(lap.cars[1]).toEqual({
      lastLapMs: 91_234, currentLapMs: 45_000, sector1Ms: 30_100, sector2Ms: 65_500, gapToCarAheadMs: 1_200, gapToLeaderMs: 15_000,
      lapDistanceM: 2500.5, totalDistanceM: 18000, safetyCarDeltaS: 0, position: 2, lap: 4, pitStatus: 0, pitStops: 1, sector: 1,
      lapInvalid: true, penaltiesS: 5, warnings: 2, cornerCuttingWarnings: 1, unservedDriveThroughs: 0, unservedStopGos: 0, gridPosition: 6,
      driverStatus: 4, resultStatus: "active", pitLaneTimerActive: false, pitLaneTimeMs: 0, pitStopTimeMs: 0, servesPenaltyAtStop: false,
      speedTrapKmh: 321.5, speedTrapLap: 3,
    });
    expect(lap.timeTrialPersonalBestCarIndex).toBeNull();
    expect(lap.timeTrialRivalCarIndex).toBe(9);
  });
});

describe("events", () => {
  const event = (code: string, write: (w: Writer) => void = () => {}) => {
    const b = packet(45, 3);
    write(new Writer(b).ascii(code));
    return decode(b, "event");
  };

  it("reads penalties, fastest laps, collisions and safety cars", () => {
    expect(event("PENA", (w) => w.u8(2).u8(7).u8(5).u8(255).u8(5).u8(12))).toEqual({ code: "PENA", penaltyType: 2, infringement: 7, carIndex: 5, otherCarIndex: null, timeS: 5, lap: 12 });
    expect(event("FTLP", (w) => w.u8(3).f32(88.123))).toEqual({ code: "FTLP", carIndex: 3, lapMs: 88_123 });
    expect(event("COLL", (w) => w.u8(1).u8(2))).toEqual({ code: "COLL", carIndex: 1, otherCarIndex: 2 });
    expect(event("SCAR", (w) => w.u8(1).u8(0))).toEqual({ code: "SCAR", safetyCarType: 1, eventType: 0 });
    expect(event("RTMT", (w) => w.u8(11))).toEqual({ code: "RTMT", carIndex: 11 });
  });

  it("keeps the code of events it doesn't decode", () => {
    expect(event("SEND")).toEqual({ code: "SEND" });
  });
});

describe("participants", () => {
  it("reads every used slot and leaves empty ones out", () => {
    const b = packet(1470, 4);
    new Writer(b).u8(2);
    const driver = (slot: number, name: string, ai: boolean) =>
      new Writer(b, 30 + slot * 60).u8(ai ? 1 : 0).u16(100 + slot).u16(slot).u16(3).u8(0).u8(44).u8(55).text(name, 32).u8(1).u8(1).u16(0).u8(1).u8(2).u8(255).u8(0).u8(0).u8(10).u8(20).u8(30);
    driver(0, "Driver One", false);
    driver(18, "Åsmund Ølberg", true);
    const { activeCars, participants } = decode(b, "participants");
    expect(activeCars).toBe(2);
    expect(participants.map((p) => [p.carIndex, p.name, p.aiControlled])).toEqual([
      [0, "Driver One", false],
      [18, "Åsmund Ølberg", true],
    ]);
    expect(participants[1]).toMatchObject({ driverId: 118, networkId: 18, teamId: 3, raceNumber: 44, nationality: 55, platform: 1, liveryColours: [{ r: 255, g: 0, b: 0 }, { r: 10, g: 20, b: 30 }] });
  });
});

describe("car setups", () => {
  it("reads each car's setup, rounding the game's floats", () => {
    const b = packet(1233, 5);
    car(b, 2, 50).u8(30).u8(25).u8(60).u8(55).f32(-3.0999999).f32(-1.5).f32(0.05).f32(0.2).u8(20).u8(5).u8(10).u8(4).u8(25).u8(55).u8(100).u8(56).u8(0).f32(22.5).f32(22.5).f32(25.1).f32(25.1).u8(6).f32(12.34);
    new Writer(b, 29 + 24 * 50).f32(31);
    const setups = decode(b, "carSetups");
    expect(setups.cars[2]).toEqual({
      frontWing: 30, rearWing: 25, onThrottle: 60, offThrottle: 55, frontCamber: -3.1, rearCamber: -1.5, frontToe: 0.05, rearToe: 0.2,
      frontSuspension: 20, rearSuspension: 5, frontAntiRollBar: 10, rearAntiRollBar: 4, frontRideHeight: 25, rearRideHeight: 55,
      brakePressure: 100, brakeBias: 56, engineBraking: 0, rearLeftPsi: 22.5, rearRightPsi: 22.5, frontLeftPsi: 25.1, frontRightPsi: 25.1,
      ballast: 6, fuelKg: 12.3,
    });
    expect(setups.nextFrontWingValue).toBe(31);
  });
});

describe("car telemetry", () => {
  it("reads inputs, temperatures and surfaces per car", () => {
    const b = packet(1448, 6);
    car(b, 0, 59).u16(312).f32(1).f32(-0.25).f32(0).u8(0).i8(7).u16(11500).u8(90).u16(0x3fff)
      .u16(500).u16(510).u16(600).u16(610).u8(95).u8(96).u8(97).u8(98).u8(100).u8(101).u8(102).u8(103).u16(110)
      .f32(22.5).f32(22.5).f32(24).f32(24).u8(0).u8(1).u8(7).u8(4);
    new Writer(b, 29 + 24 * 59).u8(255).u8(255).i8(8);
    const t = decode(b, "carTelemetry");
    expect(t.cars[0]).toEqual({
      speedKmh: 312, throttle: 1, steer: -0.25, brake: 0, clutch: 0, gear: 7, engineRpm: 11500, revLightsPercent: 90, revLightsBits: 0x3fff,
      brakesTempC: [500, 510, 600, 610], tyresSurfaceTempC: [95, 96, 97, 98], tyresInnerTempC: [100, 101, 102, 103], engineTempC: 110,
      tyresPressurePsi: [22.5, 22.5, 24, 24], surface: [0, 1, 7, 4],
    });
    expect([t.mfdPanelIndex, t.suggestedGear]).toEqual([255, 8]);
  });
});

describe("final classification", () => {
  it("orders cars by position, converts stints and leaves empty slots out", () => {
    const b = packet(1134, 8);
    new Writer(b).u8(3);
    const row = (slot: number, position: number, bestLapMs: number, stints: [number, number][]) => {
      const w = new Writer(b, 30 + slot * 46).u8(position).u8(10).u8(slot + 1).u8(position === 1 ? 25 : 18).u8(stints.length - 1).u8(3).u8(0)
        .u32(bestLapMs).f64(912.3456).u8(5).u8(1).u8(stints.length);
      const actual = [...stints.map(([c]) => c), ...Array(8 - stints.length).fill(0)];
      const visual = [...stints.map(([c]) => c - 2), ...Array(8 - stints.length).fill(0)];
      const ends = [...stints.map(([, end]) => end), ...Array(8 - stints.length).fill(0)];
      [...actual, ...visual, ...ends].forEach((v) => w.u8(v));
    };
    row(0, 2, 90_100, [[19, 4], [20, 255]]);
    row(1, 1, 89_900, [[18, 255]]);
    // Slot 2 is left blank (position 0).
    const cars = decode(b, "finalClassification");
    expect(cars.map((c) => [c.carIndex, c.position])).toEqual([[1, 1], [0, 2]]);
    expect(cars[1]).toMatchObject({ points: 18, pitStops: 1, resultStatus: "finished", bestLapMs: 90_100, totalTimeMs: 912_346, penaltiesS: 5, penalties: 1 });
    expect(cars[1].stints).toEqual([
      { actualCompound: 19, visualCompound: 17, tyre: "medium", endLap: 5 },
      { actualCompound: 20, visualCompound: 18, tyre: "hard", endLap: null },
    ]);
  });
});

describe("lobby info", () => {
  it("reads the players in the lobby", () => {
    const b = packet(1062, 9);
    new Writer(b).u8(2);
    new Writer(b, 30).u8(0).u16(4).u8(10).u8(3).text("Driver One", 32).u8(7).u8(1).u8(0).u16(0).u8(1);
    new Writer(b, 30 + 43).u8(1).u16(8).u8(20).u8(1).text("AI Driver", 32).u8(99).u8(0).u8(1).u16(0).u8(2);
    expect(decode(b, "lobbyInfo")).toEqual([
      { aiControlled: false, teamId: 4, nationality: 10, platform: 3, name: "Driver One", carNumber: 7, publicTelemetry: true, showsOnlineName: false, techLevel: 0, readyStatus: "ready" },
      { aiControlled: true, teamId: 8, nationality: 20, platform: 1, name: "AI Driver", carNumber: 99, publicTelemetry: false, showsOnlineName: true, techLevel: 0, readyStatus: "spectating" },
    ]);
  });
});

describe("car damage", () => {
  it("reads wear and damage per car", () => {
    const b = packet(1133, 10);
    const w = car(b, 5, 46).f32(10.5).f32(11).f32(20.25).f32(21);
    [1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 9, 9].forEach((v) => w.u8(v));
    [30, 31, 0, 12, 0, 3, 1, 0, 2, 40, 1, 2, 3, 4, 5, 6, 0, 1].forEach((v) => w.u8(v));
    expect(decode(b, "carDamage")[5]).toEqual({
      tyreWear: [10.5, 11, 20.25, 21], tyreDamage: [1, 2, 3, 4], brakeDamage: [5, 6, 7, 8], tyreBlisters: [0, 0, 9, 9],
      frontLeftWing: 30, frontRightWing: 31, rearWing: 0, floor: 12, diffuser: 0, sidepod: 3, drsFault: true, ersFault: false,
      gearbox: 2, engine: 40, engineMguh: 1, engineEs: 2, engineCe: 3, engineIce: 4, engineMguk: 5, engineTc: 6, engineBlown: false, engineSeized: true,
    });
  });
});

describe("session history", () => {
  it("reads finished laps and stints, leaving out the lap in progress", () => {
    const b = packet(1460, 11);
    new Writer(b).u8(4).u8(3).u8(2).u8(2).u8(2).u8(1).u8(2);
    new Writer(b, 36).u32(92_000).u16(30_000).u8(0).u16(31_000).u8(0).u16(31_000).u8(0).u8(0x0f);
    new Writer(b, 36 + 14).u32(61_500).u16(500).u8(1).u16(30_500).u8(0).u16(30_500).u8(0).u8(0x0d);
    // Lap 3 is in progress: no time yet.
    new Writer(b, 36 + 14 * 100).u8(1).u8(16).u8(16).u8(255).u8(17).u8(17);
    const h = decode(b, "sessionHistory");
    expect(h).toMatchObject({ carIndex: 4, bestLap: 2, bestSector1Lap: 2, bestSector2Lap: 1, bestSector3Lap: 2 });
    expect(h.laps).toEqual([
      { lap: 1, timeMs: 92_000, sector1Ms: 30_000, sector2Ms: 31_000, sector3Ms: 31_000, valid: true, sector1Valid: true, sector2Valid: true, sector3Valid: true },
      { lap: 2, timeMs: 61_500, sector1Ms: 60_500, sector2Ms: 30_500, sector3Ms: 30_500, valid: true, sector1Valid: false, sector2Valid: true, sector3Valid: true },
    ]);
    expect(h.stints).toEqual([
      { actualCompound: 16, visualCompound: 16, tyre: "soft", endLap: 2 },
      { actualCompound: 17, visualCompound: 17, tyre: "medium", endLap: null },
    ]);
  });
});

describe("tyre sets", () => {
  it("reads all 20 sets and which is fitted", () => {
    const b = packet(231, 12);
    new Writer(b).u8(6);
    new Writer(b, 30 + 10 * 2).u8(16).u8(16).u8(12).u8(1).u8(15).u8(18).u8(20).i16(-350).u8(1);
    new Writer(b, 30 + 200).u8(2);
    const t = decode(b, "tyreSets");
    expect(t.carIndex).toBe(6);
    expect(t.sets).toHaveLength(20);
    expect(t.sets[2]).toEqual({ actualCompound: 16, visualCompound: 16, tyre: "soft", wearPercent: 12, available: true, recommendedSession: 15, lifeSpanLaps: 18, usableLifeLaps: 20, lapDeltaMs: -350, fitted: true });
    expect(t.fittedIndex).toBe(2);
  });
});

describe("time trial", () => {
  it("reads the three laps, with null for a lap not set", () => {
    const b = packet(104, 14);
    new Writer(b).u8(0).u16(41).u32(87_654).u32(29_000).u32(29_500).u32(29_154).u8(0).u8(1).u8(0).u8(1).u8(0).u8(1);
    new Writer(b, 29 + 50).u8(1).u16(41).u32(88_000).u32(29_100).u32(29_600).u32(29_300).u8(2).u8(3).u8(1).u8(0).u8(1).u8(1);
    const t = decode(b, "timeTrial");
    expect(t.playerSessionBest).toEqual({ carIndex: 0, teamId: 41, lapMs: 87_654, sector1Ms: 29_000, sector2Ms: 29_500, sector3Ms: 29_154, tractionControl: 0, gearbox: 1, abs: false, equalCarPerformance: true, customSetup: false, valid: true });
    expect(t.personalBest).toBeNull();
    expect(t.rival).toMatchObject({ carIndex: 1, lapMs: 88_000, customSetup: true });
  });
});

describe("lap positions", () => {
  it("reads each lap's row of positions", () => {
    const b = packet(1231, 15);
    new Writer(b).u8(2).u8(1);
    new Writer(b, 31).u8(1).u8(2).u8(3);
    new Writer(b, 31 + 24).u8(2).u8(1).u8(3);
    const p = decode(b, "lapPositions");
    expect(p.lapStart).toBe(1);
    expect(p.positions.map((row) => row.slice(0, 3))).toEqual([[1, 2, 3], [2, 1, 3]]);
  });
});

describe("car telemetry 2", () => {
  it("reads active aero and overtake mode", () => {
    const b = packet(269, 16);
    car(b, 1, 10).u8(1).u8(1).u16(0).u8(0).u8(0).u16(450).u8(1).u8(1);
    expect(decode(b, "carTelemetry2")[1]).toEqual({ aeroMode: 1, aeroAvailable: true, aeroAvailableInM: 0, overtakeAvailable: false, overtakeOn: false, overtakeAvailableInM: 450, wrongWay: true });
  });
});
