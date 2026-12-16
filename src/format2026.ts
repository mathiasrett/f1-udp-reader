/**
 * Decoders for the 2026 UDP format (packetFormat 2026, up to 24 cars).
 *
 * Each decoder takes a whole packet, header included, that has already been
 * checked to be the size listed in `PACKET_SIZES`. Fields are read in the
 * order the game's published spec lists them; fields with no clear use are
 * skipped by size, with a comment saying what they are.
 */

import { HEADER_SIZE, PacketCursor } from "./reader.js";
import type {
  CarDamage,
  CarLapData,
  CarMotion,
  CarSetup,
  CarSetupsPacket,
  CarTelemetry,
  CarTelemetry2,
  CarTelemetryPacket,
  ClassifiedCar,
  LapDataPacket,
  LapHistory,
  LapPositionsPacket,
  LapZone,
  LobbyPlayer,
  Participant,
  ParticipantsPacket,
  RaceEvent,
  ResultStatus,
  Session,
  SessionHistory,
  SessionKind,
  TimeTrialLap,
  TimeTrialPacket,
  TyreCompound,
  TyreSet,
  TyreSetsPacket,
  TyreStint,
  Vector3,
  Weather,
  WeatherForecastSample,
  Wheels,
} from "./types.js";

export const FORMAT = 2026;
export const MAX_CARS = 24;

/** The packet ids this library decodes. */
export const PacketId = {
  motion: 0,
  session: 1,
  lapData: 2,
  event: 3,
  participants: 4,
  carSetups: 5,
  carTelemetry: 6,
  finalClassification: 8,
  lobbyInfo: 9,
  carDamage: 10,
  sessionHistory: 11,
  tyreSets: 12,
  timeTrial: 14,
  lapPositions: 15,
  carTelemetry2: 16,
} as const;

/** Each packet's exact size in bytes, header included. */
export const PACKET_SIZES: Record<keyof typeof PacketId, number> = {
  motion: 1325,
  session: 926,
  lapData: 1399,
  event: 45,
  participants: 1470,
  carSetups: 1233,
  carTelemetry: 1448,
  finalClassification: 1134,
  lobbyInfo: 1062,
  carDamage: 1133,
  sessionHistory: 1460,
  tyreSets: 231,
  timeTrial: 104,
  lapPositions: 1231,
  carTelemetry2: 269,
};

/** The game's track ids. Missing numbers are tracks no longer in the game. */
export const TRACKS: Record<number, string> = {
  0: "Melbourne",
  2: "Shanghai",
  3: "Sakhir",
  4: "Catalunya",
  5: "Monaco",
  6: "Montreal",
  7: "Silverstone",
  9: "Hungaroring",
  10: "Spa",
  11: "Monza",
  12: "Singapore",
  13: "Suzuka",
  14: "Abu Dhabi",
  15: "Texas",
  16: "Brazil",
  17: "Austria",
  19: "Mexico",
  20: "Baku",
  26: "Zandvoort",
  27: "Imola",
  29: "Jeddah",
  30: "Miami",
  31: "Las Vegas",
  32: "Losail",
  39: "Silverstone (Reverse)",
  40: "Austria (Reverse)",
  41: "Zandvoort (Reverse)",
  42: "Madrid",
};

/** The surface numbers in car telemetry that are most useful (the game has a few more). */
export const SURFACES = { tarmac: 0, kerb: 1, concrete: 2, rock: 3, gravel: 4, mud: 5, sand: 6, grass: 7 } as const;

const WEATHER: Weather[] = ["clear", "light-cloud", "overcast", "light-rain", "heavy-rain", "storm"];
const RESULT_STATUS: ResultStatus[] = ["invalid", "inactive", "active", "finished", "dnf", "dsq", "not-classified", "retired"];
const READY_STATUS: LobbyPlayer["readyStatus"][] = ["not-ready", "ready", "spectating"];

/** Visual compound numbers of the current cars. Older cars and junior series use other numbers. */
export const TYRES: Record<number, TyreCompound> = { 16: "soft", 17: "medium", 18: "hard", 7: "inter", 8: "wet" };

const NAME_BYTES = 32;
const MAX_STINTS = 8;
const MAX_LAPS = 100;
const TYRE_SETS = 20;
const MAX_POSITION_LAPS = 50;
const MAX_MARSHAL_ZONES = 21;
const MAX_FORECAST_SAMPLES = 64;
const MAX_WEEKEND_SESSIONS = 12;
const MAX_AERO_ZONES = 8;
const MAX_DRS_ZONES = 4;
const MAX_LIVERY_COLOURS = 4;
const NO_CAR = 255;

// Places in the session packet (from the packet's first byte) where later sections start.
const SESSION_AFTER_LINK_IDS = 682;
const SESSION_WEEKEND = 732;
const SESSION_SECTOR_STARTS = 745;
const SESSION_AERO_PARTIAL = 819;
const SESSION_DRS_ZONES = 884;
const SESSION_ABS_TC = 921;

/** Session type 1-4 practice, 5-9 qualifying, 10-14 sprint shootout, 15-17 race, 18 time trial. */
export function sessionKind(type: number): SessionKind {
  if (type >= 1 && type <= 4) return "practice";
  if (type >= 5 && type <= 9) return "qualifying";
  if (type >= 10 && type <= 14) return "sprint-shootout";
  if (type >= 15 && type <= 17) return "race";
  if (type === 18) return "time-trial";
  return "unknown";
}

const carOrNull = (index: number) => (index < MAX_CARS ? index : null);
const lapOrNull = (lap: number) => (lap > 0 ? lap : null);
// Gaps and sector times come as milliseconds plus whole minutes.
const minutesAndMs = (ms: number, minutes: number) => ms + minutes * 60_000;
const wheels = <T>(read: () => T): Wheels<T> => [read(), read(), read(), read()];
// Floats like 0.1 arrive as 0.10000000149; keep a sensible number of decimals.
const round = (value: number, places: number) => (Number.isFinite(value) ? Math.round(value * 10 ** places) / 10 ** places : 0);

/**
 * A tyre stint. The game counts the end lap from 0 (tyres changed after lap 3 come as 2) and sends 255 for the
 * tyres still on the car; here end laps count from 1 and the current set is null.
 */
function stint(actualCompound: number, visualCompound: number, endLap: number): TyreStint {
  return { actualCompound, visualCompound, tyre: TYRES[visualCompound] ?? null, endLap: endLap === 255 ? null : endLap + 1 };
}

/** The same read for every car slot, each `size` bytes, starting right after the header. */
function perCar<T>(data: Uint8Array, size: number, read: (r: PacketCursor) => T): T[] {
  return Array.from({ length: MAX_CARS }, (_, carIndex) => read(new PacketCursor(data, HEADER_SIZE + carIndex * size)));
}

const vector = (r: PacketCursor, read: () => number): Vector3 => ({ x: read(), y: read(), z: read() });

export function decodeMotion(data: Uint8Array): CarMotion[] {
  return perCar(data, 54, (r) => {
    const position = vector(r, () => r.f32());
    const velocity = vector(r, () => r.f32());
    // Direction vectors are normalised and sent as 16-bit integers.
    const forward = vector(r, () => r.i16() / 32767);
    const right = vector(r, () => r.i16() / 32767);
    const gForceLateral = r.i16() / 1000;
    const gForceLongitudinal = r.i16() / 1000;
    const gForceVertical = r.i16() / 1000;
    return { position, velocity, forward, right, gForceLateral, gForceLongitudinal, gForceVertical, yaw: r.f32(), pitch: r.f32(), roll: r.f32() };
  });
}

function zones(r: PacketCursor, max: number): LapZone[] {
  const count = Math.min(r.u8(), max);
  return Array.from({ length: count }, () => [r.f32(), r.f32()] as LapZone);
}

export function decodeSession(data: Uint8Array): Session {
  const r = new PacketCursor(data);
  const weather = WEATHER[r.u8()] ?? "unknown";
  const trackTempC = r.i8();
  const airTempC = r.i8();
  const totalLaps = r.u8();
  const trackLengthM = r.u16();
  const sessionType = r.u8();
  const trackId = r.i8();
  const formula = r.u8();
  const sessionTimeLeftS = r.u16();
  const sessionDurationS = r.u16();
  const pitSpeedLimitKmh = r.u8();
  const paused = r.bool();
  const spectating = r.bool();
  const spectatorCar = r.u8();
  r.skip(1); // SLI Pro support

  const marshalCount = Math.min(r.u8(), MAX_MARSHAL_ZONES);
  const zonesStart = r.position;
  const marshalZones = Array.from({ length: marshalCount }, () => ({ start: r.f32(), flag: r.i8() }));
  r.at(zonesStart + MAX_MARSHAL_ZONES * 5);

  const safetyCarStatus = r.u8();
  const online = r.bool();

  const forecastCount = Math.min(r.u8(), MAX_FORECAST_SAMPLES);
  const forecastStart = r.position;
  const forecast: WeatherForecastSample[] = Array.from({ length: forecastCount }, () => ({
    sessionType: r.u8(),
    minutesAhead: r.u8(),
    weather: WEATHER[r.u8()] ?? "unknown",
    trackTempC: r.i8(),
    trackTempChange: r.i8(),
    airTempC: r.i8(),
    airTempChange: r.i8(),
    rainPercent: r.u8(),
  }));
  r.at(forecastStart + MAX_FORECAST_SAMPLES * 8);
  const forecastAccuracy = r.u8();
  const aiDifficulty = r.u8();

  r.at(SESSION_AFTER_LINK_IDS); // season, weekend and session link ids come before
  const pitStopWindowIdealLap = r.u8();
  const pitStopWindowLatestLap = r.u8();
  const pitStopRejoinPosition = r.u8();
  const steering = r.bool();
  const braking = r.u8();
  const gearbox = r.u8();
  const pit = r.bool();
  const pitRelease = r.bool();
  const ers = r.bool();
  const drs = r.bool();
  const racingLine = r.u8();
  const racingLineType = r.u8();
  const gameMode = r.u8();
  const ruleSet = r.u8();
  const timeOfDayMinutes = r.u32();
  const sessionLength = r.u8();
  r.skip(4); // speed, temperature and two other unit settings
  const safetyCarsSoFar = r.u8();
  const virtualSafetyCarsSoFar = r.u8();
  const redFlagsSoFar = r.u8();
  const equalCarPerformance = r.bool();
  const recoveryMode = r.u8();
  // The lobby rule settings that follow are skipped.

  const weekendCount = Math.min(r.at(SESSION_WEEKEND).u8(), MAX_WEEKEND_SESSIONS);
  const weekendStructure = r.bytes(weekendCount);
  const sector2StartM = r.at(SESSION_SECTOR_STARTS).f32();
  const sector3StartM = r.f32();
  r.skip(1); // aero track status
  const aeroZonesFull = zones(r, MAX_AERO_ZONES);
  // Each zone list has room for its maximum, used or not, so later lists are found by place.
  const aeroZonesPartial = zones(r.at(SESSION_AERO_PARTIAL), MAX_AERO_ZONES);
  const drsZones = zones(r.at(SESSION_DRS_ZONES), MAX_DRS_ZONES);
  const abs = r.at(SESSION_ABS_TC).bool();
  const tractionControl = r.u8();

  return {
    weather,
    trackTempC,
    airTempC,
    totalLaps,
    trackLengthM,
    sessionType,
    kind: sessionKind(sessionType),
    trackId,
    trackName: TRACKS[trackId] ?? null,
    formula,
    sessionTimeLeftS,
    sessionDurationS,
    pitSpeedLimitKmh,
    paused,
    spectatorCarIndex: spectating ? carOrNull(spectatorCar) : null,
    marshalZones,
    safetyCarStatus,
    online,
    forecast,
    forecastAccuracy,
    aiDifficulty,
    pitStopWindowIdealLap,
    pitStopWindowLatestLap,
    pitStopRejoinPosition,
    assists: { steering, braking, gearbox, pit, pitRelease, ers, drs, racingLine, racingLineType, abs, tractionControl },
    gameMode,
    ruleSet,
    timeOfDayMinutes,
    sessionLength,
    safetyCarsSoFar,
    virtualSafetyCarsSoFar,
    redFlagsSoFar,
    equalCarPerformance,
    recoveryMode,
    weekendStructure,
    sector2StartM,
    sector3StartM,
    aeroZonesFull,
    aeroZonesPartial,
    drsZones,
  };
}

export function decodeLapData(data: Uint8Array): LapDataPacket {
  const cars = perCar(data, 57, (r): CarLapData => {
    const lastLapMs = r.u32();
    const currentLapMs = r.u32();
    const sector1Ms = minutesAndMs(r.u16(), r.u8());
    const sector2Ms = minutesAndMs(r.u16(), r.u8());
    const gapToCarAheadMs = minutesAndMs(r.u16(), r.u8());
    const gapToLeaderMs = minutesAndMs(r.u16(), r.u8());
    const lapDistanceM = r.f32();
    const totalDistanceM = r.f32();
    const safetyCarDeltaS = r.f32();
    const position = r.u8();
    const lap = r.u8();
    const pitStatus = r.u8();
    const pitStops = r.u8();
    const sector = r.u8();
    const lapInvalid = r.bool();
    const penaltiesS = r.u8();
    const warnings = r.u8();
    const cornerCuttingWarnings = r.u8();
    const unservedDriveThroughs = r.u8();
    const unservedStopGos = r.u8();
    const gridPosition = r.u8();
    const driverStatus = r.u8();
    const resultStatus = RESULT_STATUS[r.u8()] ?? "invalid";
    const pitLaneTimerActive = r.bool();
    const pitLaneTimeMs = r.u16();
    const pitStopTimeMs = r.u16();
    const servesPenaltyAtStop = r.bool();
    const speedTrapKmh = r.f32();
    const speedTrapLap = r.u8();
    return {
      lastLapMs, currentLapMs, sector1Ms, sector2Ms, gapToCarAheadMs, gapToLeaderMs, lapDistanceM, totalDistanceM, safetyCarDeltaS,
      position, lap, pitStatus, pitStops, sector, lapInvalid, penaltiesS, warnings, cornerCuttingWarnings, unservedDriveThroughs,
      unservedStopGos, gridPosition, driverStatus, resultStatus, pitLaneTimerActive, pitLaneTimeMs, pitStopTimeMs, servesPenaltyAtStop,
      speedTrapKmh, speedTrapLap: speedTrapLap === NO_CAR ? null : speedTrapLap,
    };
  });
  const r = new PacketCursor(data, HEADER_SIZE + MAX_CARS * 57);
  return { cars, timeTrialPersonalBestCarIndex: carOrNull(r.u8()), timeTrialRivalCarIndex: carOrNull(r.u8()) };
}

/** The four-letter event code ("SSTA" session started, "SEND" session ended, ...). */
export function eventCode(data: Uint8Array): string {
  return new PacketCursor(data).code();
}

export function decodeEvent(data: Uint8Array): RaceEvent {
  const r = new PacketCursor(data);
  const code = r.code();
  switch (code) {
    case "PENA": {
      const penaltyType = r.u8();
      const infringement = r.u8();
      const carIndex = r.u8();
      const other = r.u8();
      const timeS = r.u8();
      const lap = r.u8();
      return { code, carIndex, otherCarIndex: carOrNull(other), penaltyType, infringement, timeS, lap };
    }
    case "COLL": {
      const carIndex = r.u8();
      return { code, carIndex, otherCarIndex: r.u8() };
    }
    case "RTMT":
    case "DTSV":
    case "SGSV":
      return { code, carIndex: r.u8() };
    case "FTLP": {
      const carIndex = r.u8();
      return { code, carIndex, lapMs: Math.round(r.f32() * 1000) };
    }
    case "SCAR":
      return { code, safetyCarType: r.u8(), eventType: r.u8() };
    default:
      return { code };
  }
}

/**
 * Every slot that holds a driver. The active car count is how many cars are still running, not how many slots are
 * used, and drivers aren't always in the first slots, so every slot is read and empty ones (no name) are left out.
 */
export function decodeParticipants(data: Uint8Array): ParticipantsPacket {
  const r = new PacketCursor(data);
  const activeCars = r.u8();
  const participants: Participant[] = [];
  for (let carIndex = 0; carIndex < MAX_CARS; carIndex++) {
    const aiControlled = r.bool();
    const driverId = r.u16();
    const networkId = r.u16();
    const teamId = r.u16();
    const myTeam = r.bool();
    const raceNumber = r.u8();
    const nationality = r.u8();
    const name = r.text(NAME_BYTES);
    const publicTelemetry = r.bool();
    const showsOnlineName = r.bool();
    const techLevel = r.u16();
    const platform = r.u8();
    const colourCount = Math.min(r.u8(), MAX_LIVERY_COLOURS);
    const colours = Array.from({ length: MAX_LIVERY_COLOURS }, () => ({ r: r.u8(), g: r.u8(), b: r.u8() }));
    if (name === "") continue;
    participants.push({
      carIndex, aiControlled, driverId, networkId, teamId, myTeam, raceNumber, nationality, name, publicTelemetry, showsOnlineName,
      techLevel, platform, liveryColours: colours.slice(0, colourCount),
    });
  }
  return { activeCars, participants };
}

const CAR_SETUP_SIZE = 50;

export function decodeCarSetups(data: Uint8Array): CarSetupsPacket {
  const cars = perCar(data, CAR_SETUP_SIZE, (r): CarSetup => {
    const [frontWing, rearWing, onThrottle, offThrottle] = [r.u8(), r.u8(), r.u8(), r.u8()];
    const [frontCamber, rearCamber, frontToe, rearToe] = [r.f32(), r.f32(), r.f32(), r.f32()].map((v) => round(v, 2));
    const [frontSuspension, rearSuspension, frontAntiRollBar, rearAntiRollBar, frontRideHeight, rearRideHeight, brakePressure, brakeBias, engineBraking] =
      r.bytes(9);
    const [rearLeftPsi, rearRightPsi, frontLeftPsi, frontRightPsi] = [r.f32(), r.f32(), r.f32(), r.f32()].map((v) => round(v, 1));
    const ballast = r.u8();
    const fuelKg = round(r.f32(), 1);
    return {
      frontWing, rearWing, onThrottle, offThrottle, frontCamber, rearCamber, frontToe, rearToe, frontSuspension, rearSuspension,
      frontAntiRollBar, rearAntiRollBar, frontRideHeight, rearRideHeight, brakePressure, brakeBias, engineBraking,
      rearLeftPsi, rearRightPsi, frontLeftPsi, frontRightPsi, ballast, fuelKg,
    };
  });
  const nextFrontWingValue = round(new PacketCursor(data, HEADER_SIZE + MAX_CARS * CAR_SETUP_SIZE).f32(), 2);
  return { cars, nextFrontWingValue };
}

export function decodeCarTelemetry(data: Uint8Array): CarTelemetryPacket {
  const cars = perCar(data, 59, (r): CarTelemetry => ({
    speedKmh: r.u16(),
    throttle: r.f32(),
    steer: r.f32(),
    brake: r.f32(),
    clutch: r.u8(),
    gear: r.i8(),
    engineRpm: r.u16(),
    revLightsPercent: r.u8(),
    revLightsBits: r.u16(),
    brakesTempC: wheels(() => r.u16()),
    tyresSurfaceTempC: wheels(() => r.u8()),
    tyresInnerTempC: wheels(() => r.u8()),
    engineTempC: r.u16(),
    tyresPressurePsi: wheels(() => round(r.f32(), 2)),
    surface: wheels(() => r.u8()),
  }));
  const r = new PacketCursor(data, HEADER_SIZE + MAX_CARS * 59);
  return { cars, mfdPanelIndex: r.u8(), mfdPanelIndexSecondaryPlayer: r.u8(), suggestedGear: r.i8() };
}

/** The classified cars, ordered by position. Empty slots (position 0) are left out. */
export function decodeFinalClassification(data: Uint8Array): ClassifiedCar[] {
  const r = new PacketCursor(data);
  const count = Math.min(r.u8(), MAX_CARS);
  const cars: ClassifiedCar[] = [];
  for (let carIndex = 0; carIndex < count; carIndex++) {
    const position = r.u8();
    const laps = r.u8();
    const gridPosition = r.u8();
    const points = r.u8();
    const pitStops = r.u8();
    const resultStatus = RESULT_STATUS[r.u8()] ?? "invalid";
    const resultReason = r.u8();
    const bestLapMs = r.u32();
    const totalTimeMs = Math.round(r.f64() * 1000);
    const penaltiesS = r.u8();
    const penalties = r.u8();
    const stintCount = Math.min(r.u8(), MAX_STINTS);
    const actual = r.bytes(MAX_STINTS);
    const visual = r.bytes(MAX_STINTS);
    const endLaps = r.bytes(MAX_STINTS);
    const stints = actual.slice(0, stintCount).map((a, i) => stint(a, visual[i], endLaps[i]));
    cars.push({ carIndex, position, laps, gridPosition, points, pitStops, resultStatus, resultReason, bestLapMs: bestLapMs || null, totalTimeMs, penaltiesS, penalties, stints });
  }
  return cars.filter((car) => car.position > 0).sort((a, b) => a.position - b.position);
}

export function decodeLobbyInfo(data: Uint8Array): LobbyPlayer[] {
  const r = new PacketCursor(data);
  const count = Math.min(r.u8(), MAX_CARS);
  return Array.from({ length: count }, () => ({
    aiControlled: r.bool(),
    teamId: r.u16(),
    nationality: r.u8(),
    platform: r.u8(),
    name: r.text(NAME_BYTES),
    carNumber: r.u8(),
    publicTelemetry: r.bool(),
    showsOnlineName: r.bool(),
    techLevel: r.u16(),
    readyStatus: READY_STATUS[r.u8()] ?? "not-ready",
  }));
}

export function decodeCarDamage(data: Uint8Array): CarDamage[] {
  return perCar(data, 46, (r) => ({
    tyreWear: wheels(() => round(r.f32(), 2)),
    tyreDamage: wheels(() => r.u8()),
    brakeDamage: wheels(() => r.u8()),
    tyreBlisters: wheels(() => r.u8()),
    frontLeftWing: r.u8(),
    frontRightWing: r.u8(),
    rearWing: r.u8(),
    floor: r.u8(),
    diffuser: r.u8(),
    sidepod: r.u8(),
    drsFault: r.bool(),
    ersFault: r.bool(),
    gearbox: r.u8(),
    engine: r.u8(),
    engineMguh: r.u8(),
    engineEs: r.u8(),
    engineCe: r.u8(),
    engineIce: r.u8(),
    engineMguk: r.u8(),
    engineTc: r.u8(),
    engineBlown: r.bool(),
    engineSeized: r.bool(),
  }));
}

export function decodeSessionHistory(data: Uint8Array): SessionHistory {
  const r = new PacketCursor(data);
  const carIndex = r.u8();
  const lapCount = Math.min(r.u8(), MAX_LAPS);
  const stintCount = Math.min(r.u8(), MAX_STINTS);
  const bestLap = lapOrNull(r.u8());
  const bestSector1Lap = lapOrNull(r.u8());
  const bestSector2Lap = lapOrNull(r.u8());
  const bestSector3Lap = lapOrNull(r.u8());

  const lapsStart = r.position;
  const laps: LapHistory[] = [];
  for (let i = 0; i < lapCount; i++) {
    const timeMs = r.u32();
    const sector1Ms = minutesAndMs(r.u16(), r.u8());
    const sector2Ms = minutesAndMs(r.u16(), r.u8());
    const sector3Ms = minutesAndMs(r.u16(), r.u8());
    const flags = r.u8();
    // The lap in progress has no time yet.
    if (timeMs === 0) continue;
    laps.push({
      lap: i + 1, timeMs, sector1Ms, sector2Ms, sector3Ms,
      valid: (flags & 0x01) !== 0, sector1Valid: (flags & 0x02) !== 0, sector2Valid: (flags & 0x04) !== 0, sector3Valid: (flags & 0x08) !== 0,
    });
  }

  r.at(lapsStart + MAX_LAPS * 14);
  const stints: TyreStint[] = [];
  for (let i = 0; i < stintCount; i++) {
    const endLap = r.u8();
    const actualCompound = r.u8();
    const visualCompound = r.u8();
    stints.push(stint(actualCompound, visualCompound, endLap));
  }
  return { carIndex, laps, stints, bestLap, bestSector1Lap, bestSector2Lap, bestSector3Lap };
}

export function decodeTyreSets(data: Uint8Array): TyreSetsPacket {
  const r = new PacketCursor(data);
  const carIndex = r.u8();
  const sets: TyreSet[] = Array.from({ length: TYRE_SETS }, () => {
    const actualCompound = r.u8();
    const visualCompound = r.u8();
    return {
      actualCompound,
      visualCompound,
      tyre: TYRES[visualCompound] ?? null,
      wearPercent: r.u8(),
      available: r.bool(),
      recommendedSession: r.u8(),
      lifeSpanLaps: r.u8(),
      usableLifeLaps: r.u8(),
      lapDeltaMs: r.i16(),
      fitted: r.bool(),
    };
  });
  return { carIndex, sets, fittedIndex: r.u8() };
}

function timeTrialLap(r: PacketCursor): TimeTrialLap | null {
  const lap: TimeTrialLap = {
    carIndex: r.u8(),
    teamId: r.u16(),
    lapMs: r.u32(),
    sector1Ms: r.u32(),
    sector2Ms: r.u32(),
    sector3Ms: r.u32(),
    tractionControl: r.u8(),
    gearbox: r.u8(),
    abs: r.bool(),
    equalCarPerformance: r.bool(),
    customSetup: r.bool(),
    valid: r.bool(),
  };
  return lap.lapMs > 0 ? lap : null;
}

export function decodeTimeTrial(data: Uint8Array): TimeTrialPacket {
  const r = new PacketCursor(data);
  return { playerSessionBest: timeTrialLap(r), personalBest: timeTrialLap(r), rival: timeTrialLap(r) };
}

export function decodeLapPositions(data: Uint8Array): LapPositionsPacket {
  const r = new PacketCursor(data);
  const lapCount = Math.min(r.u8(), MAX_POSITION_LAPS);
  const lapStart = r.u8();
  return { lapStart, positions: Array.from({ length: lapCount }, () => r.bytes(MAX_CARS)) };
}

export function decodeCarTelemetry2(data: Uint8Array): CarTelemetry2[] {
  return perCar(data, 10, (r) => {
    const aeroMode = r.u8() === 1 ? 1 : 0;
    const aeroAvailable = r.bool();
    const aeroAvailableInM = r.u16();
    const overtakeAvailable = r.bool();
    const overtakeOn = r.bool();
    const overtakeAvailableInM = r.u16();
    r.skip(1); // regulations flag
    return { aeroMode, aeroAvailable, aeroAvailableInM, overtakeAvailable, overtakeOn, overtakeAvailableInM, wrongWay: r.bool() };
  });
}
