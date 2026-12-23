"""Paired multi-seed controller evaluation and reproducible performance plots."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import csv
import json
import hashlib
from importlib.metadata import version
import multiprocessing as mp
from pathlib import Path
import numpy as np
from backend.rl.scenarios import LEVELS
from backend.rl.topology import network_for
from backend.rl.environment import TrafficEnv
from backend.sim.controllers.fixed import FixedController
from backend.sim.controllers.dynamic import DynamicAdaptiveController
from backend.sim.controllers.capacity import CapacityController

CONTROLLERS=("fixed","adaptive","density","queue","pressure","mappo","mappo_no_graph","pressure_head","mappo_previous")
METRICS=("avgWaitAll","meanOccupancy","meanQueue","maxWaitSec","p95WaitSec","totalTravelTimeSec","throughputVehPerMin","gridlockSeconds","avgEmergencyWaitSec","fairnessGapSec","pendingEntry","collisionVehicleEvents","recoverySeconds","hotspotMeanQueue","hotspotMeanWait","hotspotMeanPending")

def evaluate(controller,topology,level,seed,duration,checkpoint,previous_checkpoint=None):
    if controller=="fixed":
        factory=FixedController
    elif controller=="adaptive":
        factory=DynamicAdaptiveController
    elif controller in ("mappo","mappo_no_graph","mappo_previous"):
        import torch
        from backend.rl.checkpoints import load_model
        from backend.rl.controller import MAPPOController
        torch.set_num_threads(1)
        path=checkpoint
        if controller=="mappo_no_graph":
            path=Path(checkpoint).with_name("graph_mappo_no_graph.pt")
        elif controller=="mappo_previous":
            path=previous_checkpoint or Path(checkpoint).with_name("graph_mappo_before_area_training.pt")
        model,_=load_model(path)
        factory=lambda geometry:MAPPOController(geometry,model)
    elif controller=="pressure_head":
        factory=lambda geometry:CapacityController(geometry,mode="pressure",head_of_line=True)
    else:
        factory=lambda geometry:CapacityController(geometry,mode=controller)
    env=TrafficEnv(factory,topology,level,duration,True,randomize=True)
    occupancy=[]
    queue=[]
    gridlock=0
    recovery=None
    wait_by_direction={}
    focus_queue=[]
    focus_wait=0.
    focus_count=0
    focus_pending=[]
    try:
        env.reset(seed=seed)
        last_arrived=0
        origin_by_route={route:origin for origin,choices in env.scenario.routes.items() for route in choices}
        focus_origins=set(env.scenario.focus_origins)
        stalled=0
        for tick in range(1,duration+1):
            state,_,_=env.tick()
            stats=state["stats"]
            occupancy.append(stats["networkOccupancy"])
            queue.append(stats["activeQueueVeh"])
            if env.scenario.focus_roads:
                local=[state["approaches"][road] for road in env.scenario.focus_roads if road in state["approaches"]]
                focus_queue.append(sum(m["rawQueue"] for m in local))
                focus_wait+=sum(m["avgWait"]*m["activeCount"] for m in local)
                focus_count+=sum(m["activeCount"] for m in local)
                pending=[event for event in env.world.pending.values()
                         if origin_by_route.get(event.route_id) in focus_origins]
                focus_pending.append(len(pending))
                focus_wait+=sum(state["tick"]-event.spawn_tick+1 for event in pending)
                focus_count+=len(pending)
            progressed=stats["totalArrived"]>last_arrived
            last_arrived=stats["totalArrived"]
            severe=any(v>=.85 for v in state["corridors"].values())
            stalled=stalled+1 if severe and not progressed else 0
            if stalled>=30:
                gridlock+=30 if stalled==30 else 1
            for road,metrics in state["approaches"].items():
                if metrics["activeCount"]:
                    total,count=wait_by_direction.get(road,(0.,0))
                    wait_by_direction[road]=(total+metrics["avgWait"]*metrics["activeCount"],count+metrics["activeCount"])
            if level=="surge" and tick>=duration*.6 and recovery is None and len(queue)>=30:
                baseline=np.mean(queue[max(0,int(duration*.2)):max(1,int(duration*.3))])
                if np.mean(queue[-30:])<=max(1,baseline)*1.1:
                    recovery=tick-int(duration*.6)
        waits=[total/count for total,count in wait_by_direction.values()]
        stats=dict(env.world.state["stats"])
        return dict(controller=controller,topology=topology,level=level,seed=seed,duration=duration,
                    meanOccupancy=float(np.mean(occupancy)),meanQueue=float(np.mean(queue)),gridlockSeconds=gridlock,
                    fairnessGapSec=max(waits,default=0)-min(waits,default=0),recoverySeconds=recovery,
                    hotspotMeanQueue=float(np.mean(focus_queue)) if focus_queue else None,
                    hotspotMeanWait=focus_wait/focus_count if focus_count else None,
                    hotspotMeanPending=float(np.mean(focus_pending)) if focus_pending else None,
                    scenario=env.scenario.describe(),**stats)
    finally:
        env.close()

def summarize(rows,seed=123):
    rng=np.random.default_rng(seed)
    result=[]
    baseline="fixed" if any(r["controller"]=="fixed" for r in rows) else "mappo_previous"
    for topology,level in sorted({(r["topology"],r["level"]) for r in rows}):
        subset=[r for r in rows if r["topology"]==topology and r["level"]==level]
        for controller in sorted({r["controller"] for r in subset}):
            current={r["seed"]:r for r in subset if r["controller"]==controller}
            for metric in METRICS:
                pairs=[(r[metric],current[r["seed"]][metric]) for r in subset if r["controller"]==baseline and r["seed"] in current and r.get(metric) is not None and current[r["seed"]].get(metric) is not None]
                values=np.array([r[metric] for r in current.values() if r.get(metric) is not None],dtype=float)
                if not len(values):
                    continue
                means=values[rng.integers(0,len(values),(2000,len(values)))].mean(axis=1)
                ci=np.quantile(means,[.025,.975])
                improvement=None
                improvement_ci=None
                if pairs:
                    a,b=np.array(pairs).T
                    sign=1 if metric=="throughputVehPerMin" else -1
                    if a.mean()!=0:
                        improvement=100*sign*(b.mean()-a.mean())/a.mean()
                        indexes=rng.integers(0,len(a),(2000,len(a)))
                        am,bm=a[indexes].mean(1),b[indexes].mean(1)
                        valid=am!=0
                        improvement_ci=(np.quantile(100*sign*(bm[valid]-am[valid])/am[valid],[.025,.975]).tolist() if valid.any() else None)
                result.append(dict(topology=topology,level=level,controller=controller,baselineController=baseline,metric=metric,n=len(values),mean=float(values.mean()),ci95=ci.tolist(),improvementPct=None if improvement is None else float(improvement),improvementCI95=improvement_ci))
    return result

def plot(summary,out):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    for topology in {r["topology"] for r in summary}:
        levels=[level for level in LEVELS if any(r["topology"]==topology and r["level"]==level for r in summary)]
        def draw(ax,metric,label):
            for controller in CONTROLLERS:
                values={r["level"]:r for r in summary if r["topology"]==topology and r["controller"]==controller and r["metric"]==metric}
                if not values:
                    continue
                xs=[levels.index(l) for l in levels if l in values]
                ys=[values[l]["mean"] for l in levels if l in values]
                intervals=[values[l]["ci95"] for l in levels if l in values]
                title={"mappo":"Graph MAPPO","mappo_previous":"Previous MAPPO"}.get(controller,controller)
                ax.errorbar(xs,ys,yerr=[[max(0,y-a) for y,(a,b) in zip(ys,intervals)],[max(0,b-y) for y,(a,b) in zip(ys,intervals)]],label=title,marker="o",capsize=2)
            ax.set_xticks(range(len(levels)),[l.replace("_"," ") for l in levels],rotation=25,ha="right")
            ax.set_ylabel(label)
            ax.grid(alpha=.2)

        fig,axes=plt.subplots(2,2,figsize=(12,8))
        for ax,metric,label in zip(axes.flat,("avgWaitAll","meanOccupancy","throughputVehPerMin","p95WaitSec"),("Average wait (s)","Mean road occupancy (%)","Throughput (veh/min)","95th percentile wait (s)")):
            draw(ax,metric,label)
        axes[0,0].legend(fontsize=8)
        fig.tight_layout()
        fig.savefig(out/f"performance_{topology}.png",dpi=160)
        plt.close(fig)
        if any(r["topology"]==topology and r["metric"]=="hotspotMeanQueue" for r in summary):
            fig,axes=plt.subplots(1,3,figsize=(15,4.5))
            for ax,metric,label in zip(axes,("hotspotMeanQueue","hotspotMeanWait","hotspotMeanPending"),("Hotspot queue (vehicles)","Hotspot wait (s)","Hotspot pending arrivals")):
                draw(ax,metric,label)
            axes[0].legend(fontsize=8)
            fig.tight_layout()
            fig.savefig(out/f"hotspots_{topology}.png",dpi=160)
            plt.close(fig)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--controllers",nargs="+",choices=CONTROLLERS,default=["fixed","adaptive","density","queue","pressure","mappo"])
    parser.add_argument("--levels",nargs="+",choices=list(LEVELS),default=list(LEVELS))
    parser.add_argument("--topologies",nargs="+",default=["corridor"])
    parser.add_argument("--seeds",nargs="+",type=int,default=[101,102,103,104,105])
    parser.add_argument("--duration",type=int,default=900)
    parser.add_argument("--workers",type=int,default=4)
    parser.add_argument("--checkpoint",type=Path,default=Path("models/graph_mappo.pt"))
    parser.add_argument("--previous-checkpoint",type=Path,default=Path("models/graph_mappo_before_area_training.pt"))
    parser.add_argument("--output",type=Path,default=Path("experiments/evaluation"))
    args=parser.parse_args()
    args.output.mkdir(parents=True,exist_ok=True)
    checkpoints={}
    for name in ("mappo","mappo_no_graph","mappo_previous"):
        if name in args.controllers:
            path=args.checkpoint if name=="mappo" else args.previous_checkpoint if name=="mappo_previous" else args.checkpoint.with_name("graph_mappo_no_graph.pt")
            checkpoints[name]={"path":str(path),"sha256":hashlib.sha256(path.read_bytes()).hexdigest()}
    metadata=dict(settings={k:str(v) if isinstance(v,Path) else v for k,v in vars(args).items()},checkpoints=checkpoints,
                  versions={name:version(name) for name in ("eclipse-sumo","traci","numpy")})
    (args.output/"metadata.json").write_text(json.dumps(metadata,indent=2))
    for topology in args.topologies:
        network_for(topology)
    jobs=[(c,t,l,s,args.duration,args.checkpoint,args.previous_checkpoint) for t in args.topologies for l in args.levels for s in args.seeds for c in args.controllers]
    rows=[]
    with ProcessPoolExecutor(max_workers=args.workers,mp_context=mp.get_context("spawn")) as pool:
        from concurrent.futures import as_completed
        futures=[pool.submit(evaluate,*job) for job in jobs]
        for future in as_completed(futures):
            row=future.result()
            rows.append(row)
            print(f"{len(rows)}/{len(jobs)} {row['controller']} {row['level']} seed={row['seed']} wait={row['avgWaitAll']}",flush=True)
            (args.output/"runs.json").write_text(json.dumps(rows,indent=2))
    rows.sort(key=lambda r:(r["topology"],r["level"],r["seed"],r["controller"]))
    summary=summarize(rows)
    (args.output/"summary.json").write_text(json.dumps(summary,indent=2))
    with (args.output/"runs.csv").open("w") as file:
        writer=csv.DictWriter(file,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    plot(summary,args.output)
if __name__=="__main__":
    main()
