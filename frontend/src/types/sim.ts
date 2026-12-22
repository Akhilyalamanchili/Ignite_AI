export type Point = [number, number];
export interface Lane {
  id: string;
  edgeId: string;
  shape: Point[];
  width: number;
  length: number;
  index: number;
  tangent: Point;
  stopLine: Point;
  junction: string;
}
export interface Junction {
  id: string;
  center: Point;
  polygon: Point[];
  crossings: number[];
  links: Record<
    string,
    { fromLane: string; toLane: string; direction: string }
  >;
}
export interface Geometry {
  lanes: Lane[];
  sidewalks: Lane[];
  walkingAreas: { shape: Point[] }[];
  junctions: Record<string, Junction>;
  crossings: { id: string; shape: Point[]; width: number; length: number }[];
  anchors: {
    buildings: Point[];
    trees: Point[];
    medians: { shape: Point[]; width: number }[];
    refuges: Point[];
    gantries: { x: number; y: number; tangent: Point }[];
  };
  corridors: string[];
}
export interface Pose {
  id: string;
  x: number;
  y: number;
  angle: number;
  speed: number;
  edgeId: string;
}
export interface Vehicle extends Pose {
  type: string;
  pcu: number;
  laneId: string;
  waitTime: number;
  isBraking: boolean;
  isNew: boolean;
  routeId: string;
  route?: string[];
  routeIndex?:number;
  destination?:string;
  acceleration?:number;
  length?:number;
  priority?:number;
}
export interface Metric {
  rawQueue: number;
  pcuQueue: number;
  activeCount: number;
  activePcu: number;
  densityPcuPerKmPerOpenLane: number | null;
  occupancy: number;
  maxWait: number;
  avgWait: number;
  isBlocked: boolean;
  effectiveOpenLanes: number;
}
export interface Snapshot {
  tick: number;
  vehicles: Vehicle[];
  pedestrians: Pose[];
  signals: Record<
    string,
    {
      stateStr: string;
      phase: string; phaseIndex?:number; elapsed:number;
      remaining: number;
      pedWalkActive: boolean;
    }
  >;
  lanes: Record<string, Metric>;
  approaches: Record<string, Metric>;
  corridors: Record<string, number>;
  blocks: Record<string, Pose>;
  stats: Record<string, number>;
  control: {
    playing: boolean;
    speed: number;
    seed: number;
    preset: string;
    volumes: Record<string, number>;
    mix: Record<string, number>;
    config: Record<string, number>;
  };
  commandError?: string;
}
export type WorldName = "fixed" | "dynamic";
export type Score = { D: number; terms: number[]; wait: number; queue: number; approaches: string[]; safe?:boolean; effective?:string };
export type Decision = { id: string; tick: number; tlsId: string; eventType: string; message: string; topReason: string; phaseFrom:number; phaseTo:number; scoresSnapshot:Score[] };
export interface DualSnapshot {
  tick:number; generation:number; fixed:Snapshot; dynamic:Snapshot;
  scores: Record<string,Score[]>; newDecisions: Decision[];
  deltas:Record<string,number|null>; activeController:string; drlAvailable:boolean; mappoAvailable?:boolean; aiDecisions?:Record<string,{safePhases:number[];reason:string;downstreamBlocked:boolean;selectedPhase?:number}>; dataSource:string; commandError?:string;
}
