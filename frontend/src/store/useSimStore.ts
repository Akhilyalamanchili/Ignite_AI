import { create } from "zustand";
import type { Geometry, Snapshot } from "../types/sim";
export const useSim = create<{
  geo?: Geometry;
  s?: Snapshot;
  live: boolean;
  error: string;
}>()(() => ({ live: false, error: "" }));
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
    timer = 0;
  async function open() {
    try {
      const r = await fetch("/api/network");
      if (!r.ok) throw Error();
      const geo: Geometry = await r.json();
      if (stopped) return;
      useSim.setState({ geo });
      socket = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/ws/sim",
      );
      socket.onmessage = (e) => {
        const s: Snapshot = JSON.parse(e.data);
        if (
          s.tick !== frames.current?.tick ||
          s.control.seed !== frames.current?.control.seed
        ) {
          frames.previous =
            s.tick === (frames.current?.tick ?? -2) + 1 ? frames.current : s;
          frames.current = s;
          frames.time = performance.now();
          frames.stepped = !s.control.playing;
        }
        useSim.setState({ s, live: true, error: s.commandError || "" });
      };
      socket.onclose = retry;
    } catch {
      retry();
    }
  }
  function retry() {
    if (stopped) return;
    useSim.setState({ live: false });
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
    socket?.close();
  };
}
