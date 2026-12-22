import { create } from "zustand";
import type { Geometry, Snapshot, DualSnapshot, WorldName, Decision } from "../types/sim";
export const useSim = create<{
  geo?: Geometry; dual?: DualSnapshot; decisions:Decision[];
  s?: Snapshot;
  live: boolean;
  error: string;
  connectionError: string;
}>()(() => ({ live: false, error: "", connectionError: "", decisions:[] }));
export const frames: {
  previous?: Snapshot;
  current?: Snapshot;
  time: number;
  stepped: boolean;
  transition?: { durationMs: number; reset: boolean };
} = { time: 0, stepped: false };
const fixedFrames:typeof frames={time:0,stepped:false};
export const frameFor=(name?:WorldName)=>name==="fixed"?fixedFrames:frames;
let socket: WebSocket | undefined;
export function command(type: string, value?: unknown) {
  if (socket?.readyState === WebSocket.OPEN)
    socket.send(JSON.stringify({ type, value }));
}
export function connect() {
  let stopped = false,
    timer = 0,
    snapshotTimer = 0;
  let connection: WebSocket | undefined;
  async function open() {
    try {
      const healthResponse = await fetch("/api/health", {
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      });
      if (!healthResponse.ok) throw Error();
      const health = await healthResponse.json();
      if (stopped) return;
      if (!health.connected) {
        retry(health.error || "SUMO is starting. Waiting for the simulation.");
        return;
      }
      const r = await fetch("/api/network", {
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) {
        retry("Unable to load the SUMO road network.");
        return;
      }
      const geo: Geometry = await r.json();
      if (stopped) return;
      useSim.setState({ geo });
      const ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/ws/sim",
      );
      connection = socket = ws;
      snapshotTimer = window.setTimeout(() => ws.close(), 10000);
      ws.onmessage = (e) => {
        if (stopped || connection !== ws) return;
        clearTimeout(snapshotTimer);
        const dual: DualSnapshot = JSON.parse(e.data);
        if(!dual.fixed || !dual.dynamic) { useSim.setState({error:"This viewer needs the Module 2 dual engine."}); return; }
        const prev=useSim.getState();
        const reset=prev.dual?.generation!==dual.generation || dual.tick<(prev.dual?.tick??0);
        const now = performance.now();
        for(const name of ["fixed","dynamic"] as const) {
          const f=frameFor(name), next=dual[name];
          if(reset || !prev.live || next.tick!==f.current?.tick) {
            f.previous=prev.live && !reset && next.tick===(f.current?.tick??-2)+1 ? f.current : next;
            f.time = now;
            f.stepped = !next.control.playing;
            const speed = next.control.speed > 0 ? next.control.speed : 1;
            f.transition = { durationMs: 1000 / speed, reset: reset || !prev.live };
          }
          f.current=next;
        }
        const decisions=reset ? [] : prev.decisions;
        const fresh=dual.newDecisions.filter(e=>!decisions.slice(-15).some(old=>old.id===e.id));
        useSim.setState({s:dual.dynamic,dual,decisions:[...decisions,...fresh].slice(-500),live:true,connectionError:'',error:dual.commandError||""});
      };
      ws.onerror = () => ws.close();
      ws.onclose = () => {
        if (connection !== ws || stopped) return;
        clearTimeout(snapshotTimer);
        connection = undefined;
        if (socket === ws) socket = undefined;
        retry("Simulation connection lost. Reconnecting…");
      };
    } catch {
      retry("SUMO backend unavailable. Run npm run dev from the project root.");
    }
  }
  function retry(connectionError: string) {
    if (stopped) return;
    useSim.setState({ live: false, connectionError });
    timer = window.setTimeout(open, 1800);
  }
  fetch("/network_geometry.json")
    .then((r) => r.json())
    .then((geo) => {
      if (!stopped && !useSim.getState().geo) useSim.setState({ geo });
    })
    .catch(() => {});
  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearTimeout(snapshotTimer);
    connection?.close();
    if (socket === connection) socket = undefined;
  };
}
