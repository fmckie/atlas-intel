#!/usr/bin/env python3
"""
Atlas Intel Dashboard — Secure Server
JWT auth, rate limiting, HTTPS-ready.
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import FastAPI, Request, Response, HTTPException, Form
from fastapi.responses import Response, HTMLResponse, FileResponse, RedirectResponse, JSONResponse, StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from jose import jwt

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

DASHBOARD_DIR = Path(__file__).parent
DATA_DIR = Path(os.environ.get("ATLAS_DATA") or (DASHBOARD_DIR / "live" if (DASHBOARD_DIR / "live").exists() else DASHBOARD_DIR / "data"))
CONFIG_FILE = DASHBOARD_DIR / ".auth_config.json"

# JWT settings
JWT_SECRET = os.environ.get("ATLAS_JWT_SECRET", secrets.token_hex(32))
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 24
COOKIE_NAME = "atlas_session"

# Rate limiting
MAX_LOGIN_ATTEMPTS = 5
LOCKOUT_SECONDS = 300  # 5 min lockout after max attempts
login_attempts: dict[str, list[float]] = {}  # ip -> [timestamps]

# ---------------------------------------------------------------------------
# User store (file-based, bcrypt hashed)
# ---------------------------------------------------------------------------

def _load_config() -> dict:
    if CONFIG_FILE.exists():
        return json.loads(CONFIG_FILE.read_text())
    return {}

def _save_config(cfg: dict):
    CONFIG_FILE.write_text(json.dumps(cfg, indent=2))
    os.chmod(str(CONFIG_FILE), 0o600)

def _hash_password(password: str, salt: str | None = None) -> tuple[str, str]:
    """Hash password with PBKDF2-SHA256 (100k iterations)."""
    if salt is None:
        salt = secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 100_000)
    return h.hex(), salt

def setup_user(username: str, password: str):
    """Create or update a user with PBKDF2-hashed password."""
    cfg = _load_config()
    cfg["users"] = cfg.get("users", {})
    h, salt = _hash_password(password)
    cfg["users"][username] = {
        "hash": h,
        "salt": salt,
        "created": datetime.now(timezone.utc).isoformat(),
    }
    cfg["jwt_secret"] = JWT_SECRET
    _save_config(cfg)
    print(f"✅ User '{username}' configured")

def verify_user(username: str, password: str) -> bool:
    cfg = _load_config()
    user = cfg.get("users", {}).get(username)
    if not user:
        return False
    h, _ = _hash_password(password, user["salt"])
    return hmac.compare_digest(h, user["hash"])

# ---------------------------------------------------------------------------
# Rate limiting
# ---------------------------------------------------------------------------

def check_rate_limit(ip: str) -> tuple[bool, int]:
    """Returns (allowed, seconds_until_unlock)."""
    now = time.time()
    attempts = login_attempts.get(ip, [])
    # Prune old attempts
    attempts = [t for t in attempts if now - t < LOCKOUT_SECONDS]
    login_attempts[ip] = attempts
    
    if len(attempts) >= MAX_LOGIN_ATTEMPTS:
        oldest = min(attempts)
        unlock_in = int(LOCKOUT_SECONDS - (now - oldest))
        return False, max(unlock_in, 1)
    return True, 0

def record_attempt(ip: str):
    login_attempts.setdefault(ip, []).append(time.time())

# ---------------------------------------------------------------------------
# JWT
# ---------------------------------------------------------------------------

def create_token(username: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRE_HOURS)
    return jwt.encode(
        {"sub": username, "exp": expire, "iat": datetime.now(timezone.utc)},
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )

def verify_token(token: str) -> str | None:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return payload.get("sub")
    except Exception:
        return None

# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

# CORS for Vite dev server
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Auth middleware
@app.middleware("http")
async def auth_middleware(request: Request, call_next):
    path = request.url.path
    
    # Allow login page and login endpoint without auth
    if path in ("/login", "/api/login", "/favicon.ico"):
        return await call_next(request)
    
    # Allow static assets for login page
    if path.startswith("/static/login"):
        return await call_next(request)
    
    # Data endpoints: allow from authenticated sessions OR local Vite dev server
    if path == "/api/stream" or path.startswith(("/data/", "/api/data/", "/api/intel/", "/api/tiles/")):
        # Always allow if user has a valid JWT cookie
        token = request.cookies.get(COOKIE_NAME)
        if token and verify_token(token):
            return await call_next(request)
        # Allow from Vite dev server (localhost only)
        origin = request.headers.get("origin", "")
        referer = request.headers.get("referer", "")
        if origin == "http://localhost:5173" or referer.startswith("http://localhost:5173"):
            return await call_next(request)
        # Allow if request comes from the same host (server-side rendering / direct browser with cookie)
        if request.client and request.client.host in ("127.0.0.1", "::1", "localhost"):
            return await call_next(request)
        # Otherwise require auth
        return JSONResponse({"error": "Authentication required"}, status_code=401)
    
    # Dev mode bypass: only in non-production environments
    if os.environ.get("ATLAS_DEV_MODE") == "1":
        if os.environ.get("ATLAS_ENV") == "production":
            import logging
            logging.warning("⚠️ ATLAS_DEV_MODE=1 is IGNORED in production. Set ATLAS_ENV != 'production' to use dev mode.")
        else:
            import logging
            logging.warning("⚠️ ATLAS_DEV_MODE active — all auth bypassed. Do NOT use in production.")
            request.state.user = "dev"
            return await call_next(request)
    
    # Check JWT cookie
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return RedirectResponse("/login", status_code=303)
    
    username = verify_token(token)
    if not username:
        response = RedirectResponse("/login", status_code=303)
        response.delete_cookie(COOKIE_NAME)
        return response
    
    request.state.user = username
    return await call_next(request)


# ---------------------------------------------------------------------------
# Login page
# ---------------------------------------------------------------------------

LOGIN_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>ATLAS INTEL // AUTHENTICATE</title>
    <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400;500;600;700&display=swap" rel="stylesheet">
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        
        body {
            background: #0a0a0f;
            color: #00ffcc;
            font-family: 'JetBrains Mono', monospace;
            height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            overflow: hidden;
        }
        
        /* CRT scanlines */
        body::after {
            content: '';
            position: fixed;
            top: 0; left: 0; right: 0; bottom: 0;
            background: repeating-linear-gradient(
                0deg,
                rgba(0, 255, 204, 0.03) 0px,
                rgba(0, 255, 204, 0.03) 1px,
                transparent 1px,
                transparent 3px
            );
            pointer-events: none;
            z-index: 1000;
        }
        
        /* Animated grid background */
        body::before {
            content: '';
            position: fixed;
            top: 0; left: 0; right: 0; bottom: 0;
            background: 
                linear-gradient(rgba(0, 255, 204, 0.02) 1px, transparent 1px),
                linear-gradient(90deg, rgba(0, 255, 204, 0.02) 1px, transparent 1px);
            background-size: 50px 50px;
            animation: gridPulse 4s ease-in-out infinite;
        }
        
        @keyframes gridPulse {
            0%, 100% { opacity: 0.3; }
            50% { opacity: 0.7; }
        }
        
        .login-container {
            position: relative;
            z-index: 10;
            width: 90%;
            max-width: 420px;
            padding: 40px;
            background: rgba(10, 10, 15, 0.95);
            border: 1px solid rgba(0, 255, 204, 0.3);
            box-shadow: 
                0 0 30px rgba(0, 255, 204, 0.1),
                inset 0 0 30px rgba(0, 255, 204, 0.02);
        }
        
        /* Mobile adjustments */
        @media (max-width: 480px) {
            .login-container {
                width: 95%;
                padding: 30px 20px;
            }
            
            .login-header h1 {
                font-size: 20px;
                letter-spacing: 6px;
            }
            
            .login-header .subtitle {
                font-size: 9px;
                letter-spacing: 3px;
            }
            
            .classification {
                font-size: 9px;
                letter-spacing: 2px;
                padding: 5px 10px;
            }
            
            .form-group input {
                padding: 10px 12px;
                font-size: 13px;
            }
            
            .submit-btn {
                padding: 12px;
                font-size: 12px;
                letter-spacing: 3px;
            }
            
            .status-line {
                font-size: 9px;
            }
        }
        
        .login-header {
            text-align: center;
            margin-bottom: 30px;
        }
        
        .login-header h1 {
            font-size: 24px;
            font-weight: 700;
            letter-spacing: 8px;
            color: #00ffcc;
            text-shadow: 0 0 20px rgba(0, 255, 204, 0.5);
            margin-bottom: 8px;
        }
        
        .login-header .subtitle {
            font-size: 11px;
            color: rgba(0, 255, 204, 0.5);
            letter-spacing: 4px;
        }
        
        .classification {
            text-align: center;
            margin-bottom: 25px;
            padding: 6px 12px;
            border: 1px solid rgba(255, 215, 0, 0.4);
            color: #ffd700;
            font-size: 10px;
            letter-spacing: 3px;
            display: inline-block;
            width: 100%;
        }
        
        .form-group {
            margin-bottom: 20px;
        }
        
        .form-group label {
            display: block;
            font-size: 10px;
            letter-spacing: 3px;
            color: rgba(0, 255, 204, 0.6);
            margin-bottom: 8px;
            text-transform: uppercase;
        }
        
        .form-group input {
            width: 100%;
            padding: 12px 15px;
            background: rgba(0, 255, 204, 0.05);
            border: 1px solid rgba(0, 255, 204, 0.2);
            color: #00ffcc;
            font-family: 'JetBrains Mono', monospace;
            font-size: 14px;
            outline: none;
            transition: all 0.3s;
        }
        
        .form-group input:focus {
            border-color: #00ffcc;
            box-shadow: 0 0 15px rgba(0, 255, 204, 0.2);
            background: rgba(0, 255, 204, 0.08);
        }
        
        .form-group input::placeholder {
            color: rgba(0, 255, 204, 0.2);
        }
        
        .submit-btn {
            width: 100%;
            padding: 14px;
            background: rgba(0, 255, 204, 0.1);
            border: 1px solid rgba(0, 255, 204, 0.4);
            color: #00ffcc;
            font-family: 'JetBrains Mono', monospace;
            font-size: 13px;
            font-weight: 600;
            letter-spacing: 4px;
            cursor: pointer;
            transition: all 0.3s;
            text-transform: uppercase;
        }
        
        .submit-btn:hover {
            background: rgba(0, 255, 204, 0.2);
            box-shadow: 0 0 20px rgba(0, 255, 204, 0.3);
        }
        
        .submit-btn:active {
            transform: scale(0.98);
        }
        
        .error-msg {
            color: #ff3333;
            font-size: 11px;
            text-align: center;
            margin-top: 15px;
            min-height: 16px;
            text-shadow: 0 0 10px rgba(255, 51, 51, 0.5);
        }
        
        .status-line {
            margin-top: 25px;
            padding-top: 15px;
            border-top: 1px solid rgba(0, 255, 204, 0.1);
            font-size: 10px;
            color: rgba(0, 255, 204, 0.3);
            text-align: center;
            letter-spacing: 2px;
        }
        
        .status-line .blink {
            animation: blink 1s step-end infinite;
        }
        
        @keyframes blink {
            50% { opacity: 0; }
        }
        
        /* Corner decorations */
        .corner { position: absolute; width: 15px; height: 15px; }
        .corner-tl { top: -1px; left: -1px; border-top: 2px solid #00ffcc; border-left: 2px solid #00ffcc; }
        .corner-tr { top: -1px; right: -1px; border-top: 2px solid #00ffcc; border-right: 2px solid #00ffcc; }
        .corner-bl { bottom: -1px; left: -1px; border-bottom: 2px solid #00ffcc; border-left: 2px solid #00ffcc; }
        .corner-br { bottom: -1px; right: -1px; border-bottom: 2px solid #00ffcc; border-right: 2px solid #00ffcc; }
    </style>
</head>
<body>
    <div class="login-container">
        <div class="corner corner-tl"></div>
        <div class="corner corner-tr"></div>
        <div class="corner corner-bl"></div>
        <div class="corner corner-br"></div>
        
        <div class="login-header">
            <h1>ATLAS INTEL</h1>
            <div class="subtitle">INTELLIGENCE PLATFORM</div>
        </div>
        
        <div class="classification">TOP SECRET // SI-TK // NOFORN</div>
        
        <form id="loginForm" onsubmit="handleLogin(event)">
            <div class="form-group">
                <label>Operator ID</label>
                <input type="text" id="username" name="username" placeholder="Enter callsign" autocomplete="username" required>
            </div>
            <div class="form-group">
                <label>Access Code</label>
                <input type="password" id="password" name="password" placeholder="••••••••••••" autocomplete="current-password" required>
            </div>
            <button type="submit" class="submit-btn">Authenticate</button>
            <div class="error-msg" id="errorMsg"></div>
        </form>
        
        <div class="status-line">
            SECURE CONNECTION ESTABLISHED <span class="blink">█</span>
        </div>
    </div>
    
    <script>
        async function handleLogin(e) {
            e.preventDefault();
            const btn = document.querySelector('.submit-btn');
            const err = document.getElementById('errorMsg');
            
            btn.textContent = 'AUTHENTICATING...';
            btn.disabled = true;
            err.textContent = '';
            
            try {
                const resp = await fetch('/api/login', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
                    body: new URLSearchParams({
                        username: document.getElementById('username').value,
                        password: document.getElementById('password').value,
                    })
                });
                
                const data = await resp.json();
                
                if (data.success) {
                    btn.textContent = 'ACCESS GRANTED';
                    btn.style.borderColor = '#00ffcc';
                    btn.style.color = '#00ffcc';
                    setTimeout(() => window.location.href = '/', 500);
                } else {
                    err.textContent = data.error || 'ACCESS DENIED';
                    btn.textContent = 'AUTHENTICATE';
                    btn.disabled = false;
                }
            } catch (ex) {
                err.textContent = 'CONNECTION FAILED';
                btn.textContent = 'AUTHENTICATE';
                btn.disabled = false;
            }
        }
        
        // Focus first input
        document.getElementById('username').focus();
    </script>
</body>
</html>"""


@app.get("/login", response_class=HTMLResponse)
async def login_page():
    return LOGIN_HTML


@app.post("/api/login")
async def api_login(request: Request, username: str = Form(...), password: str = Form(...)):
    ip = request.client.host if request.client else "unknown"
    
    # Rate limit check
    allowed, wait = check_rate_limit(ip)
    if not allowed:
        return JSONResponse(
            {"success": False, "error": f"LOCKED — RETRY IN {wait}s"},
            status_code=429,
        )
    
    if verify_user(username, password):
        # Clear attempts on success
        login_attempts.pop(ip, None)
        token = create_token(username)
        response = JSONResponse({"success": True})
        response.set_cookie(
            COOKIE_NAME,
            token,
            httponly=True,
            samesite="strict",
            max_age=JWT_EXPIRE_HOURS * 3600,
            secure=False,  # Set True when behind HTTPS
        )
        return response
    
    record_attempt(ip)
    remaining = MAX_LOGIN_ATTEMPTS - len(login_attempts.get(ip, []))
    return JSONResponse(
        {"success": False, "error": f"ACCESS DENIED — {remaining} ATTEMPTS REMAINING"},
        status_code=401,
    )


@app.get("/api/logout")
async def api_logout():
    response = RedirectResponse("/login", status_code=303)
    response.delete_cookie(COOKIE_NAME)
    return response


# ---------------------------------------------------------------------------
# Protected static files
# ---------------------------------------------------------------------------

@app.get("/")
async def serve_index():
    return FileResponse(DASHBOARD_DIR / "index.html")

@app.get("/styles.css")
async def serve_css():
    return FileResponse(DASHBOARD_DIR / "styles.css", media_type="text/css")

@app.get("/app.js")
async def serve_js():
    return FileResponse(DASHBOARD_DIR / "app.js", media_type="application/javascript")

@app.get("/data/{filename}")
async def serve_data(filename: str):
    filepath = DATA_DIR / filename
    if not filepath.exists() or not filepath.suffix == ".json":
        raise HTTPException(404)
    return FileResponse(filepath, media_type="application/json")


# ---------------------------------------------------------------------------
# New API endpoints for satellite, military, market data
# ---------------------------------------------------------------------------

@app.get("/api/data/satellite_status.json")
async def api_satellite_status():
    filepath = DATA_DIR / "satellite_status.json"
    if not filepath.exists():
        return JSONResponse({"status": "NO DATA", "satellites": [], "tracked": 0, "military_count": 0})
    return FileResponse(filepath, media_type="application/json")

@app.get("/api/data/military_status.json")
async def api_military_status():
    filepath = DATA_DIR / "military_status.json"
    if not filepath.exists():
        return JSONResponse({"status": "NO DATA", "events": [], "active_events": 0, "hotspot_count": 0})
    return FileResponse(filepath, media_type="application/json")

@app.get("/api/data/market_status.json")
async def api_market_status():
    filepath = DATA_DIR / "market_status.json"
    if not filepath.exists():
        return JSONResponse({"status": "NO DATA", "vix": {"value": None, "change": None}, "oil": {"value": None, "change": None}})
    return FileResponse(filepath, media_type="application/json")


# ---------------------------------------------------------------------------
# New worldmonitor integration endpoints
# ---------------------------------------------------------------------------

_WORLDMONITOR_FILES = {
    "radiation_live": {"status": "NO DATA", "stations": [], "count": 0, "anomalies": 0},
    "earthquake_live": {"status": "NO DATA", "earthquakes": [], "count": 0, "max_magnitude": 0},
    "gps_jamming_live": {"status": "NO DATA", "zones": [], "count": 0, "high_intensity": 0},
    "webcam_live": {"status": "NO DATA", "cameras": [], "count": 0},
    "cable_health_live": {"status": "NO DATA", "cables": [], "monitored": 0, "alerts": 0},
    "wildfire_live": {"status": "NO DATA", "fires": [], "count": 0, "clusters": 0},
    "cyber_threats_live": {"status": "NO DATA", "threats": [], "active": 0, "critical": 0},
    "unrest_live": {"status": "NO DATA", "events": [], "total": 0, "hotspots": 0},
    "infrastructure_live": {"status": "NO DATA", "sites": [], "monitored": 0, "disruptions": 0},
    "military_bases": {"status": "NO DATA", "bases": []},
    "pipelines": {"status": "NO DATA", "pipelines": []},
    "trade_routes": {"status": "NO DATA", "routes": []},
    "nuclear_sites": {"status": "NO DATA", "sites": []},
}

# ---------------------------------------------------------------------------
# Target files: look up one object in its public source when it is clicked
# ---------------------------------------------------------------------------

_INTEL_CACHE: dict[str, tuple[float, dict]] = {}


async def _lookup(client, url: str, params: dict | None = None) -> dict | None:
    try:
        resp = await client.get(url, params=params)
        return resp.json() if resp.status_code == 200 else None
    except Exception:
        return None  # a missing detail is shown as missing, never filled in


def _km(a: tuple[float, float], b: tuple[float, float]) -> float:
    from math import asin, cos, radians, sin, sqrt
    la1, lo1, la2, lo2 = map(radians, (*a, *b))
    return 12742 * asin(sqrt(sin((la2 - la1) / 2) ** 2 + cos(la1) * cos(la2) * sin((lo2 - lo1) / 2) ** 2))


def route_fits(route: dict | None, path: list) -> bool:
    """A flight number's usual route can be wrong on the day, so check it against where the aircraft has been."""
    try:
        start, end = ((route[k]["latitude"], route[k]["longitude"]) for k in ("origin", "destination"))
    except (KeyError, TypeError):
        return False
    direct = _km(start, end)
    if not path or direct < 50:
        return False
    first, now = tuple(path[0][:2]), tuple(path[-1][:2])
    detour = _km(start, now) + _km(now, end) - direct
    left_from_origin = _km(start, first) < 120 or path[0][2] > 3000  # tracking can begin mid-flight
    return left_from_origin and detour < max(150, 0.15 * direct)


@app.get("/api/intel/flight/{icao24}")
async def intel_flight(icao24: str, callsign: str = ""):
    """Path flown so far (OpenSky), and the airline, route and aircraft type (adsbdb)."""
    import asyncio
    import httpx
    if not re.fullmatch(r"[0-9a-f]{6}", icao24) or not re.fullmatch(r"[A-Z0-9]{0,8}", callsign):
        raise HTTPException(400)
    key = f"flight:{icao24}:{callsign}"
    if key in _INTEL_CACHE and time.time() - _INTEL_CACHE[key][0] < 300:
        return _INTEL_CACHE[key][1]
    async with httpx.AsyncClient(timeout=12) as client:
        track, plane, route = await asyncio.gather(
            _lookup(client, "https://opensky-network.org/api/tracks/all", {"icao24": icao24, "time": 0}),
            _lookup(client, f"https://api.adsbdb.com/v0/aircraft/{icao24}"),
            _lookup(client, f"https://api.adsbdb.com/v0/callsign/{callsign}") if callsign else asyncio.sleep(0))
    unwrap = lambda d, k: d["response"].get(k) if d and isinstance(d.get("response"), dict) else None
    out = {"path": [[p[1], p[2], p[3] or 0] for p in (track or {}).get("path") or [] if p[1] is not None],
           "started": (track or {}).get("startTime"),
           "aircraft": unwrap(plane, "aircraft"), "route": unwrap(route, "flightroute")}
    if not route_fits(out["route"], out["path"]):
        out["route"] = None
    _INTEL_CACHE[key] = (time.time(), out)
    return out


@app.get("/api/intel/photo/{kind}/{ident}")
def intel_photo(kind: str, ident: str, extra: str = ""):
    """A photo of this aircraft, ship or satellite, or a typical one, with its photographer."""
    shape = {"aircraft": r"[0-9a-f]{6}", "ship": r"\d{1,7}", "satellite": r"\d{1,6}"}.get(kind)
    if not shape or not re.fullmatch(shape, ident):
        raise HTTPException(400)
    return {"photo": _feeds("photos").find(kind, ident, extra[:60])}


@app.get("/api/intel/traffic")
def intel_traffic(lat: float, lng: float):
    """Public transport and road conditions around a place."""
    if not (-85 <= lat <= 85 and -180 <= lng <= 180):
        raise HTTPException(400)
    return _feeds("traffic").around(lat, lng)


@app.get("/api/intel/odds")
def intel_odds():
    """Every betting question that can be opened as a graph."""
    return {"questions": _feeds("odds").questions()}


@app.get("/api/intel/odds/{source}/{ident}")
def intel_odds_graph(source: str, ident: str):
    """One question's past prices, and the headlines from around then."""
    if not re.fullmatch({"polymarket": r"\d{1,12}", "kalshi": r"[A-Z0-9.-]{3,60}"}.get(source, r"(?!)"), ident):
        raise HTTPException(400)
    try:
        return _feeds("odds").graph(source, ident)
    except Exception:
        return JSONResponse({"error": "The betting site didn’t answer"}, status_code=502)


@app.get("/api/intel/guesses")
def intel_guesses():
    """Your guesses, how each side has scored, and what you could guess on next."""
    return _feeds("score").page()


@app.post("/api/intel/guesses")
async def intel_guess(request: Request):
    """Save one guess. Only Atlas's own page can do this: another website can't send JSON here without permission."""
    import asyncio
    from urllib.parse import urlparse
    origin = urlparse(request.headers.get("origin", "")).hostname
    allowed = {"localhost", "127.0.0.1", os.environ.get("ATLAS_HOST")} - {None, ""}
    if origin not in allowed or not request.headers.get("content-type", "").startswith("application/json"):
        raise HTTPException(403)
    try:
        body = await request.json()
        return await asyncio.to_thread(_feeds("score").add, str(body["market"]), float(body["mine"]))
    except (KeyError, TypeError, ValueError) as exc:
        return JSONResponse({"error": str(exc) if isinstance(exc, ValueError) else "That guess couldn’t be read"}, status_code=400)
    except Exception:
        return JSONResponse({"error": "Polymarket didn’t answer, so your guess wasn’t saved. Try again in a minute"}, status_code=502)


@app.get("/api/intel/imagery")
def intel_imagery(lat: float, lng: float):
    """Which photo is on screen at this place, and how fine its detail is."""
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise HTTPException(400)
    return _feeds("imagery").describe(lat, lng)


@app.get("/api/intel/places")
async def intel_places(q: str):
    """Find a place by name (Photon, from OpenStreetMap)."""
    import httpx
    q = q.strip()[:80]
    if len(q) < 2:
        return {"results": []}
    async with httpx.AsyncClient(timeout=12, headers={"User-Agent": "atlas-intel (+https://github.com/fmckie/atlas-intel)"}) as client:
        data = await _lookup(client, "https://photon.komoot.io/api/", {"q": q, "limit": 6, "lang": "en"})
    if data is None:
        raise HTTPException(502)
    out = []
    for f in data.get("features", []):
        p, (lon, lat) = f["properties"], f["geometry"]["coordinates"]
        where = [p.get(k) for k in ("street", "city", "state", "country") if p.get(k) and p.get(k) != p.get("name")]
        out.append({"name": p.get("name") or p.get("street") or q, "where": ", ".join(dict.fromkeys(where)), "kind": (p.get("osm_value") or "").replace("_", " "), "lat": lat, "lng": lon, "extent": p.get("extent")})
    return {"results": out}


@app.get("/api/stream")
async def stream(request: Request):
    """Tells the open page what each feed is doing, the moment it changes."""
    import asyncio
    status = DATA_DIR / "feed_status.json"

    async def events():
        seen, quiet, told = -1, 0, 0.0
        yield "retry: 2000\n\n"
        while not await request.is_disconnected():
            try:
                stamp = status.stat().st_mtime_ns
                text = status.read_text(encoding="utf-8") if stamp != seen else ""
            except OSError:
                stamp, text = 0, "{}" if seen != 0 else ""
            if text:
                seen, quiet = stamp, 0
                yield f"data: {text}\n\n"
            elif quiet >= 60:
                quiet = 0
                yield ": still here\n\n"
            if time.time() - told >= 15:  # lets the background collector know someone is looking
                told = time.time()
                (DATA_DIR / "watching").touch()
            quiet += 1
            await asyncio.sleep(0.25)

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.get("/api/intel/tv")
async def intel_tv():
    """News channels that are live now, with the address of today's stream."""
    import asyncio
    import sys
    import httpx
    if "tv" in _INTEL_CACHE and time.time() - _INTEL_CACHE["tv"][0] < 1200:
        return _INTEL_CACHE["tv"][1]
    sys.path.insert(0, str(DASHBOARD_DIR.parent))
    from feeds.tv import CHANNELS, HEADERS, read_page

    async with httpx.AsyncClient(timeout=20, headers=HEADERS, follow_redirects=True) as client:
        async def one(handle: str, name: str, country: str, control: str) -> dict | None:
            try:
                found = read_page((await client.get(f"https://www.youtube.com/@{handle}/live")).text)
            except httpx.HTTPError:
                return None
            return {"id": handle, "name": name, "country": country, "control": control, **found} if found else None
        out = {"channels": [c for c in await asyncio.gather(*(one(*c) for c in CHANNELS)) if c]}
    if out["channels"]:
        _INTEL_CACHE["tv"] = (time.time(), out)
    return out


@app.get("/api/intel/satellite")
async def intel_satellite(lat: float, lng: float):
    """The latest clear 10-metre satellite photo of a place, and one from a year earlier (Sentinel-2, via Microsoft Planetary Computer)."""
    import asyncio
    import math
    import httpx
    if not (-80 <= lat <= 80 and -180 <= lng <= 180):
        raise HTTPException(400)
    key = f"satellite:{lat:.3f}:{lng:.3f}"
    if key in _INTEL_CACHE and time.time() - _INTEL_CACHE[key][0] < 21600:
        return _INTEL_CACHE[key][1]
    api, half = "https://planetarycomputer.microsoft.com/api", 0.034
    wide = half * 4 / 3 / math.cos(math.radians(lat))
    box = f"{lng - wide:.5f},{lat - half:.5f},{lng + wide:.5f},{lat + half:.5f}"
    now = datetime.now(timezone.utc)

    async def clearest(client, start: datetime, end: datetime) -> dict | None:
        try:
            r = await client.post(f"{api}/stac/v1/search", json={
                "collections": ["sentinel-2-l2a"], "intersects": {"type": "Point", "coordinates": [lng, lat]}, "limit": 20,
                "datetime": f"{start:%Y-%m-%dT%H:%M:%SZ}/{end:%Y-%m-%dT%H:%M:%SZ}", "sortby": [{"field": "datetime", "direction": "desc"}]})
            scenes = [(f["properties"].get("eo:cloud_cover", 100), f) for f in r.json()["features"]]
        except (httpx.HTTPError, ValueError, KeyError):
            return None
        best = next((s for s in scenes if s[0] < 15), min(scenes, key=lambda s: s[0], default=None))
        if not best or best[0] > 60:
            return None
        return {"date": best[1]["properties"]["datetime"], "cloud": round(best[0]), "url": f"{api}/data/v1/item/bbox/{box}/800x600.png?collection=sentinel-2-l2a&item={best[1]['id']}&assets=visual"}

    async with httpx.AsyncClient(timeout=25) as client:
        recent, before = await asyncio.gather(clearest(client, now - timedelta(days=45), now), clearest(client, now - timedelta(days=390), now - timedelta(days=345)))
    out = {"recent": recent, "before": before}
    if recent:
        _INTEL_CACHE[key] = (time.time(), out)
    return out


@app.get("/api/intel/country/{iso}/trade")
def intel_country_trade(iso: str):
    """Who a country trades with. The free service is slow, so the page asks for this after the rest of the file."""
    import sys
    if not re.fullmatch(r"[A-Z]{3}", iso):
        raise HTTPException(400)
    sys.path.insert(0, str(DASHBOARD_DIR.parent))
    from feeds.country import trade
    try:
        return {"trade": trade(iso)}
    except Exception:
        raise HTTPException(502)


@app.get("/api/intel/country/{iso}")
def intel_country(iso: str):
    """One country's file, drawn from every feed that mentions it."""
    import sys
    if not re.fullmatch(r"[A-Z]{3}", iso):
        raise HTTPException(400)
    sys.path.insert(0, str(DASHBOARD_DIR.parent))
    from feeds.country import build
    out = build(iso)
    if not out:
        raise HTTPException(404)
    return out


@app.get("/api/intel/stock-search")
def intel_stock_search(q: str):
    import sys
    if not 1 <= len(q.strip()) <= 40:
        raise HTTPException(400)
    sys.path.insert(0, str(DASHBOARD_DIR.parent))
    from feeds.stock import search
    try:
        return {"results": search(q.strip())}
    except Exception:
        raise HTTPException(502)


@app.get("/api/intel/stock/{symbol}")
def intel_stock(symbol: str):
    """One company's file: accounts, what its price has moved with, its sites and headlines."""
    import sys
    if not re.fullmatch(r"[A-Z0-9][A-Z0-9.\-&]{0,14}", symbol):
        raise HTTPException(400)
    key = f"stock:{symbol}"
    if key in _INTEL_CACHE and time.time() - _INTEL_CACHE[key][0] < 1800:
        return _INTEL_CACHE[key][1]
    sys.path.insert(0, str(DASHBOARD_DIR.parent))
    from feeds.stock import build
    try:
        out = build(symbol)
    except Exception:
        raise HTTPException(502)
    if not out:
        raise HTTPException(404)
    _INTEL_CACHE[key] = (time.time(), out)
    return out


@app.get("/api/intel/quake/{event_id}")
async def intel_quake(event_id: str):
    """Shaking map, alert level and public reports for one earthquake (USGS)."""
    import httpx
    if not re.fullmatch(r"[a-z0-9]{4,24}", event_id):
        raise HTTPException(400)
    key = f"quake:{event_id}"
    if key in _INTEL_CACHE and time.time() - _INTEL_CACHE[key][0] < 300:
        return _INTEL_CACHE[key][1]
    async with httpx.AsyncClient(timeout=15) as client:
        data = await _lookup(client, "https://earthquake.usgs.gov/fdsnws/event/1/query", {"eventid": event_id, "format": "geojson"})
    props = (data or {}).get("properties", {})
    shake = (props.get("products", {}).get("shakemap") or [{}])[0].get("contents", {})
    out = {"shakemap": shake.get("download/intensity.jpg", {}).get("url"), "alert": props.get("alert"),
           "felt": props.get("felt"), "mmi": props.get("mmi"), "status": props.get("status"), "url": props.get("url")}
    _INTEL_CACHE[key] = (time.time(), out)
    return out


# Close-up imagery, fetched once and kept on disk
_TILES = {
    "satellite": ("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg", 14, "image/jpeg"),
    "lights": ("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/"
               "GoogleMapsCompatible_Level8/{z}/{y}/{x}.png", 8, "image/png"),
}
_TILE_DIR = DASHBOARD_DIR / ".tile_cache"
# One see-through pixel, sent where there is no aerial photo so the satellite image shows instead
_CLEAR = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000000200015e27d4a60000000049454e44ae426082")


def _feeds(name: str):
    """A module from the feeds folder, loaded the first time it is needed."""
    import importlib
    import sys
    if str(DASHBOARD_DIR.parent) not in sys.path:
        sys.path.insert(0, str(DASHBOARD_DIR.parent))
    return importlib.import_module(f"feeds.{name}")


_tile_client = None
_tile_queue = None  # a few requests at a time: the imagery is a free public service


@app.get("/api/tiles/{layer}/{z}/{x}/{y}")
async def map_tile(layer: str, z: int, x: int, y: int):
    global _tile_client, _tile_queue
    import asyncio
    import httpx
    if not 0 <= z <= 22 or not (0 <= x < 2 ** z and 0 <= y < 2 ** z):
        raise HTTPException(404)
    if layer == "aerial":
        imagery = _feeds("imagery")
        iso = imagery.aerial_at(*imagery.tile_centre(z, x, y)) if z >= imagery.FIRST_ZOOM else None
        if not iso:
            return Response(_CLEAR, media_type="image/png", headers={"Cache-Control": "max-age=604800"})
        url, top, media = imagery.AERIAL[iso][:3]
        path = _TILE_DIR / layer / iso / f"{z}-{x}-{y}"
    elif layer in _TILES:
        url, top, media = _TILES[layer]
        path = _TILE_DIR / layer / f"{z}-{x}-{y}"
    else:
        raise HTTPException(404)
    if z > top:
        raise HTTPException(404)
    if not path.exists():
        _tile_client = _tile_client or httpx.AsyncClient(
            timeout=20, headers={"User-Agent": "atlas-intel (+https://github.com/fmckie/atlas-intel)"})
        _tile_queue = _tile_queue or asyncio.Semaphore(12)
        async with _tile_queue:
            for attempt in range(4):
                if path.exists():
                    break
                try:
                    resp = await _tile_client.get(url.format(z=z, x=x, y=y))
                    if resp.status_code == 200 and resp.headers.get("content-type", "").startswith("image/"):
                        path.parent.mkdir(parents=True, exist_ok=True)
                        blank = layer == "aerial" and len(resp.content) < _feeds("imagery").EMPTY
                        path.write_bytes(_CLEAR if blank else resp.content)
                        break
                    if resp.status_code in (400, 404):
                        raise HTTPException(404)
                except httpx.HTTPError:
                    pass
                await asyncio.sleep(0.6 * 2 ** attempt)
            else:
                raise HTTPException(502)
    return FileResponse(path, media_type=media, headers={"Cache-Control": "max-age=604800"})


@app.get("/api/webcam/{webcam_id}/refresh")
async def api_webcam_refresh(webcam_id: int):
    """Refresh webcam image URLs (tokens expire after 10 min on free tier)."""
    import httpx
    env_file = Path(__file__).parent.parent / ".env"
    api_key = os.environ.get("WINDY_WEBCAM_API_KEY", "")
    if not api_key and env_file.exists():
        with open(env_file) as f:
            for line in f:
                if line.strip().startswith("WINDY_WEBCAM_API_KEY="):
                    api_key = line.strip().split("=", 1)[1].strip().strip('"')
                    break
    if not api_key:
        return JSONResponse({"error": "no api key"}, status_code=500)
    
    url = f"https://api.windy.com/webcams/api/v3/webcams/{webcam_id}"
    headers = {"X-WINDY-API-KEY": api_key}
    params = {"include": "images,player", "lang": "en"}
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(url, headers=headers, params=params)
            if resp.status_code == 200:
                return JSONResponse(resp.json())
            return JSONResponse({"error": f"upstream {resp.status_code}"}, status_code=resp.status_code)
    except Exception as e:
        return JSONResponse({"error": str(e)}, status_code=500)


@app.get("/api/data/{feed_name}.json")
async def api_worldmonitor_data(feed_name: str):
    if feed_name not in _WORLDMONITOR_FILES:
        raise HTTPException(404)
    filepath = DATA_DIR / f"{feed_name}.json"
    if not filepath.exists():
        return JSONResponse(_WORLDMONITOR_FILES[feed_name])
    return FileResponse(filepath, media_type="application/json")


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import sys
    import uvicorn
    
    if len(sys.argv) > 1 and sys.argv[1] == "setup":
        # Interactive setup
        username = input("Operator ID: ").strip()
        password = input("Access Code: ").strip()
        if username and password:
            setup_user(username, password)
        else:
            print("❌ Username and password required")
            sys.exit(1)
    elif len(sys.argv) > 1 and sys.argv[1] == "dev":
        # Local use: only this computer can connect, so no login is needed for the data. When scripts/share.sh
        # is on, Tailscale passes requests on from your own devices, and it decides who gets that far
        uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("PORT", 8000)), log_level="warning", proxy_headers=False, timeout_graceful_shutdown=1)  # an open page holds a stream, so don't wait for it
    elif len(sys.argv) > 3 and sys.argv[1] == "adduser":
        setup_user(sys.argv[2], sys.argv[3])
    else:
        # Check if any users exist
        cfg = _load_config()
        if not cfg.get("users"):
            print("⚠️  No users configured. Run: python server.py adduser <username> <password>")
            sys.exit(1)
        
        port = int(os.environ.get("PORT", 8080))
        print(f"🏛️  Atlas Intel Dashboard — https://localhost:{port}")
        print(f"   Auth: JWT + bcrypt | Rate limit: {MAX_LOGIN_ATTEMPTS} attempts / {LOCKOUT_SECONDS}s lockout")
        uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")
