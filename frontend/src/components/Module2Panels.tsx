import { useEffect, useRef, useState } from "react";
import { command, useSim } from "../store/useSimStore";
import type { DualSnapshot } from "../types/sim";

export function Decisions(){
  const entries=useSim(s=>s.decisions);
  const [tls,setTls]=useState("All"),[type,setType]=useState("All"),[scroll,setScroll]=useState(true);
  const list=useRef<HTMLDivElement>(null);
  const visible=entries.filter(e=>(tls==="All"||e.tlsId===tls)&&(type==="All"||e.eventType===type));
  useEffect(()=>{if(scroll&&list.current)list.current.scrollTop=list.current.scrollHeight},[entries,scroll,type,tls]);
  return <><h4>Controller decisions</h4><div className="m2filters"><select aria-label="Filter junction" value={tls} onChange={e=>setTls(e.target.value)}>{["All","J1","J2","J3"].map(x=><option key={x}>{x}</option>)}</select>
    <select aria-label="Filter event" value={type} onChange={e=>setType(e.target.value)}>{["All","SWITCH","EXTEND","MAX_GREEN","ANTI_STARVATION","PED_SERVE","SPILLBACK_HOLD","BLOCKAGE"].map(x=><option key={x}>{x}</option>)}</select></div>
    <label><input type="checkbox" checked={scroll} onChange={e=>setScroll(e.target.checked)}/> Follow latest</label>
    <div ref={list} className="decisionFeed">{visible.length===0&&<p>Waiting for a matching decision.</p>}{visible.map(e=><article key={e.id}><small>#{e.tick} · {e.tlsId}</small><b className={"eventChip "+e.eventType}>{e.eventType.replaceAll("_"," ")}</b><p>{e.topReason}</p></article>)}</div></>
}

const controls:[string,string,number,number,number][]=[
 ["minGreen","Minimum green (s)",1,60,1],["maxGreen","Maximum green (s)",10,180,1],["amberDuration","Amber (s)",3,15,1],["allRedDuration","All red (s)",2,15,1],["antiStarvationWait","Starvation threshold (s)",10,180,1],["pedMaxWait","Pedestrian threshold (s)",5,120,1],["switchMargin","Switch margin",0,1,.01],
 ...["Queue","Density","Longest wait","Incoming platoon","Spillback penalty"].map((label,i):[string,string,number,number,number]=>["w"+(i+1),label,0,1,.01])];
export function Algorithm({dual,tls}:{dual:DualSnapshot;tls:string}){
  const cfg=dual.dynamic.control.config,sig=dual.dynamic.signals[tls], scores=dual.scores[tls]||[];
  const current=scores[(sig.phaseIndex??1)-1]?.D??0;
  return <><h4>Phase demand · {tls}</h4><p>P{sig.phaseIndex} · {sig.phase} · {sig.elapsed}s elapsed</p>
    <progress max={cfg.maxGreen} value={sig.elapsed}/><p>Green window {cfg.minGreen}–{cfg.maxGreen}s · Switch above {(current+cfg.switchMargin).toFixed(2)}</p>
    <div className="scoreLegend">Queue · Density · Wait · Platoon · Spillback (−)</div>
    {scores.map((s,i)=><div className="scoreRow" key={i}><b>P{i+1} {sig.phaseIndex===i+1&&sig.phase==="GREEN"?"●":""}</b><div className="scoreTrack">{s.terms.map((v,k)=><i key={k} title={controls[7+k][1]+" "+v.toFixed(2)} style={{width:(100*v*cfg["w"+(k+1)])+"%",background:["#387c74","#75a891","#ce9657","#7396b5","#d95f4b"][k]}}/>)}<mark style={{left:Math.min(100,Math.max(0,(current+cfg.switchMargin)*100))+"%"}}/></div><strong>{s.D.toFixed(2)}</strong></div>)}
    <h4>Adaptive controller</h4><select aria-label="Controller" value={dual.activeController} onChange={e=>command("SET_ACTIVE_CONTROLLER",e.target.value)}><option value="dynamic">Dynamic adaptive</option><option value="drl" disabled={!dual.drlAvailable}>{dual.drlAvailable?"PyTorch DRL":"PyTorch DRL · no checkpoint"}</option></select>
    {controls.map(([k,label,min,max,step])=><label key={k} className="slider">{label}<input type="range" min={k==="maxGreen"?cfg.minGreen:min} max={k==="minGreen"?cfg.maxGreen:max} step={step} value={cfg[k]} onChange={e=>command("UPDATE_ALGO_CONFIG",{[k]:Number(e.target.value)})}/><b>{cfg[k]}</b></label>)}</>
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

