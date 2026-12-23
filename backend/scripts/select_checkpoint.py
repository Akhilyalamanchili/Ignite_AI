"""Select a checkpoint using paired validation demand, emphasizing overload."""
import argparse
from concurrent.futures import ProcessPoolExecutor,as_completed
import json
import hashlib
import multiprocessing as mp
from pathlib import Path
import shutil
import numpy as np
from backend.scripts.evaluate_mappo import evaluate
from backend.rl.topology import network_for

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoints",nargs="+",type=Path)
    parser.add_argument("--seeds",nargs="+",type=int,default=[701,702,703])
    parser.add_argument("--levels",nargs="+",default=["high","extreme","overload","surge"])
    parser.add_argument("--topologies",nargs="+",default=["corridor"])
    parser.add_argument("--area-aware",action="store_true",help="Include localized queue and waiting in validation score")
    parser.add_argument("--duration",type=int,default=450)
    parser.add_argument("--workers",type=int,default=4)
    parser.add_argument("--output",type=Path,default=Path("models/graph_mappo.pt"))
    parser.add_argument("--report",type=Path,default=Path("experiments/selection.json"))
    parser.add_argument("--reuse-report",type=Path,help="Reuse matching validation rows for unchanged checkpoints")
    args=parser.parse_args()
    rows=[]
    jobs={}
    fingerprints={str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in args.checkpoints}
    requested={(str(p),t,l,s) for p in args.checkpoints for t in args.topologies for l in args.levels for s in args.seeds}
    completed=set()
    if args.reuse_report:
        prior=json.loads(args.reuse_report.read_text())
        for row in prior["validation_runs"]:
            key=(row["checkpoint"],row["topology"],row["level"],row["seed"])
            previous_hash=prior.get("checkpoint_hashes",{}).get(row["checkpoint"])
            if key in requested and row["duration"]==args.duration and key not in completed and (previous_hash is None or previous_hash==fingerprints[row["checkpoint"]]):
                rows.append(row)
                completed.add(key)
        print(f"Reusing {len(rows)} matched validation episodes",flush=True)
    for topology in args.topologies:
        network_for(topology)
    args.report.parent.mkdir(parents=True,exist_ok=True)
    partial=args.report.with_suffix(".partial.json")
    with ProcessPoolExecutor(max_workers=args.workers,mp_context=mp.get_context("spawn")) as pool:
        for name in args.checkpoints:
            for topology in args.topologies:
                for level in args.levels:
                    for seed in args.seeds:
                        if (str(name),topology,level,seed) not in completed:
                            jobs[pool.submit(evaluate,"mappo",topology,level,seed,args.duration,name)]=str(name)
        for f in as_completed(jobs):
            row=f.result()
            row["checkpoint"]=jobs[f]
            rows.append(row)
            partial.write_text(json.dumps(rows,indent=2))
            print(f"{len(rows)}/{len(requested)} {jobs[f]} {row['level']} wait={row['avgWaitAll']}",flush=True)
    scores={}
    # Scale each metric to a common paired-demand reference (the candidates'
    # average); prioritize actual waiting and network occupancy. Retain
    # congestion recovery and collision events in selection.
    for candidate in map(str,args.checkpoints):
        costs=[]
        for row in rows:
            if row["checkpoint"]!=candidate:
                continue
            peers=[x for x in rows if x["level"]==row["level"] and x["seed"]==row["seed"] and x["topology"]==row["topology"]]
            def relative(metric):
                return row[metric]/max(1,float(np.mean([x[metric] for x in peers])))
            if args.area_aware and all(x.get("hotspotMeanQueue") is not None and x.get("hotspotMeanWait") is not None for x in peers):
                cost=(.35*relative("avgWaitAll")+.25*relative("meanOccupancy")+
                      .10*relative("hotspotMeanQueue")+.10*relative("hotspotMeanWait")+
                      .10*relative("p95WaitSec")+.05*relative("gridlockSeconds")+
                      .05*relative("avgEmergencyWaitSec"))
            else:
                cost=(.45*relative("avgWaitAll")+.35*relative("meanOccupancy")+
                      .10*relative("p95WaitSec")+.05*relative("gridlockSeconds")+
                      .05*relative("avgEmergencyWaitSec"))
            costs.append(cost+.02*row["collisionVehicleEvents"])
        scores[candidate]=float(.8*np.mean(costs)+.2*np.mean(sorted(costs)[-max(1,len(costs)//4):]))
    winner=min(scores,key=scores.get)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    if Path(winner).resolve()!=args.output.resolve():
        tmp=args.output.with_suffix(".tmp")
        shutil.copyfile(winner,tmp)
        tmp.replace(args.output)
    args.report.parent.mkdir(parents=True,exist_ok=True)
    args.report.write_text(json.dumps(dict(winner=winner,scores=scores,area_aware=args.area_aware,checkpoint_hashes=fingerprints,validation_runs=rows),indent=2))
    partial.unlink(missing_ok=True)
    print("Selected",winner,scores)
if __name__=="__main__":
    main()
