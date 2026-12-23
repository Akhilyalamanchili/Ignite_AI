"""Train FlowSense Graph MAPPO on real SUMO worlds with a staged curriculum."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import json
import multiprocessing as mp
from pathlib import Path
import random
import numpy as np
import torch
from backend.rl.networks import GraphMAPPO
from backend.rl.training import collect,optimize
from backend.rl.curriculum import STAGES,scenario_for
from backend.rl.topology import network_for
from backend.rl.checkpoints import save_checkpoint,load_model,DEFAULT_CHECKPOINT

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--episodes-per-stage",type=int,default=20)
    parser.add_argument("--duration",type=int,default=900)
    parser.add_argument("--workers",type=int,default=4)
    parser.add_argument("--epochs",type=int,default=5)
    parser.add_argument("--start-stage",type=int,default=0)
    parser.add_argument("--end-stage",type=int,default=len(STAGES)-1)
    parser.add_argument("--seed",type=int,default=42)
    parser.add_argument("--device",default="auto")
    parser.add_argument("--output",type=Path,default=DEFAULT_CHECKPOINT)
    parser.add_argument("--log",type=Path,default=Path("experiments/training.jsonl"))
    parser.add_argument("--resume",action="store_true")
    parser.add_argument("--pressure-prior",type=float,default=2.5)
    parser.add_argument("--no-graph",action="store_true")
    parser.add_argument("--learned-transitions",action="store_true",help="Learn among safe compatible target phases during mandatory transitions")
    parser.add_argument("--head-of-line",action="store_true",help="Account for queued turning vehicles blocking shared lanes")
    parser.add_argument("--density-tail-weight",type=float,default=0.,help="Fraction of density cost using the most congested 10 percent of lanes")
    parser.add_argument("--reward-weights",nargs=4,type=float,default=[.45,.35,.12,.08],metavar=("WAIT","DENSITY","FAIRNESS","SPILLBACK"))
    parser.add_argument("--initialize",type=Path,help="Start a new curriculum from compatible weights")
    parser.add_argument("--config",type=Path,help="JSON defaults; explicit CLI flags take precedence")
    preliminary,_=parser.parse_known_args()
    if preliminary.config:
        defaults=json.loads(preliminary.config.read_text())
        allowed={action.dest for action in parser._actions}-{"help","config"}
        if set(defaults)-allowed:
            parser.error("Unknown JSON configuration keys")
        for key in ("output","log","initialize"):
            if key in defaults and defaults[key] is not None:
                defaults[key]=Path(defaults[key])
        parser.set_defaults(**defaults)
    args=parser.parse_args()
    if min(args.episodes_per_stage,args.duration,args.workers,args.epochs)<1 or not 0<=args.start_stage<=args.end_stage<len(STAGES):
        parser.error("Invalid curriculum or training bounds")
    if not 0<=args.density_tail_weight<=1:
        parser.error("Density tail weight must be between 0 and 1")
    if not all(np.isfinite(v) and v>=0 for v in args.reward_weights) or sum(args.reward_weights)<=0:
        parser.error("Reward weights must be finite, nonnegative and have positive sum")
    args.reward_weights=tuple(float(w/sum(args.reward_weights)) for w in args.reward_weights)
    if args.resume and args.initialize:
        parser.error("Choose either resume or initialize")
    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)
    torch.set_num_threads(1)
    device="cuda" if args.device=="auto" and torch.cuda.is_available() else "cpu" if args.device=="auto" else args.device
    model=GraphMAPPO(prior=args.pressure_prior,graph_enabled=not args.no_graph,head_of_line=args.head_of_line,learned_transitions=args.learned_transitions).to(device)
    if args.initialize:
        pretrained,_=load_model(args.initialize,device)
        model.load_state_dict(pretrained.state_dict())
    optimizer=torch.optim.Adam(model.parameters(),lr=3e-4)
    start_stage,start_index,steps=args.start_stage,0,0
    if args.resume:
        model,data=load_model(args.output,device)
        optimizer=torch.optim.Adam(model.parameters(),lr=3e-4)
        optimizer.load_state_dict(data["optimizer"])
        start_stage=max(start_stage,data["stage"])
        start_index=data["episode"] if start_stage==data["stage"] else 0
        steps=data["steps"]
    # Build networks before starting isolated worker processes.
    for topology,_,_ in STAGES[:args.end_stage+1]:
        network_for(topology)
    args.log.parent.mkdir(parents=True,exist_ok=True)
    settings={k:str(v) if isinstance(v,Path) else v for k,v in vars(args).items()}
    args.log.with_suffix(".config.json").write_text(json.dumps(settings,indent=2))
    print(f"Training on {device}, workers={args.workers}",flush=True)
    with ProcessPoolExecutor(max_workers=args.workers,mp_context=mp.get_context("spawn")) as pool, args.log.open("a") as log:
        for stage in range(start_stage,args.end_stage+1):
            first=start_index if stage==start_stage else 0
            for index in range(first,args.episodes_per_stage,args.workers):
                batch=min(args.workers,args.episodes_per_stage-index)
                weights={k:v.detach().cpu() for k,v in model.state_dict().items()}
                imitation=stage==0 and index==0 and steps==0
                futures=[]
                for offset in range(batch):
                    topology,level,mixed=scenario_for(stage,index+offset)
                    seed=args.seed+stage*100000+index+offset
                    futures.append(pool.submit(collect,weights,topology,level,mixed,seed,args.duration,imitation,model.prior,model.graph_enabled,args.reward_weights,model.head_of_line,args.density_tail_weight,model.learned_transitions))
                rollouts=[f.result() for f in futures]
                model.train()
                metrics=optimize(model,optimizer,rollouts,device,args.epochs,imitation=imitation)
                steps+=batch*args.duration
                record=dict(stage=stage,episode=index+batch,simulated_seconds=steps,imitation=imitation,reward_weights=args.reward_weights,density_tail_weight=args.density_tail_weight,metrics=metrics,
                            rollouts=[dict(topology=r.topology,level=r.level,scenario=r.scenario,reward=r.reward,stats=r.stats) for r in rollouts])
                log.write(json.dumps(record)+"\n")
                log.flush()
                print(json.dumps(dict(stage=stage,episode=index+batch,simulated_seconds=steps,imitation=imitation,wait=round(np.mean([r.stats["avgWaitAll"] for r in rollouts]),2),**metrics)),flush=True)
                save_checkpoint(args.output,model,optimizer,stage=stage,episode=index+batch,steps=steps,seed=args.seed,reward_weights=args.reward_weights,density_tail_weight=args.density_tail_weight)
                save_checkpoint(args.output.with_name(f"{args.output.stem}_stage{stage}.pt"),model,optimizer,stage=stage,episode=index+batch,steps=steps,seed=args.seed,reward_weights=args.reward_weights,density_tail_weight=args.density_tail_weight)
if __name__=="__main__":
    main()
