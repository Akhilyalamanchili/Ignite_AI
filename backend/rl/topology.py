"""Build isolated four-arm grid networks using the FlowSense SUMO generator."""
from pathlib import Path
from backend.sumo_net import build_network
from backend.sim.config import NET

def network_for(topology,root=Path("experiments/networks")):
    if topology=="corridor":
        return NET
    size=int(topology)
    if size<1:
        raise ValueError("Grid side must be positive")
    path=(root/f"grid{size}").resolve()
    if all((path/f).exists() for f in ("network_geometry.json","network.net.xml","types.rou.xml")):
        return path
    points={}
    pairs=[]
    def name(x,y):
        return f"J{y*size+x+1}"
    for y in range(size):
        for x in range(size):
            j=name(x,y)
            points[j]=(130*x,130*y)
            for dx,dy,side in ((1,0,"E"),(-1,0,"W"),(0,1,"N"),(0,-1,"S")):
                u,v=x+dx,y+dy
                if 0<=u<size and 0<=v<size:
                    if dx>0 or dy>0:
                        pairs.append((j,name(u,v)))
                else:
                    boundary=side+j[1:]
                    points[boundary]=(130*x+82*dx,130*y+82*dy)
                    pairs.append((j,boundary))
    path.mkdir(parents=True,exist_ok=True)
    old=build_network.NET,build_network.POINTS,build_network.PAIRS
    try:
        build_network.NET,build_network.POINTS,build_network.PAIRS=path,points,pairs
        build_network.build()
    finally:
        build_network.NET,build_network.POINTS,build_network.PAIRS=old
    return path
