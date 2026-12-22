import argparse
import asyncio
import os
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from .sim.config import NET
from .sim.dual_engine import DualWorker
from .sim.data_loader import parse, sample
from concurrent.futures import Future
from fastapi import Request, HTTPException
from fastapi.responses import PlainTextResponse
from .sumo_net.build_network import build

@asynccontextmanager
async def lifespan(app):
    if not (NET/"network_geometry.json").exists() or not (NET/"network.net.xml").exists():
        await asyncio.to_thread(build)
    worker=DualWorker(gui=os.environ.get("FLOWSENSE_GUI",""))
    app.state.worker=worker
    worker.start()
    try:
        yield
    finally:
        worker.stop_event.set()
        await asyncio.to_thread(worker.join)

app=FastAPI(lifespan=lifespan)

app.add_middleware(CORSMiddleware,allow_origins=["http://localhost:5173","http://127.0.0.1:5173"],allow_methods=["GET"],allow_headers=["*"])

@app.get("/api/health")
def health():
    w=app.state.worker
    connected=w.is_alive() and w.latest is not None
    snap=w.latest or {}
    return dict(version=w.version,connected=connected,mode="dual",fixedConnected=connected,dynamicConnected=connected,
                drlAvailable=snap.get("drlAvailable",False),mappoAvailable=snap.get("mappoAvailable",False),dataSource=snap.get("dataSource"),
                networkReady=(NET/"network_geometry.json").exists(),error=w.error)

@app.get("/api/history")
def history(since_tick:int=0):
    runner=app.state.worker.runner
    return [r for r in (list(runner.metrics_history) if runner else []) if r["tick"]>=since_tick]

@app.get("/api/arrivals/sample",response_class=PlainTextResponse)
def arrival_sample():
    return PlainTextResponse(sample(),media_type="text/csv")

async def submit(op,value=None):
    w=app.state.worker
    if not w.is_alive() or not w.runner: raise HTTPException(503,"SUMO is starting")
    ack=Future()
    w.commands.put_nowait(dict(type=op,value=value,_ack=ack))
    return await asyncio.wrap_future(ack)

@app.post("/api/arrivals/upload")
async def upload(request:Request):
    runner=app.state.worker.runner
    if not runner: raise HTTPException(503,"SUMO is starting")
    try: content=(await request.body()).decode("utf-8-sig")
    except UnicodeDecodeError: raise HTTPException(422,detail=[dict(row=0,field="file",reason="Expected UTF-8")])
    schedule,errors=parse(content,runner.catalog)
    if errors: raise HTTPException(422,detail=errors)
    tick=await submit("UPLOAD_ARRIVALS",schedule)
    return dict(rows=sum(map(len,schedule.values())),startTick=tick+1)

@app.post("/api/arrivals/clear")
async def clear():
    return dict(tick=await submit("CLEAR_ARRIVALS"))

@app.get("/api/network")
def geometry():
    return FileResponse(NET/"network_geometry.json",media_type="application/json")

@app.websocket("/ws/sim")
async def sim(ws:WebSocket):
    await ws.accept()
    w=app.state.worker
    async def send():
        last=None
        while w.is_alive():
            snap=w.latest
            if snap is not None and snap is not last:
                with w.commands.mutex:
                    pending=[m["type"] for m in w.commands.queue]
                await ws.send_json(dict(snap,pendingPerturbations=pending))
                last=snap
            await asyncio.sleep(.03)
        await ws.close(code=1011)
    async def receive():
        while True:
            msg=await ws.receive_json()
            if isinstance(msg,dict) and isinstance(msg.get("type"),str):
                if msg["type"]=="UPLOAD_ARRIVALS":
                    schedule,errors=parse(str(msg.get("value","")),w.runner.catalog)
                    if errors:
                        await ws.send_json(dict(w.latest,commandError=errors[0]["reason"]))
                        continue
                    msg["value"]=schedule
                while w.commands.full():
                    await asyncio.sleep(.03)
                w.commands.put_nowait({"type":msg["type"],"value":msg.get("value")})
    tasks=[asyncio.create_task(fn()) for fn in (send,receive)]
    try:
        await asyncio.wait(tasks,return_when=asyncio.FIRST_COMPLETED)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)

dist=NET.parents[1]/"frontend"/"dist"
if dist.is_dir():
    app.mount("/",StaticFiles(directory=dist,html=True),name="viewer")

if __name__=="__main__":
    import uvicorn
    parser=argparse.ArgumentParser()
    parser.add_argument("--gui",nargs="?",const="both",choices=["fixed","dynamic","both"])
    parser.add_argument("--port",type=int,default=8000)
    args=parser.parse_args()
    if args.gui:
        os.environ["FLOWSENSE_GUI"]=args.gui
    uvicorn.run(app,host="127.0.0.1",port=args.port)
