"""Generate the source network, compile it, then export geometry in SUMO metres."""
import json
import math
import subprocess
import sys
from pathlib import Path
import xml.etree.ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from backend.sim.config import NET, VEHICLES, binary

POINTS = {"J1": (-130, 0), "J2": (0, 0), "J3": (130, 0), "W": (-212, 0), "E": (212, 0), "NE": (60, 60)}
for i, x in enumerate((-130, 0, 130), 1):
    POINTS.update({f"N{i}": (x, 82), f"S{i}": (x, -82)})
PAIRS = [("W","J1"),("J1","J2"),("J2","J3"),("J3","E"),("NE","J2")]
PAIRS += [(f"{d}{i}", f"J{i}") for i in range(1,4) for d in "NS"]

def add(root, tag, **attrs):
    return ET.SubElement(root, tag, {k:str(v) for k,v in attrs.items()})

def save(root, file):
    ET.indent(root)
    ET.ElementTree(root).write(NET / file, encoding="utf-8", xml_declaration=True)

def shape(el):
    return [[float(n) for n in xy.split(",")] for xy in el.get("shape", "").split()]

def build():
    converter = binary("netconvert")
    nodes, edges, types, connections, routes = map(ET.Element, ("nodes","edges","types","connections","routes"))
    add(types,"type",id="urban",numLanes=2,width=3.2,speed=13.9,sidewalkWidth=2.8,disallow="pedestrian")
    for id,(x,y) in POINTS.items():
        add(nodes,"node",id=id,x=x,y=y,type="traffic_light" if id.startswith("J") else "priority")
    for a,b in PAIRS:
        for u,v in ((a,b),(b,a)):
            x,y=POINTS[u]; ex,ey=POINTS[v]
            length=math.hypot(ex-x,ey-y)
            ox,oy=-(ey-y)*.65/length,(ex-x)*.65/length
            add(edges,"edge",id=f"{u}-{v}",type="urban",shape=f"{x+ox},{y+oy} {ex+ox},{ey+oy}",**{"from":u,"to":v})
        for j in (a,b):
            if j.startswith("J"):
                add(connections,"crossing",node=j,edges=f"{a}-{b} {b}-{a}",width=3.5)
    for id,(_,vc,l,w,s,g,accel) in VEHICLES.items():
        add(routes,"vType",id=id,vClass=vc,length=l,width=w,maxSpeed=s,minGap=g,accel=accel,laneChangeModel="SL2015",lcSublane=1,tau=1.5,lcAssertive=.75,minGapLat=.35,latAlignment="left" if id in ("auto","motorcycle") else "center")
    add(routes,"vType",id="pedestrian",vClass="pedestrian",maxSpeed=1.2,speedFactor=1)
    add(routes,"vType",id="barricade",vClass="authority",length=1,width=2.8)
    for root, file in ((nodes,"roads.nod.xml"),(edges,"roads.edg.xml"),(types,"roads.typ.xml"),(connections,"roads.con.xml"),(routes,"types.rou.xml")):
        save(root,file)
    subprocess.run([converter,"-n","roads.nod.xml","-e","roads.edg.xml","-t","roads.typ.xml","-x","roads.con.xml","--lefthand","true","--junctions.internal-link-detail","8","--walkingareas","--offset.disable-normalization","true","--no-turnarounds","true","-o","network.net.xml"],cwd=NET,check=True)
    export()

def export():
    import sumolib
    net = sumolib.net.readNet(str(NET/"network.net.xml"),withInternal=True)
    root = ET.parse(NET/"network.net.xml").getroot()
    tls = ET.Element("additional")
    junctions = {}
    for logic in root.findall("tlLogic"):
        tls.append(logic)
        j = logic.get("id")
        junctions[j] = dict(id=j,center=POINTS[j],polygon=net.getNode(j).getShape(),links={},crossings=[],phases=[p.get("state") for p in logic.findall("phase")])
    for node in root.findall("junction"):
        if node.get("id") in junctions:
            junctions[node.get("id")]["foes"]={q.get("index"):[i for i,x in enumerate(reversed(q.get("foes"))) if x=="1"] for q in node.findall("request")}
    save(tls,"signals.tll.xml")
    for c in root.findall("connection[@tl]"):
        j = junctions[c.get("tl")]
        j["links"][c.get("linkIndex")] = dict(fromLane=c.get("from")+"_"+c.get("fromLane"),toLane=c.get("to")+"_"+c.get("toLane"),direction=c.get("dir"))
        if c.get("from").startswith(":"):
            j["crossings"].append(int(c.get("linkIndex")))
    lanes, crossings, walking, sidewalks = [],[],[],[]
    for edge in root.findall("edge"):
        for l in edge.findall("lane"):
            pts = shape(l)
            if edge.get("function") in ("crossing","walkingarea"):
                entry = dict(id=l.get("id"),edgeId=edge.get("id"),shape=pts,width=float(l.get("width",3.5)),length=float(l.get("length")),edges=edge.get("crossingEdges","").split())
                (crossings if edge.get("function")=="crossing" else walking).append(entry)
            elif edge.get("function") is None:
                dx,dy = (pts[-1][i]-pts[-2][i] for i in (0,1))
                length = math.hypot(dx,dy)
                ln=net.getLane(l.get("id"))
                item=dict(id=l.get("id"),edgeId=edge.get("id"),index=int(l.get("index")),shape=pts,width=ln.getWidth(),length=ln.getLength(),allowed=sorted(ln.getPermissions()),stopLine=pts[-1],tangent=[dx/length,dy/length],junction=edge.get("to"))
                (sidewalks if ln.allows("pedestrian") else lanes).append(item)
    def ribbon(item):
        (x,y),(u,v)=item["shape"][0],item["shape"][-1]
        dx,dy=item["tangent"]
        a,b=-dy*item["width"]/2,dx*item["width"]/2
        return [[x+a,y+b],[u+a,v+b],[u-a,v-b],[x-a,y-b]]
    for item in sidewalks:
        item["polygon"]=ribbon(item)
    def clearance(x,y):
        result=1000
        for a,b in PAIRS:
            u,v=POINTS[a]; m,n=POINTS[b]; dx,dy=m-u,n-v
            t=max(0,min(1,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy)))
            result=min(result,math.hypot(x-u-t*dx,y-v-t*dy))
        return result
    buildings=[[x,y] for x in range(-198,201,22) for y in (-66,-40,-23,24,46,68) if clearance(x,y)>19]
    trees=[[x,y] for x in range(-204,208,12) for y in range(-74,76,12) if 10.7<clearance(x,y)<17 and all(math.hypot(x-u,y-v)>11 for u,v in buildings)]
    medians=[]
    for a,b in PAIRS:
        x,y=POINTS[a]; ex,ey=POINTS[b]; length=math.hypot(ex-x,ey-y)
        dx,dy=(ex-x)/length,(ey-y)/length
        # Trim both ends to the measured stop lines on the innermost lanes.
        pair=[l for l in lanes if l["edgeId"] in (f"{a}-{b}",f"{b}-{a}") and l["index"]==2]
        intervals=[sorted((px-x)*dx+(py-y)*dy for px,py in (l["shape"][0],l["stopLine"])) for l in pair]
        start,end=max(v[0] for v in intervals)+2,min(v[-1] for v in intervals)-2
        medians.append(dict(shape=[[x+start*dx,y+start*dy],[x+end*dx,y+end*dy]],width=.9))
    gantries=[]
    for l in sidewalks:
        if l["junction"] in junctions:
            x,y=l["stopLine"]; dx,dy=l["tangent"]
            gantries.append(dict(junction=l["junction"],edgeId=l["edgeId"],x=x-2*dx-.55*dy,y=y-2*dy+.55*dx,tangent=[dx,dy]))
    refuges=[]
    for c in crossings:
        c["quad"]=[]
        a,b=c["shape"][0],c["shape"][-1]
        length=math.dist(a,b)
        ox,oy=-(b[1]-a[1])*c["width"]/(2*length),(b[0]-a[0])*c["width"]/(2*length)
        c["quad"]=[[a[0]+ox,a[1]+oy],[b[0]+ox,b[1]+oy],[b[0]-ox,b[1]-oy],[a[0]-ox,a[1]-oy]]
        refuges.extend([[p[0]+(p[0]-q[0])/length*.8,p[1]+(p[1]-q[1])/length*.8] for p,q in [(a,b),(b,a)]])
    out=dict(lanes=lanes,junctions=junctions,crossings=crossings,walkingAreas=walking,sidewalks=sidewalks,anchors=dict(buildings=buildings,trees=trees,medians=medians,refuges=refuges,gantries=gantries,buildingFootprints=[dict(center=p,width=10+i*7%6,depth=8+i*3%5) for i,p in enumerate(buildings)]),corridors=[l["edgeId"] for l in lanes if l["index"]==1 and l["edgeId"].startswith("J") and l["junction"].startswith("J")])
    (NET/"network_geometry.json").write_text(json.dumps(out,separators=(",",":")))
    print(f"Exported {len(lanes)} motor lanes and {len(crossings)} controlled crossings.")

if __name__=="__main__":
    build()
