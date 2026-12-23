"""Parameter-shared phase scorer, edge attention and centralized value."""
import math
import torch
from torch import nn

def tensor_observation(obs,device):
    return {key:torch.as_tensor(value,device=device) for key,value in obs.items()}

class GraphAttention(nn.Module):
    def __init__(self,width=128,heads=4):
        super().__init__()
        self.heads=heads
        self.dim=width//heads
        self.q=nn.Linear(width,width)
        self.k=nn.Linear(width,width)
        self.v=nn.Linear(width,width)
        self.edge=nn.Linear(8,heads)
        self.out=nn.Linear(width,width)
        self.norm=nn.LayerNorm(width)

    def forward(self,x,edges,adjacency):
        n=x.shape[-2]
        def split(value):
            return value.reshape(*value.shape[:-1],self.heads,self.dim).transpose(-3,-2)
        q,k,v=split(self.q(x)),split(self.k(x)),split(self.v(x))
        logits=q@k.transpose(-1,-2)/math.sqrt(self.dim)
        logits=logits+self.edge(edges).movedim(-1,-3)
        weights=logits.masked_fill(~adjacency.unsqueeze(-3),-1e9).softmax(-1)
        y=(weights@v).transpose(-3,-2).reshape(*x.shape)
        return self.norm(x+self.out(y))

class GraphMAPPO(nn.Module):
    def __init__(self,hidden=128,prior=0.,graph_enabled=True,head_of_line=False,learned_transitions=False):
        super().__init__()
        self.hidden=hidden
        self.prior=prior
        self.graph_enabled=graph_enabled
        self.head_of_line=head_of_line
        self.learned_transitions=learned_transitions
        self.movement=nn.Sequential(nn.Linear(25,64),nn.SiLU(),nn.Linear(64,hidden),nn.SiLU())
        self.phase=nn.Sequential(nn.Linear(hidden+8,hidden),nn.SiLU())
        self.temporal=nn.GRU(10,hidden,batch_first=True)
        self.node=nn.Sequential(nn.Linear(hidden*2+10,hidden),nn.SiLU())
        self.graph=nn.ModuleList([GraphAttention(hidden),GraphAttention(hidden)])
        self.actor=nn.Sequential(nn.Linear(hidden*2,hidden),nn.SiLU(),nn.Linear(hidden,1))
        self.critic=nn.Sequential(nn.Linear(hidden*2,hidden),nn.SiLU(),nn.Linear(hidden,1))

    def forward(self,obs):
        unbatched=obs["nodes"].ndim==2
        if unbatched:
            obs={k:v.unsqueeze(0) for k,v in obs.items()}
        b,n=obs["nodes"].shape[:2]
        m=self.movement(obs["moves"])
        mask=obs["move_mask"].unsqueeze(-1)
        m=(m*mask).sum(-2)/mask.sum(-2).clamp_min(1)
        p=self.phase(torch.cat([m,obs["phases"]],-1))
        pm=obs["phase_mask"].unsqueeze(-1)
        pooled=(p*pm).sum(-2)/pm.sum(-2).clamp_min(1)
        _,history=self.temporal(obs["history"].reshape(b*n,4,10))
        h=self.node(torch.cat([pooled,history[-1].reshape(b,n,self.hidden),obs["nodes"]],-1))
        # Each attention layer communicates only with incident neighbors.
        if self.graph_enabled:
            for layer in self.graph:
                h=layer(h,obs["edges"],obs["adjacency"])
        logits=self.actor(torch.cat([p,h.unsqueeze(-2).expand_as(p)],-1)).squeeze(-1)
        if self.prior:
            pressure=obs["phases"][...,4]
            scale=pressure.abs().amax(-1,keepdim=True).clamp_min(.05)
            # A capacity-aware prior reduces random phase thrashing. The
            # learned graph residual can still change the ordering.
            logits=logits+self.prior*(pressure/scale+.35*obs["phases"][...,0])
        logits=logits.masked_fill(~obs["phase_mask"],-1e9)
        value=self.critic(torch.cat([h.mean(-2),h.max(-2).values],-1)).squeeze(-1)
        return (logits[0],value[0]) if unbatched else (logits,value)
