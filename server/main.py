import asyncio
import os
import re
import secrets
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from spotapi import AsyncClient, Player, Public

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
player = None
connection_status = "not configured"
lock = asyncio.Lock()
csrf = secrets.token_urlsafe(32)
URI = re.compile(r"spotify:track:[A-Za-z0-9]{22}")

def model(value):
    return value.to_dict() if value is not None and hasattr(value, "to_dict") else {}

def normalize(track):
    if not track:
        return None
    data = model(track)
    artists = data.get("artists") or {}
    if isinstance(artists, dict):
        artists = artists.get("items") or []
    names = [a.get("profile", {}).get("name") or a.get("name") for a in artists if isinstance(a, dict)]
    album = data.get("album_of_track") or {}
    cover = (album.get("cover_art") or {}).get("sources") or []
    image = next((a.get("url") for a in cover if isinstance(a, dict) and a.get("url")), None)
    duration = data.get("duration") or {}
    ms = duration.get("total_milliseconds", 0) if isinstance(duration, dict) else 0
    return {"uri": getattr(track, "uri", ""), "name": getattr(track, "name", None) or "Unknown track",
            "artist": getattr(track, "artist", None) or ", ".join(n for n in names if n) or "",
            "album": album.get("name", ""), "image": image,
            "duration": ms or getattr(track, "duration_ms", 0) or 0}

async def observe():
    global player, connection_status
    cookie = os.environ.get("SPOTIFY_COOKIE", "").strip()
    if not cookie:
        return
    while True:
        connection_status = "connecting"
        try:
            async with await AsyncClient.from_cookies(cookie) as client:
                p = Player(client)
                async with p.connect():
                    player = p
                    connection_status = "connected"
                    await p.wait_until_disconnected()
        except asyncio.CancelledError:
            raise
        except Exception:
            connection_status = "connection unavailable"
        finally:
            player = None
        await asyncio.sleep(15)

@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(observe())
    yield
    task.cancel()
    with suppress(asyncio.CancelledError):
        await task

app = FastAPI(title="Play Me", lifespan=lifespan, docs_url=None, redoc_url=None)

@app.middleware("http")
async def local_only(request: Request, call_next):
    # Single-user local service, never bind to a public interface.
    host = request.headers.get("host", "")
    if host not in {"127.0.0.1:8000", "localhost:8000", "127.0.0.1:5173", "localhost:5173"}:
        from fastapi.responses import JSONResponse
        return JSONResponse({"detail":"Local access only"}, status_code=403)
    origin = request.headers.get("origin")
    if origin and origin not in {"http://127.0.0.1:8000","http://localhost:8000","http://127.0.0.1:5173","http://localhost:5173"}:
        from fastapi.responses import JSONResponse
        return JSONResponse({"detail":"Invalid origin"}, status_code=403)
    response = await call_next(request)
    if request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "no-store"
    return response

@app.get("/api/status")
async def status():
    p = player
    s = p.state if p else None
    if not s:
        return {"connected":False, "status":connection_status, "csrf":csrf, "track":None, "queue":[]}
    t = normalize(s.track)
    if t:
        t["duration"] = getattr(s, "duration_ms", 0) or t["duration"]
        # Catalogue artwork is fetched separately; do not fetch it on every state poll.
    return {"connected":True,"status":"connected","csrf":csrf,"track":t,
            "position":getattr(s, "position_ms", 0),
            "playing":not bool(getattr(s,"is_paused",getattr(s,"paused",True))),
            "queue":[normalize(x) for x in s.next_tracks[:30]],
            "shuffle":bool(getattr(s,"shuffle",False)),
            "repeat":str(getattr(s,"repeat","off"))}

@app.get("/api/search")
async def search(q: str = Query(min_length=2, max_length=100)):
    try:
        result = await asyncio.wait_for(Public.search(q, limit=20), timeout=25)
        return {"tracks":[normalize(t) for t in result.tracks]}
    except Exception:
        raise HTTPException(502, "Catalogue unavailable. Try again later.")

@app.get("/api/artwork")
async def artwork(uri: str):
    if not URI.fullmatch(uri):
        raise HTTPException(400, "Invalid track")
    try:
        result = await asyncio.wait_for(Public.get_track(uri), timeout=15)
        return normalize(result)
    except Exception:
        raise HTTPException(502, "Track details unavailable")

class Command(BaseModel):
    action: str
    value: str | int | bool | None = None

@app.post("/api/command")
async def command(body: Command, request: Request):
    if not secrets.compare_digest(request.headers.get("x-play-me-token",""), csrf):
        raise HTTPException(403,"Invalid command token")
    p = player
    if not p or not p.state:
        raise HTTPException(409,"Open Spotify on an existing signed-in device and connect first.")
    action, val = body.action, body.value
    if action in {"play","queue"} and (not isinstance(val,str) or not URI.fullmatch(val)):
        raise HTTPException(400,"Invalid track URI")
    if action == "seek" and (type(val) is not int or not 0 <= val <= 86400000):
        raise HTTPException(400,"Invalid seek position")
    if action == "volume" and (type(val) is not int or not 0 <= val <= 100):
        raise HTTPException(400,"Invalid volume")
    if action == "shuffle" and type(val) is not bool:
        raise HTTPException(400,"Invalid shuffle")
    if action == "repeat" and val not in {"off","context","track"}:
        raise HTTPException(400,"Invalid repeat mode")
    methods = {"toggle":(p.toggle,()),"pause":(p.pause,()),"resume":(p.resume,()),
               "next":(p.next,()),"previous":(p.previous,()),"play":(p.play,(val,)),
               "queue":(p.add_to_queue,(val,)),"seek":(p.seek,(val,)),
               "volume":(p.volume,(val,)),"shuffle":(p.shuffle,(val,)),"repeat":(p.repeat,(val,))}
    if action not in methods:
        raise HTTPException(400,"Unknown command")
    async with lock:
        try:
            fn, args = methods[action]
            await asyncio.wait_for(fn(*args), timeout=15)
        except Exception:
            raise HTTPException(502,"Spotify did not confirm this command. Check the active device.")
    return {"ok":True}

if (ROOT / "dist").is_dir():
    app.mount("/assets", StaticFiles(directory=ROOT / "dist/assets"), name="assets")
    @app.get("/")
    async def index():
        return FileResponse(ROOT / "dist/index.html")
