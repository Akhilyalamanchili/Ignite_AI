"""Versioned inference-only state dicts and resumable training checkpoints."""
from pathlib import Path
import torch
from .networks import GraphMAPPO
from .observations import SCHEMA_VERSION

DEFAULT_CHECKPOINT=Path(__file__).resolve().parents[2]/"models"/"graph_mappo.pt"

def load_model(path=DEFAULT_CHECKPOINT,device="cpu"):
    data=torch.load(path,map_location=device,weights_only=True)
    if data.get("schema") not in (1,SCHEMA_VERSION):
        raise ValueError("Checkpoint and traffic feature schema differ")
    model=GraphMAPPO(prior=data.get("prior",0.),graph_enabled=data.get("graph_enabled",True),head_of_line=data.get("head_of_line",False),learned_transitions=data.get("learned_transitions",False))
    model.load_state_dict(data["model"])
    return model.to(device).eval(),data

def save_checkpoint(path,model,optimizer,**metadata):
    path=Path(path)
    path.parent.mkdir(parents=True,exist_ok=True)
    temporary=path.with_suffix(".tmp")
    torch.save(dict(schema=SCHEMA_VERSION,prior=model.prior,graph_enabled=model.graph_enabled,head_of_line=model.head_of_line,learned_transitions=model.learned_transitions,model=model.state_dict(),optimizer=optimizer.state_dict(),**metadata),temporary)
    temporary.replace(path)
