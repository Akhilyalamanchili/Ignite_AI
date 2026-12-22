"""Select a checkpoint using paired validation demand, emphasizing overload."""
import argparse
from concurrent.futures import ProcessPoolExecutor,as_completed
import json
import multiprocessing as mp
from pathlib import Path
import shutil
import numpy as np
from backend.scripts.evaluate_mappo import evaluate

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoints",nargs="+",type=Path)
    parser.add_argument("--seeds",nargs="+",type=int,default=[701,702,703])
    parser.add_argument("--levels",nargs="+",default=["high","extreme","overload","surge"])
    parser.add_argument("--duration",type=int,default=450)
    parser.add_argument("--workers",type=int,default=4)
    parser.add_argument("--output",type=Path,default=Path("models/graph_mappo.pt"))
    parser.add_argument("--report",type=Path,default=Path("experiments/selection.json"))
    args=parser.parse_args()
    rows=[]
    jobs={}
    with ProcessPoolExecutor(max_workers=args.workers,mp_context=mp.get_context("spawn")) as pool:
        for name in args.checkpoints:
            for level in args.levels:
                for seed in args.seeds:
                    jobs[pool.submit(evaluate,"mappo","corridor",level,seed,args.duration,name)]=str(name)
        for f in as_completed(jobs):
            row=f.result()
            row["checkpoint"]=jobs[f]
            rows.append(row)
            print(f"{len(rows)}/{len(jobs)} {jobs[f]} {row['level']} wait={row['avgWaitAll']}",flush=True)
    scores={}
    # Scale each metric to a common paired-demand reference (the candidates'
    # average); prioritize actual waiting and network occupancy. Retain
    # congestion recovery and collision events in selection.
    for candidate in map(str,args.checkpoints):
        costs=[]
        for row in rows:
            if row["checkpoint"]!=candidate:
                continue
            peers=[x for x in rows if x["level"]==row["level"] and x["seed"]==row["seed"]]
            def relative(metric):
                return row[metric]/max(1,float(np.mean([x[metric] for x in peers])))
            costs.append(.45*relative("avgWaitAll")+.35*relative("meanOccupancy")+.10*relative("p95WaitSec")+
                         .05*relative("gridlockSeconds")+.05*relative("avgEmergencyWaitSec")+.02*row["collisionVehicleEvents"])
        scores[candidate]=float(.8*np.mean(costs)+.2*np.mean(sorted(costs)[-max(1,len(costs)//4):]))
    winner=min(scores,key=scores.get)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    if Path(winner).resolve()!=args.output.resolve():
        tmp=args.output.with_suffix(".tmp")
        shutil.copyfile(winner,tmp)
        tmp.replace(args.output)
    args.report.parent.mkdir(parents=True,exist_ok=True)
    args.report.write_text(json.dumps(dict(winner=winner,scores=scores,validation_runs=rows),indent=2))
    print("Selected",winner,scores)
if __name__=="__main__":
    main()
