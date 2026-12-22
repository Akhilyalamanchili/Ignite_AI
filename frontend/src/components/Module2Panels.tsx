import { useEffect, useRef, useState } from "react";
import { command, useSim } from "../store/useSimStore";
import type { DualSnapshot } from "../types/sim";

export function Decisions() {
  const entries = useSim((s) => s.decisions);
  const list = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  useEffect(() => {
    if (followLatest.current && list.current) {
      list.current.scrollTop = list.current.scrollHeight;
    }
  }, [entries]);
  return (
    <>
      <h4>Controller decisions</h4>
      <div
        ref={list}
        className="decisionFeed"
        onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
          followLatest.current = scrollHeight - scrollTop - clientHeight <= 8;
        }}
      >
        {entries.length === 0 && <p>Waiting for a controller decision.</p>}
        {entries.map((e) => (
          <article key={e.id}>
            <small>#{e.tick} · {e.tlsId}</small>
            <b className={"eventChip " + e.eventType}>{e.eventType.replaceAll("_", " ")}</b>
            <p>{e.topReason}</p>
          </article>
        ))}
      </div>
    </>
  );
}

type Slider = [key: string, label: string, min: number, max: number, step: number];

const coreControls: Slider[] = [
  ["minGreen", "Minimum green (s)", 1, 60, 1],
  ["maxGreen", "Maximum green (s)", 10, 180, 1],
  ["pedMaxWait", "Maximum pedestrian wait (s)", 5, 120, 1],
];
const demandTerms = [
  ["w1", "Queue", "#387c74"],
  ["w2", "Density", "#75a891"],
  ["w3", "Longest wait", "#ce9657"],
  ["w4", "Incoming platoon", "#7396b5"],
  ["w5", "Spillback penalty", "#d95f4b"],
];
const advancedControls: Slider[] = [
  ...demandTerms.map(([key, label]): Slider => [key, label, 0, 1, .01]),
  ["amberDuration", "Amber (s)", 3, 15, 1],
  ["allRedDuration", "All red (s)", 2, 15, 1],
  ["switchMargin", "Switch margin", 0, 1, .01],
];

export function Algorithm({ dual, tls }: { dual: DualSnapshot; tls: string }) {
  const { config, mix } = dual.dynamic.control;
  const signal = dual.dynamic.signals[tls];
  const scores = dual.scores[tls] ?? [];
  const currentDemand = scores[(signal?.phaseIndex ?? 1) - 1]?.D ?? 0;
  const threshold = currentDemand + config.switchMargin;
  const capacityMode = dual.activeController === "mappo" || dual.activeController === "pressure";
  const pressureScale = Math.max(1, ...scores.map(score => Math.abs(score.D)));

  function slider([key, label, min, max, step]: Slider) {
    return (
      <label key={key} className="slider">
        {label}
        <input
          type="range"
          min={key === "maxGreen" ? config.minGreen : min}
          max={key === "minGreen" ? config.maxGreen : max}
          step={step}
          value={config[key]}
          onChange={(e) => command("UPDATE_ALGO_CONFIG", { [key]: Number(e.target.value) })}
        />
        <b>{config[key]}</b>
      </label>
    );
  }

  return (
    <>
      <h4>{capacityMode ? "Capacity-aware phase pressure" : "Phase demand"} · {tls}</h4>
      {signal && <p>P{signal.phaseIndex} · {signal.phase} · {signal.elapsed}s elapsed</p>}
      <div className="scoreLegend">{capacityMode ? "Pressure score · receiving capacity mask" : "Queue · Density · Wait · Platoon · Spillback (−)"}</div>
      {scores.map((score, i) => (
        <div className="scoreRow" key={i}>
          <b>P{i + 1} {signal?.phaseIndex === i + 1 && signal.phase === "GREEN" ? "●" : ""}</b>
          <div className="scoreTrack">
            {capacityMode ? <i title={score.safe === false ? "No receiving space" : "Capacity-adjusted pressure"} style={{ width: Math.abs(score.D) / pressureScale * 100 + "%", background: score.safe === false ? "#777" : score.D >= 0 ? "#387c74" : "#d95f4b" }} /> : demandTerms.map(([key, label, color], k) => {
              const value = score.terms[k] ?? 0;
              return (
                <i
                  key={key}
                  title={label + " " + value.toFixed(2)}
                  style={{ width: 100 * value * config[key] + "%", background: color }}
                />
              );
            })}
            {!capacityMode && <mark
              title={"Switch threshold " + threshold.toFixed(2)}
              style={{ left: Math.min(100, Math.max(0, threshold * 100)) + "%" }}
            />}
          </div>
          <strong>{score.D.toFixed(2)}</strong>
        </div>
      ))}
      <h4>Adaptive controller</h4>
      <select
        aria-label="Controller"
        value={dual.activeController}
        onChange={(e) => command("SET_ACTIVE_CONTROLLER", e.target.value)}
      >
        <option value="dynamic">Dynamic adaptive</option>
        <option value="pressure">Capacity-aware max pressure</option>
        <option value="mappo" disabled={!dual.mappoAvailable}>
          {dual.mappoAvailable ? "Graph MAPPO · trained" : "Graph MAPPO · no checkpoint"}
        </option>
        <option value="drl" disabled={!dual.drlAvailable}>
          {dual.drlAvailable ? "PyTorch DRL" : "PyTorch DRL · no checkpoint"}
        </option>
      </select>
      <small>Changing to a different phase inventory starts a new paired run.</small>
      {dual.aiDecisions && Object.entries(dual.aiDecisions).map(([junction, decision]) => (
        <p key={junction}>
          <b>{junction}</b> · {decision.reason.replaceAll("_", " ")}
          {decision.selectedPhase ? ` · P${decision.selectedPhase}` : ""}
          {decision.downstreamBlocked ? " · Receiving capacity unavailable" : ` · ${decision.safePhases.length} feasible phases`}
        </p>
      ))}
      <p>Road occupancy {dual.dynamic.stats.networkOccupancy?.toFixed(1) ?? "0"}% · Emergency wait {dual.dynamic.stats.avgEmergencyWaitSec?.toFixed(1) ?? "0"}s</p>
      {coreControls.map(slider)}
      <details>
        <summary>Advanced</summary>
        {advancedControls.filter(([key]) => !capacityMode || key === "amberDuration" || key === "allRedDuration").map(slider)}
        <h4>Vehicle mix <small>relative weights</small></h4>
        {Object.entries(mix).map(([id, value]) => (
          <label key={id} className="slider">
            {id}
            <input
              type="range"
              min="0"
              max="100"
              value={value}
              onChange={(e) => command("SET_MIX", { [id]: Number(e.target.value) })}
            />
            <b>{value}</b>
          </label>
        ))}
      </details>
    </>
  );
}

export function DataPanel({dual}:{dual:DualSnapshot}){
  const [text,setText]=useState(""),[msg,setMsg]=useState(""),[busy,setBusy]=useState(false),[seed,setSeed]=useState(String(dual.fixed.control.seed));
  async function load(sample=false){
    setBusy(true);
    try {
      let body=text;
      if(sample){const res=await fetch("/api/arrivals/sample"); if(!res.ok)throw Error("Sample unavailable"); body=await res.text();setText(body)}
      const res=await fetch("/api/arrivals/upload",{method:"POST",body});
      const data=await res.json();
      if(!res.ok)throw Error(Array.isArray(data.detail)?data.detail.slice(0,8).map((e:{row:number;field:string;reason:string})=>"Row "+e.row+" · "+e.field+" · "+e.reason).join("\n"):String(data.detail));
      setMsg(data.rows+" scheduled arrivals. First replay tick "+data.startTick+".");
    }catch(e){setMsg(String(e))}finally{setBusy(false)}
  }
  return <><h4>Arrival source · {dual.dataSource}</h4>
    <button disabled={busy} onClick={async()=>{try{const r=await fetch("/api/arrivals/clear",{method:"POST"});setMsg(r.ok?"Live demand resumed.":"Unable to clear schedule.")}catch(e){setMsg(String(e))}}}>Use live sliders</button>
    <p>Upload CSV or JSON. Schedule tick 0 starts on the next simulation step.</p>
    <textarea aria-label="Paste or drop arrival schedule" placeholder="Paste CSV or JSON, or drop a file" value={text} onChange={e=>setText(e.target.value)} onDragOver={e=>e.preventDefault()} onDrop={async e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f)setText(await f.text())}}/>
    <input aria-label="Choose arrival file" type="file" accept=".csv,.json" onChange={async e=>{const f=e.target.files?.[0];if(f)setText(await f.text())}}/>
    <div className="wrap"><button disabled={busy||!text} onClick={()=>load()}>Apply dataset</button><button disabled={busy} onClick={()=>load(true)}>Load sample rush-hour dataset</button></div><p role="status" style={{whiteSpace:"pre-line"}}>{msg}</p>
    <label>Simulation seed <input type="number" min={0} max={2147483647} value={seed} onChange={e=>setSeed(e.target.value)}/></label> <button onClick={()=>command("RESET",Number(seed))}>Reset both</button>
    <p>Native SUMO windows</p><code>python -m backend.app --gui both</code><p>History buffer active · Ready for M3 evaluation and reports</p></>
}

