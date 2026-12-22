import argparse
import asyncio
import os
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from .sim.config import NET
from .sim.engine import Worker
from .sumo_net.build_network import build

@asynccontextmanager
async def lifespan(app):
    if not (NET/"network_geometry.json").exists() or not (NET/"network.net.xml").exists():
        await asyncio.to_thread(build)
    worker=Worker(gui=os.environ.get("FLOWSENSE_GUI")=="1")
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
    return dict(version=w.version,connected=w.is_alive() and w.latest is not None,networkReady=(NET/"network_geometry.json").exists(),error=w.error)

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
                await ws.send_json(snap)
                last=snap
            await asyncio.sleep(.03)
        await ws.close(code=1011)
    async def receive():
        while True:
            msg=await ws.receive_json()
            if isinstance(msg,dict) and isinstance(msg.get("type"),str):
                while w.commands.full():
                    await asyncio.sleep(.03)
                w.commands.put_nowait(msg)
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
    parser.add_argument("--gui",action="store_true")
    parser.add_argument("--port",type=int,default=8000)
    args=parser.parse_args()
    if args.gui:
        os.environ["FLOWSENSE_GUI"]="1"
    uvicorn.run(app,host="127.0.0.1",port=args.port)
