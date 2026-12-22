import { create } from "zustand";
import type { Geometry, Snapshot, DualSnapshot, WorldName, Decision } from "../types/sim";
export const useSim = create<{
  geo?: Geometry; dual?: DualSnapshot; decisions:Decision[];
  s?: Snapshot;
  live: boolean;
  error: string;
}>()(() => ({ live: false, error: "", decisions:[] }));
export const frames: {
  previous?: Snapshot;
  current?: Snapshot;
  time: number;
  stepped: boolean;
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
        const dual: DualSnapshot = JSON.parse(e.data);
        if(!dual.fixed || !dual.dynamic) { useSim.setState({error:"This viewer needs the Module 2 dual engine."}); return; }
        const prev=useSim.getState();
        const reset=prev.dual?.generation!==dual.generation || dual.tick<(prev.dual?.tick??0);
        for(const name of ["fixed","dynamic"] as const) {
          const f=frameFor(name), next=dual[name];
          if(reset || next.tick!==f.current?.tick) {
            f.previous=!reset && next.tick===(f.current?.tick??-2)+1 ? f.current : next;
            f.time=performance.now(); f.stepped=!next.control.playing;
          }
          f.current=next;
        }
        const decisions=reset ? [] : prev.decisions;
        const fresh=dual.newDecisions.filter(e=>!decisions.slice(-15).some(old=>old.id===e.id));
        useSim.setState({s:dual.dynamic,dual,decisions:[...decisions,...fresh].slice(-500),live:true,error:dual.commandError||""});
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
