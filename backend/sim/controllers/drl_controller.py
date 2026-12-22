"""Optional scalar Q function per candidate phase, behind the same interlocks."""
from pathlib import Path
import logging
from .dynamic import DynamicAdaptiveController

CHECKPOINT=Path(__file__).resolve().parents[3]/"models/dqn_flowsense.pt"
FEATURES=24

def features(state,links,current,candidate,elapsed,cfg,tls):
    ids=sorted({link["fromLane"] for link in links})
    vector=[]
    for key,cap in (("pcuQueue",25),("densityPcuPerKmPerOpenLane",150),("maxWait",90)):
        values=[min(1,(state["lanes"][i][key] or 0)/cap) for i in ids]
        vector+=(sorted(values,reverse=True)+[0]*4)[:4]
    vector += [float(current==i) for i in range(6)]
    vector += [elapsed/max(1,cfg["maxGreen"]),float(state.get("pedDemand",{}).get(tls,-1)>=0),
               float(candidate==current),min(1,len(ids)/6),
               max((state["corridors"].get(m["toLane"].rsplit("_",1)[0],0) for m in links),default=0),1.]
    return vector

class PyTorchDRLController(DynamicAdaptiveController):
    def __init__(self,geometry,checkpoint=CHECKPOINT):
        super().__init__(geometry)
        self.model=None
        self.enabled=False
        self.status_text="Optional plug-in — no checkpoint loaded"
        if Path(checkpoint).is_file():
            try:
                import torch
                model=torch.jit.load(str(checkpoint),map_location="cpu").eval()
                with torch.no_grad(): assert model(torch.zeros(1,FEATURES)).shape==(1,1)
                self.model=model
                self.status_text="Checkpoint loaded"
            except Exception as exc:
                logging.warning("Optional checkpoint unavailable: %s",exc)

    @property
    def available(self):
        return self.model is not None

    def choose(self,tls,state,cfg,elapsed,ped):
        choice=super().choose(tls,state,cfg,elapsed,ped)
        if not self.enabled or self.model is None or elapsed<cfg["minGreen"] or (choice and choice[2] not in ("SWITCH","SPILLBACK_HOLD")):
            return choice
        import torch
        cur=self.fsm[tls]["current"]
        vectors=[features(state,links,cur,i,elapsed,cfg,tls) for i,links in enumerate(self.movements[tls])]
        with torch.no_grad(): values=self.model(torch.tensor(vectors,dtype=torch.float32)).flatten()
        best=int(values.argmax())
        return (best,False,"SWITCH") if best!=cur and values[best]-values[cur]>cfg["switchMargin"] else None

