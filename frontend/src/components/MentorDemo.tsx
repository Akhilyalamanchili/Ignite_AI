import { useEffect, useRef, useState } from "react";
import replay from "../mentorReplay.json";
import type { Geometry } from "../types/sim";

type Frame = typeof replay.closed[number];
function Scenario({ title, frame, geo }: {title: string; frame: Frame; geo: Geometry}) {
  return <article><h3>{title}</h3>
    <svg viewBox="-220 -102 440 195" role="img" aria-label={title + ", " + frame.queue + " vehicles queued on the eastbound approach"}>
      {geo.lanes.map(l => <polyline key={l.id} points={l.shape.map(([x,y]) => x + "," + -y).join(" ")} fill="none" stroke="#57686a" strokeWidth={l.width}/>)}
      {Object.values(geo.junctions).map(j => <polygon key={j.id} points={j.polygon.map(([x,y]) => x + "," + -y).join(" ")} fill="#57686a"/>)}
      {frame.dots.map(([x,y],i) => <circle key={i} cx={x} cy={-y} r="1.85" fill="#fff3a0"/>)}
      {frame.barrier.map(([x,y]) => <g key={x} stroke="#c23915" strokeWidth="3"><path d={`M${x-4} ${-y-4}l8 8m-8 0l8 -8`}/></g>)}
      {Object.values(geo.junctions).map(j => <text key={j.id} x={j.center[0]+10} y={-j.center[1]-13} fontSize="10" fontWeight="bold">{j.id}</text>)}
    </svg>
    <dl>{[["Queued between J1 and J2", frame.queue + " vehicles"], ["Average stopped time per vehicle", frame.wait.toFixed(1) + " s"], ["Longest queue on any approach so far", frame.peak + " vehicles"]].map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  </article>
}

export function MentorDemo({geo, close}: {geo: Geometry; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0), [playing, setPlaying] = useState(true);
  const last = replay.open.length - 1;
  useEffect(() => {dialog.current?.showModal()}, []);
  useEffect(() => {
    if (!playing || index === last) return;
    const timer = setTimeout(() => setIndex(index + 1), 850);
    return () => clearTimeout(timer);
  }, [index, playing, last]);
  const delta = replay.closed[index].wait - replay.open[index].wait;
  return <dialog ref={dialog} className="mentor" aria-labelledby="mentor-title" onCancel={close}>
    <button className="mentorClose" onClick={close}>Back to live lab</button>
    <h2 id="mentor-title">What happens when one lane closes?</h2>
    <p>Morning commute scenario · Recorded SUMO replay · 3 minutes</p>
    <p>Follow traffic east from J1 toward J2. At 30 seconds, a barrier closes one lane before J2 in the second run. Yellow dots show vehicles. The red cross marks the barrier.</p>
    <div className="mentorPair"><Scenario title="All lanes open" frame={replay.open[index]} geo={geo}/><Scenario title={index < 6 ? "Closure scheduled at 0:30" : "One eastbound lane closed"} frame={replay.closed[index]} geo={geo}/></div>
    <div className="mentorPlayer"><button onClick={() => {if(index === last){setIndex(0);setPlaying(true)}else setPlaying(!playing)}}>{index === last ? "Replay" : playing ? "Pause replay" : "Play replay"}</button>
    <input aria-label="Replay time in five-second intervals" type="range" min="0" max={last} value={index} onChange={e => {setPlaying(false);setIndex(+e.target.value)}}/>
    <output>{Math.floor(index*5/60)}:{String(index*5%60).padStart(2,"0")}</output></div>
    <p><strong>{index < 6 ? "Both runs have all lanes open." : Math.abs(delta) < 0.05 ? "Average stopped time is equal in both runs." : `Vehicles in the closure run have spent ${Math.abs(delta).toFixed(1)} seconds ${delta > 0 ? "more" : "less"} stopped on average.`}</strong></p>
    <details><summary>Scenario assumptions and local observations</summary><p>Both runs use seed 42, the same requested trips and the same fixed signals. The west entry requests 14 vehicles/minute and the J1–J2 approach requests 8. Lane restrictions can prevent trips from entering. Wait includes vehicles already in the simulation and those that finished.</p><p>These are illustrative settings. To model a familiar junction in the live lab, count arrivals by approach and vehicle type for 10 minutes. Divide each approach count by 10 for vehicles/minute. Enter these rates, vehicle mix and measured signal durations in Controls.</p></details>
  </dialog>
}

