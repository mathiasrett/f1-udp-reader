/**
 * Decoded packet shapes. Units are in each field's comment; numbers the game
 * uses as codes are kept as numbers, with a readable word next to them where
 * the meaning is well known.
 *
 * Every per-car packet has room for 24 cars. A car keeps its index (0-23) for
 * the whole session and every packet uses that index.
 */

import type { PacketHeader } from "./reader.js";

export type SessionKind = "practice" | "qualifying" | "sprint-shootout" | "race" | "time-trial" | "unknown";

export type Weather = "clear" | "light-cloud" | "overcast" | "light-rain" | "heavy-rain" | "storm" | "unknown";

export type TyreCompound = "soft" | "medium" | "hard" | "inter" | "wet";

export type ResultStatus = "invalid" | "inactive" | "active" | "finished" | "dnf" | "dsq" | "not-classified" | "retired";

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

/** Packet 0: where each car is and how it moves. */
export interface CarMotion {
  /** World position in metres (y is up). */
  position: Vector3;
  /** Velocity in metres per second. */
  velocity: Vector3;
  /** Unit vectors for the car's nose and right side. */
  forward: Vector3;
  right: Vector3;
  /** Forces in g. */
  gForceLateral: number;
  gForceLongitudinal: number;
  gForceVertical: number;
  /** Angles in radians. */
  yaw: number;
  pitch: number;
  roll: number;
}

/** A zone of the lap: start and end as fractions (0-1) of the way round. A zone over the line has start > end. */
export type LapZone = [start: number, end: number];

export interface WeatherForecastSample {
  sessionType: number;
  minutesAhead: number;
  weather: Weather;
  trackTempC: number;
  trackTempChange: number;
  airTempC: number;
  airTempChange: number;
  rainPercent: number;
}

export interface Assists {
  steering: boolean;
  /** 0 off, 1 low, 2 medium, 3 high. */
  braking: number;
  /** 1 manual, 2 manual with suggested gear, 3 automatic. */
  gearbox: number;
  pit: boolean;
  pitRelease: boolean;
  ers: boolean;
  drs: boolean;
  /** 0 off, 1 corners only, 2 full. */
  racingLine: number;
  /** 0 = 2D, 1 = 3D. */
  racingLineType: number;
  abs: boolean;
  /** 0 off, 1 medium, 2 full. */
  tractionControl: number;
}

/** Packet 1: the session, track, weather and the player's settings. */
export interface Session {
  weather: Weather;
  trackTempC: number;
  airTempC: number;
  totalLaps: number;
  trackLengthM: number;
  sessionType: number;
  kind: SessionKind;
  /** The game's track id (-1 = unknown) and its name, when known. */
  trackId: number;
  trackName: string | null;
  /** The game's car class number. */
  formula: number;
  sessionTimeLeftS: number;
  sessionDurationS: number;
  pitSpeedLimitKmh: number;
  paused: boolean;
  /** The car the camera follows while spectating, or null when the player is driving. */
  spectatorCarIndex: number | null;
  /** Marshal zones: start (fraction of the lap) and flag (-1 unknown, 0 none, 1 green, 2 blue, 3 yellow). */
  marshalZones: { start: number; flag: number }[];
  /** 0 none, 1 full, 2 virtual, 3 formation lap. */
  safetyCarStatus: number;
  online: boolean;
  forecast: WeatherForecastSample[];
  /** 0 perfect to 1 approximate. */
  forecastAccuracy: number;
  aiDifficulty: number;
  pitStopWindowIdealLap: number;
  pitStopWindowLatestLap: number;
  pitStopRejoinPosition: number;
  assists: Assists;
  gameMode: number;
  ruleSet: number;
  /** Minutes since midnight. */
  timeOfDayMinutes: number;
  sessionLength: number;
  safetyCarsSoFar: number;
  virtualSafetyCarsSoFar: number;
  redFlagsSoFar: number;
  equalCarPerformance: boolean;
  /** 0 none, 1 flashbacks, 2 auto-recovery. */
  recoveryMode: number;
  /** The session types of the weekend, in order. */
  weekendStructure: number[];
  /** Distance in metres where sectors 2 and 3 start. */
  sector2StartM: number;
  sector3StartM: number;
  /** Active aero zones (full and partial) and DRS zones. */
  aeroZonesFull: LapZone[];
  aeroZonesPartial: LapZone[];
  drsZones: LapZone[];
}

/** Packet 2: each car's place in the lap and in the race. Times in ms, distances in metres. */
export interface CarLapData {
  lastLapMs: number;
  currentLapMs: number;
  /** Sector times of the lap in progress (0 until done). */
  sector1Ms: number;
  sector2Ms: number;
  gapToCarAheadMs: number;
  gapToLeaderMs: number;
  lapDistanceM: number;
  totalDistanceM: number;
  safetyCarDeltaS: number;
  position: number;
  lap: number;
  /** 0 none, 1 pitting, 2 in the pit area. */
  pitStatus: number;
  pitStops: number;
  /** 0, 1 or 2. */
  sector: number;
  lapInvalid: boolean;
  penaltiesS: number;
  warnings: number;
  cornerCuttingWarnings: number;
  unservedDriveThroughs: number;
  unservedStopGos: number;
  gridPosition: number;
  /** 0 garage, 1 flying lap, 2 in lap, 3 out lap, 4 on track. */
  driverStatus: number;
  resultStatus: ResultStatus;
  pitLaneTimerActive: boolean;
  pitLaneTimeMs: number;
  pitStopTimeMs: number;
  servesPenaltyAtStop: boolean;
  speedTrapKmh: number;
  /** Lap the speed trap speed was set on, or null. */
  speedTrapLap: number | null;
}

export interface LapDataPacket {
  cars: CarLapData[];
  /** Car index of the time trial personal best ghost and rival ghost (null when none). */
  timeTrialPersonalBestCarIndex: number | null;
  timeTrialRivalCarIndex: number | null;
}

/** Packet 3: events. Codes this library doesn't decode come as `{ code }` with no details. */
export type RaceEvent =
  | { code: "PENA"; carIndex: number; otherCarIndex: number | null; penaltyType: number; infringement: number; timeS: number; lap: number }
  | { code: "RTMT" | "DTSV" | "SGSV"; carIndex: number }
  | { code: "COLL"; carIndex: number; otherCarIndex: number }
  | { code: "FTLP"; carIndex: number; lapMs: number }
  | { code: "SCAR"; safetyCarType: number; eventType: number }
  | { code: string };

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Packet 4: who is in each car. Empty slots are left out. */
export interface Participant {
  carIndex: number;
  aiControlled: boolean;
  driverId: number;
  networkId: number;
  teamId: number;
  myTeam: boolean;
  raceNumber: number;
  nationality: number;
  /** As the game sends it: a player with online names off shows a generic name. */
  name: string;
  publicTelemetry: boolean;
  showsOnlineName: boolean;
  techLevel: number;
  platform: number;
  liveryColours: Rgb[];
}

export interface ParticipantsPacket {
  /** Cars still running (goes down as cars retire), not the number of slots in use. */
  activeCars: number;
  participants: Participant[];
}

/** Packet 5: car setups. Wing and suspension values are the game's steps. */
export interface CarSetup {
  frontWing: number;
  rearWing: number;
  onThrottle: number;
  offThrottle: number;
  /** Degrees. */
  frontCamber: number;
  rearCamber: number;
  frontToe: number;
  rearToe: number;
  frontSuspension: number;
  rearSuspension: number;
  frontAntiRollBar: number;
  rearAntiRollBar: number;
  frontRideHeight: number;
  rearRideHeight: number;
  brakePressure: number;
  brakeBias: number;
  engineBraking: number;
  /** PSI. */
  rearLeftPsi: number;
  rearRightPsi: number;
  frontLeftPsi: number;
  frontRightPsi: number;
  ballast: number;
  fuelKg: number;
}

export interface CarSetupsPacket {
  cars: CarSetup[];
  /** The front wing value the player's car will get at the next pit stop. */
  nextFrontWingValue: number;
}

/** Wheel order in all four-wheel arrays: rear left, rear right, front left, front right. */
export type Wheels<T> = [T, T, T, T];

/** Packet 6: inputs and readings for each car. */
export interface CarTelemetry {
  speedKmh: number;
  /** 0 to 1. */
  throttle: number;
  /** -1 (full left) to 1 (full right). */
  steer: number;
  /** 0 to 1. */
  brake: number;
  /** 0 to 100. */
  clutch: number;
  /** -1 reverse, 0 neutral, 1-8. */
  gear: number;
  engineRpm: number;
  revLightsPercent: number;
  revLightsBits: number;
  brakesTempC: Wheels<number>;
  tyresSurfaceTempC: Wheels<number>;
  tyresInnerTempC: Wheels<number>;
  engineTempC: number;
  tyresPressurePsi: Wheels<number>;
  /** The game's surface numbers (see `SURFACES`). */
  surface: Wheels<number>;
}

export interface CarTelemetryPacket {
  cars: CarTelemetry[];
  /** Index of the open MFD panel (255 = closed). */
  mfdPanelIndex: number;
  mfdPanelIndexSecondaryPlayer: number;
  /** Suggested gear for the player, 0 when none. */
  suggestedGear: number;
}

/** Packet 8: final classification, ordered by position. */
export interface TyreStint {
  actualCompound: number;
  visualCompound: number;
  tyre: TyreCompound | null;
  /** Last lap driven on these tyres (counted from 1), or null for the tyres on the car at the end. */
  endLap: number | null;
}

export interface ClassifiedCar {
  carIndex: number;
  position: number;
  laps: number;
  gridPosition: number;
  points: number;
  pitStops: number;
  resultStatus: ResultStatus;
  resultReason: number;
  bestLapMs: number | null;
  /** Race time without penalties. */
  totalTimeMs: number;
  penaltiesS: number;
  penalties: number;
  stints: TyreStint[];
}

/** Packet 9: players in an online lobby before the session starts. */
export interface LobbyPlayer {
  aiControlled: boolean;
  teamId: number;
  nationality: number;
  platform: number;
  name: string;
  carNumber: number;
  publicTelemetry: boolean;
  showsOnlineName: boolean;
  techLevel: number;
  readyStatus: "not-ready" | "ready" | "spectating";
}

/** Packet 10: damage and wear in percent. */
export interface CarDamage {
  tyreWear: Wheels<number>;
  tyreDamage: Wheels<number>;
  brakeDamage: Wheels<number>;
  tyreBlisters: Wheels<number>;
  frontLeftWing: number;
  frontRightWing: number;
  rearWing: number;
  floor: number;
  diffuser: number;
  sidepod: number;
  drsFault: boolean;
  ersFault: boolean;
  gearbox: number;
  engine: number;
  engineMguh: number;
  engineEs: number;
  engineCe: number;
  engineIce: number;
  engineMguk: number;
  engineTc: number;
  engineBlown: boolean;
  engineSeized: boolean;
}

/** Packet 11: one car's lap and tyre history. */
export interface LapHistory {
  lap: number;
  timeMs: number;
  sector1Ms: number;
  sector2Ms: number;
  sector3Ms: number;
  valid: boolean;
  sector1Valid: boolean;
  sector2Valid: boolean;
  sector3Valid: boolean;
}

export interface SessionHistory {
  carIndex: number;
  /** Finished laps only; the lap in progress is left out. */
  laps: LapHistory[];
  stints: TyreStint[];
  bestLap: number | null;
  bestSector1Lap: number | null;
  bestSector2Lap: number | null;
  bestSector3Lap: number | null;
}

/** Packet 12: one car's tyre sets (13 dry, 7 wet). */
export interface TyreSet {
  actualCompound: number;
  visualCompound: number;
  tyre: TyreCompound | null;
  wearPercent: number;
  available: boolean;
  recommendedSession: number;
  lifeSpanLaps: number;
  usableLifeLaps: number;
  lapDeltaMs: number;
  fitted: boolean;
}

export interface TyreSetsPacket {
  carIndex: number;
  sets: TyreSet[];
  fittedIndex: number;
}

/** Packet 14: time trial laps. */
export interface TimeTrialLap {
  carIndex: number;
  teamId: number;
  lapMs: number;
  sector1Ms: number;
  sector2Ms: number;
  sector3Ms: number;
  tractionControl: number;
  gearbox: number;
  abs: boolean;
  equalCarPerformance: boolean;
  customSetup: boolean;
  valid: boolean;
}

export interface TimeTrialPacket {
  /** Each is null when no lap is set yet. */
  playerSessionBest: TimeTrialLap | null;
  personalBest: TimeTrialLap | null;
  rival: TimeTrialLap | null;
}

/** Packet 15: position of each car at the start of each lap. */
export interface LapPositionsPacket {
  /** Lap number of the first row. */
  lapStart: number;
  /** positions[row][carIndex]; 0 = no record. */
  positions: number[][];
}

/** Packet 16: 2026 active aero and overtake mode. */
export interface CarTelemetry2 {
  /** 0 corner mode, 1 straight mode. */
  aeroMode: 0 | 1;
  aeroAvailable: boolean;
  aeroAvailableInM: number;
  overtakeAvailable: boolean;
  overtakeOn: boolean;
  overtakeAvailableInM: number;
  wrongWay: boolean;
}

/** Every decoded packet, told apart by `type`. */
export type Packet =
  | { type: "motion"; header: PacketHeader; data: CarMotion[] }
  | { type: "session"; header: PacketHeader; data: Session }
  | { type: "lapData"; header: PacketHeader; data: LapDataPacket }
  | { type: "event"; header: PacketHeader; data: RaceEvent }
  | { type: "participants"; header: PacketHeader; data: ParticipantsPacket }
  | { type: "carSetups"; header: PacketHeader; data: CarSetupsPacket }
  | { type: "carTelemetry"; header: PacketHeader; data: CarTelemetryPacket }
  | { type: "finalClassification"; header: PacketHeader; data: ClassifiedCar[] }
  | { type: "lobbyInfo"; header: PacketHeader; data: LobbyPlayer[] }
  | { type: "carDamage"; header: PacketHeader; data: CarDamage[] }
  | { type: "sessionHistory"; header: PacketHeader; data: SessionHistory }
  | { type: "tyreSets"; header: PacketHeader; data: TyreSetsPacket }
  | { type: "timeTrial"; header: PacketHeader; data: TimeTrialPacket }
  | { type: "lapPositions"; header: PacketHeader; data: LapPositionsPacket }
  | { type: "carTelemetry2"; header: PacketHeader; data: CarTelemetry2[] };

export type PacketType = Packet["type"];

/** Why a packet wasn't decoded. */
export type SkipReason = "too-short" | "unsupported-format" | "unsupported-packet" | "wrong-size";

export type ParseResult = { ok: true; packet: Packet } | { ok: false; reason: SkipReason; header: PacketHeader | null };

/** The decoded data of one packet type, e.g. `PacketData<"session">` is `Session`. */
export type PacketData<T extends PacketType> = Extract<Packet, { type: T }>["data"];
