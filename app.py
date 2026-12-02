from pathlib import Path
from typing import Optional
import sqlite3, uuid, shutil
from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, HttpUrl

BASE = Path(__file__).parent
DATA = BASE / "data"
MUSIC = DATA / "music"
COVERS = DATA / "covers"
LYRICS = DATA / "lyrics"
for folder in (MUSIC, COVERS, LYRICS):
    folder.mkdir(parents=True, exist_ok=True)

DB = DATA / "noir.db"
app = FastAPI(title="NOIR Music")
app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")

def connect():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    return con

def init_db():
    with connect() as con:
        con.executescript("""
        CREATE TABLE IF NOT EXISTS tracks (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, artist TEXT DEFAULT '',
          album TEXT DEFAULT '', audio_path TEXT NOT NULL, cover_path TEXT DEFAULT '',
          lyrics_path TEXT DEFAULT '', source TEXT DEFAULT 'local', stream_url TEXT DEFAULT '',
          duration REAL DEFAULT 0, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS playlists (
          id TEXT PRIMARY KEY, name TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS playlist_tracks (
          playlist_id TEXT, track_id TEXT, position INTEGER DEFAULT 0,
          PRIMARY KEY (playlist_id, track_id)
        );
        CREATE TABLE IF NOT EXISTS favorites (track_id TEXT PRIMARY KEY);
        """)
init_db()

def track_dict(row):
    d = dict(row)
    d["audio_url"] = d["stream_url"] if d["source"] == "online" else f"/media/{d['id']}"
    d["cover_url"] = (d["cover_path"] if d["source"] == "online" else f"/cover/{d['id']}") if d["cover_path"] else ""
    d["lyrics_url"] = f"/lyrics/{d['id']}" if d["lyrics_path"] else ""
    return d

@app.get("/")
def home():
    return FileResponse(BASE / "static" / "index.html")

@app.get("/api/tracks")
def tracks():
    with connect() as con:
        rows = con.execute("SELECT * FROM tracks ORDER BY created_at DESC").fetchall()
        favs = {r["track_id"] for r in con.execute("SELECT track_id FROM favorites")}
    result = []
    for row in rows:
        d = track_dict(row); d["favorite"] = d["id"] in favs; result.append(d)
    return result

@app.post("/api/tracks/upload")
async def upload_track(
    audio: UploadFile = File(...),
    title: str = Form(""),
    artist: str = Form(""),
    album: str = Form(""),
    cover: Optional[UploadFile] = File(None),
    lyrics: Optional[UploadFile] = File(None)
):
    ext = Path(audio.filename or "audio.mp3").suffix.lower()
    if ext not in {".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac"}:
        raise HTTPException(400, "Unsupported audio format")
    tid = str(uuid.uuid4())
    audio_path = MUSIC / f"{tid}{ext}"
    with audio_path.open("wb") as out:
        shutil.copyfileobj(audio.file, out)
    cover_name = ""
    if cover and cover.filename:
        cext = Path(cover.filename).suffix.lower()
        if cext not in {".jpg", ".jpeg", ".png", ".webp"}:
            raise HTTPException(400, "Cover must be JPG, PNG or WEBP")
        cover_name = f"{tid}{cext}"
        with (COVERS / cover_name).open("wb") as out:
            shutil.copyfileobj(cover.file, out)
    lyrics_name = ""
    if lyrics and lyrics.filename:
        lyrics_name = f"{tid}.lrc"
        with (LYRICS / lyrics_name).open("wb") as out:
            shutil.copyfileobj(lyrics.file, out)
    clean_title = title.strip() or Path(audio.filename or "Untitled").stem
    with connect() as con:
        con.execute("""INSERT INTO tracks
          (id,title,artist,album,audio_path,cover_path,lyrics_path,source)
          VALUES (?,?,?,?,?,?,?,'local')""",
          (tid, clean_title, artist.strip(), album.strip(),
           str(audio_path.relative_to(BASE)), cover_name, lyrics_name))
    return {"ok": True, "id": tid}

class OnlineTrack(BaseModel):
    title: str
    artist: str = ""
    album: str = ""
    url: HttpUrl
    cover_url: str = ""

@app.post("/api/tracks/online")
def add_online_track(item: OnlineTrack):
    tid = str(uuid.uuid4())
    with connect() as con:
        con.execute("""INSERT INTO tracks
          (id,title,artist,album,audio_path,cover_path,source,stream_url)
          VALUES (?,?,?,?,?,?,?,?)""",
          (tid, item.title, item.artist, item.album, "", item.cover_url, "online", str(item.url)))
    return {"ok": True, "id": tid}

@app.get("/media/{track_id}")
def media(track_id: str):
    with connect() as con:
        row = con.execute("SELECT audio_path FROM tracks WHERE id=?", (track_id,)).fetchone()
    if not row: raise HTTPException(404, "Track not found")
    path = BASE / row["audio_path"]
    if not path.exists(): raise HTTPException(404, "Audio file missing")
    return FileResponse(path)

@app.get("/cover/{track_id}")
def cover(track_id: str):
    with connect() as con:
        row = con.execute("SELECT cover_path FROM tracks WHERE id=?", (track_id,)).fetchone()
    if not row or not row["cover_path"]: raise HTTPException(404, "Cover not found")
    path = COVERS / row["cover_path"]
    if not path.exists(): raise HTTPException(404, "Cover not found")
    return FileResponse(path)

@app.get("/lyrics/{track_id}")
def lyrics(track_id: str):
    with connect() as con:
        row = con.execute("SELECT lyrics_path FROM tracks WHERE id=?", (track_id,)).fetchone()
    if not row or not row["lyrics_path"]: raise HTTPException(404, "Lyrics not found")
    path = LYRICS / row["lyrics_path"]
    if not path.exists(): raise HTTPException(404, "Lyrics not found")
    return FileResponse(path, media_type="text/plain; charset=utf-8")

@app.get("/api/playlists")
def playlists():
    with connect() as con:
        pls = con.execute("SELECT * FROM playlists ORDER BY name").fetchall()
        result = []
        for p in pls:
            count = con.execute("SELECT COUNT(*) n FROM playlist_tracks WHERE playlist_id=?", (p["id"],)).fetchone()["n"]
            result.append({"id": p["id"], "name": p["name"], "count": count})
    return result

class PlaylistIn(BaseModel):
    name: str

@app.post("/api/playlists")
def create_playlist(item: PlaylistIn):
    name = item.name.strip()
    if not name: raise HTTPException(400, "Playlist name is required")
    pid = str(uuid.uuid4())
    with connect() as con: con.execute("INSERT INTO playlists(id,name) VALUES(?,?)", (pid,name))
    return {"id": pid, "name": name}

@app.get("/api/playlists/{pid}/tracks")
def playlist_tracks(pid: str):
    with connect() as con:
        rows = con.execute("""SELECT t.* FROM tracks t JOIN playlist_tracks p
          ON t.id=p.track_id WHERE p.playlist_id=? ORDER BY p.position""", (pid,)).fetchall()
    return [track_dict(r) for r in rows]

@app.post("/api/playlists/{pid}/tracks/{tid}")
def add_to_playlist(pid: str, tid: str):
    with connect() as con:
        if not con.execute("SELECT 1 FROM playlists WHERE id=?", (pid,)).fetchone(): raise HTTPException(404,"Playlist not found")
        if not con.execute("SELECT 1 FROM tracks WHERE id=?", (tid,)).fetchone(): raise HTTPException(404,"Track not found")
        pos = con.execute("SELECT COALESCE(MAX(position),-1)+1 n FROM playlist_tracks WHERE playlist_id=?", (pid,)).fetchone()["n"]
        con.execute("INSERT OR IGNORE INTO playlist_tracks(playlist_id,track_id,position) VALUES(?,?,?)", (pid,tid,pos))
    return {"ok": True}

@app.post("/api/favorites/{tid}")
def toggle_favorite(tid: str):
    with connect() as con:
        exists = con.execute("SELECT 1 FROM favorites WHERE track_id=?", (tid,)).fetchone()
        if exists: con.execute("DELETE FROM favorites WHERE track_id=?", (tid,)); fav = False
        else: con.execute("INSERT OR IGNORE INTO favorites(track_id) VALUES(?)", (tid,)); fav = True
    return {"favorite": fav}

@app.delete("/api/tracks/{tid}")
def delete_track(tid: str):
    with connect() as con:
        row = con.execute("SELECT * FROM tracks WHERE id=?", (tid,)).fetchone()
        if not row: raise HTTPException(404,"Track not found")
        for field, folder in (("audio_path", BASE), ("cover_path", COVERS), ("lyrics_path", LYRICS)):
            value = row[field]
            if value:
                path = (BASE / value) if field == "audio_path" else folder / value
                if path.exists(): path.unlink()
        con.execute("DELETE FROM tracks WHERE id=?", (tid,))
        con.execute("DELETE FROM favorites WHERE track_id=?", (tid,))
        con.execute("DELETE FROM playlist_tracks WHERE track_id=?", (tid,))
    return {"ok": True}
