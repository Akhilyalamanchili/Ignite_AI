import { useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { View } from "@react-three/drei/web/View.js";
import { World, type ViewProps } from "./Diorama";
import { Schematic } from "./Schematic";
import type { DualSnapshot } from "../types/sim";

export function Compare({p,dual,flat}:{p:ViewProps;dual:DualSnapshot;flat:boolean}) {
  const root=useRef<HTMLDivElement>(null!);
  const left=useRef<HTMLDivElement>(null!), right=useRef<HTMLDivElement>(null!);
  const leftLabels=useRef<HTMLDivElement>(null!),rightLabels=useRef<HTMLDivElement>(null!);
  const [hover,setHover]=useState("");
  const interactions=(name:"fixed"|"dynamic")=>({
    inspect:(id:string)=>p.inspect(id,name), laneClick:(id:string)=>p.laneClick(id,name)
  });
  const gain=dual.deltas.waitReductionPct;
  return <div className="dualScene" ref={root}>
    {(["fixed","dynamic"] as const).map(name=>{
      const fixed=name==="fixed", stats=dual[name].stats;
      return <div className={"dualHalf "+name} key={name}>
        <div className="dualTrack" ref={fixed?left:right}>{flat&&<Schematic {...p} {...interactions(name)} s={dual[name]} worldName={name} sharedHover={hover} onHover={setHover}/>}</div>
        <div className="dualLabels" ref={fixed?leftLabels:rightLabels}/>
        {flat && hover && <div className="compareTip">{hover} · {dual[name].lanes[hover]?.rawQueue??0} queued</div>}
        <div className="worldKpi"><strong>{fixed?"Fixed baseline":"Dynamic adaptive"}</strong>
          <span>Wait <b>{stats.avgWaitAll.toFixed(1)} s</b></span><span>Flow <b>{stats.rollingVehPerMin}/min</b></span>
          <span>Peak queue <b>{stats.maxQueueOverall}</b></span><span>Ped wait <b>{stats.avgPedWaitSec.toFixed(1)} s</b></span>
          {!fixed && gain!=null && gain>0 && <em>−{gain.toFixed(0)}% wait</em>}
          {!fixed && (dual.deltas.throughputGainPct??0)>0 && <em>+{dual.deltas.throughputGainPct?.toFixed(0)}% flow</em>}
          {!fixed && (dual.deltas.maxQueueReductionPct??0)>0 && <em>−{dual.deltas.maxQueueReductionPct?.toFixed(0)}% peak queue</em>}
        </div>
      </div>
    })}
    {!flat&&<Canvas className="dualCanvas" eventSource={root} orthographic camera={{position:[64,188,245],zoom:2.8,near:.1,far:1600}} shadows dpr={[1,1.3]}>
      <View track={left} index={1}><World {...p} {...interactions("fixed")} s={dual.fixed} worldName="fixed" portal={leftLabels} surface={root.current} sharedHover={hover} onHover={setHover}/></View>
      <View track={right} index={2}><World {...p} {...interactions("dynamic")} s={dual.dynamic} worldName="dynamic" portal={rightLabels} passiveCamera sharedHover={hover} onHover={setHover}/></View>
    </Canvas>}
  </div>;
}

