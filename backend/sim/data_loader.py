import csv
import io
import json
from collections import defaultdict
from .config import PCU

FIELDS=("tick","intersection_id","approach","vehicle_type","turn_direction")

def route_catalog(world):
    catalog={}
    for edge,routes in world.spawn.routes.items():
        tls=edge.split("-")[-1]
        links=world.geometry["junctions"][tls]["links"].values()
        for route in sorted(set(routes)):
            path=world.conn.route.getEdges(route)
            index=path.index(edge)
            for link in links:
                if link["fromLane"].rsplit("_",1)[0]!=edge or link["toLane"].rsplit("_",1)[0]!=path[index+1]: continue
                name={"s":"straight","r":"right","l":"left"}.get(link["direction"].lower())
                if name: catalog.setdefault((tls,edge,name),route)
    return catalog

def parse(content,catalog):
    schedule=defaultdict(list)
    errors=[]
    try:
        text=content.lstrip("\ufeff").strip()
        if text.startswith(("[","{")):
            rows=json.loads(text)
            if not isinstance(rows,list): raise ValueError("Expected an array of rows")
        else:
            reader=csv.DictReader(io.StringIO(text))
            if set(reader.fieldnames or [])!=set(FIELDS): raise ValueError("Expected columns "+", ".join(FIELDS))
            rows=list(reader)
        if not rows: raise ValueError("Schedule is empty")
        for number,row in enumerate(rows,1):
            def error(field,reason): errors.append(dict(row=number,field=field,reason=reason))
            if not isinstance(row,dict) or set(row)!=set(FIELDS):
                error("row","Expected exactly "+", ".join(FIELDS)); continue
            tick,tls,edge,cls,turn=[row[f] for f in FIELDS]
            start=len(errors)
            if not str(tick).isascii() or not str(tick).isdecimal(): error("tick","Expected a nonnegative integer")
            if tls not in {key[0] for key in catalog}: error("intersection_id","Unknown junction")
            if not isinstance(cls,str) or cls not in PCU: error("vehicle_type","Unknown vehicle class")
            if not isinstance(edge,str) or not any(key[:2]==(tls,edge) for key in catalog):
                error("approach","Unknown incoming approach at this junction")
            elif not isinstance(turn,str) or (tls,edge,turn) not in catalog:
                error("turn_direction","No compiled route for this turn on the selected approach")
            if start==len(errors): schedule[int(tick)].append((cls,catalog[tls,edge,turn]))
    except (csv.Error,ValueError,TypeError) as exc:
        errors.append(dict(row=0,field="file",reason=str(exc)))
    return dict(schedule),errors

def sample():
    f=io.StringIO()
    writer=csv.writer(f)
    writer.writerow(FIELDS)
    for tick in range(180):
        if tick%2==0 or 45<=tick<125:
            writer.writerow((tick,"J1","W-J1",("auto","motorcycle","car","motorcycle")[tick%4],"straight"))
        if tick%7==0: writer.writerow((tick,"J3","E-J3","car","straight"))
        if tick in (58,63,68): writer.writerow((tick,"J1","W-J1","bus","straight"))
        if tick%19==0: writer.writerow((tick,"J2","N2-J2","van","straight"))
    return f.getvalue()

