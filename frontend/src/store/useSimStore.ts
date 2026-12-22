import { create } from "zustand";
import type { Geometry, Snapshot } from "../types/sim";
export const useSim = create<{
  geo?: Geometry;
  s?: Snapshot;
  live: boolean;
  error: string;
  connectionError: string;
}>()(() => ({ live: false, error: "", connectionError: "" }));
export const frames: {
  previous?: Snapshot;
  current?: Snapshot;
  time: number;
  stepped: boolean;
} = { time: 0, stepped: false };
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
        const s: Snapshot = JSON.parse(e.data);
        const reconnecting = !useSim.getState().live;
        if (
          reconnecting ||
          s.tick !== frames.current?.tick ||
          s.control.seed !== frames.current?.control.seed
        ) {
          frames.previous =
            !reconnecting && s.tick === (frames.current?.tick ?? -2) + 1
              ? frames.current
              : s;
          frames.current = s;
          frames.time = performance.now();
          frames.stepped = !s.control.playing;
        }
        useSim.setState({ s, live: true, error: s.commandError || "", connectionError: "" });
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
