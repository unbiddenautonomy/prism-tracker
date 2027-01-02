#!/usr/bin/env python3
"""Local test server for the Prism app. Uses only Python's built-in library.

    python3 dev_server.py            open http://localhost:8080 on this Mac
    python3 dev_server.py --lan      also open it from phones on the same Wi-Fi

It also runs a pretend Google Sheet at /mock-sheet so syncing can be tested
before the real Google Sheet is set up (in the app: "Use the test sheet on this
computer" on the first screen). See what it received at /mock-sheet/view.

The pretend sheet has four people ready to log in: the two workers from
app/config.json (PINs 1111 and 2222), Sales 1 (PIN 3333) and Admin (PIN 123456).
"""
import argparse
import datetime
import html
import json
import os
import random
import re
import socket
import threading
import time
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
APP_DIR = os.path.join(ROOT, "app")
DATA_DIR = os.path.join(ROOT, "dev-data")
DB_PATH = os.path.join(DATA_DIR, "mock-sheet.json")
MOCK_CONFIG_PATH = os.path.join(DATA_DIR, "mock-config.json")
TEST_KEY = "test-key"
# What the pretend sheet claims its Code.gs is. Set PRISM_FAKE_VERSION to something
# older to see what the app does when the Sheet script is behind.
FAKE_VERSION = os.environ.get("PRISM_FAKE_VERSION", "0.8.2")

LOCK = threading.Lock()
STATE = {"offline": False}


def now_text():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M")


def load_db():
    try:
        with open(DB_PATH, encoding="utf-8") as f:
            db = json.load(f)
    except (OSError, ValueError):
        db = {}
    db.setdefault("entries", {})
    db.setdefault("phones", {})
    db.setdefault("lowStock", {})
    return db


def save_db(db):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = DB_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(db, f, ensure_ascii=False, indent=1)
    os.replace(tmp, DB_PATH)


def raw_config():
    """The pretend sheet's own tabs. Starts as app/config.json; once the admin app
    changes a recipe it is kept in dev-data/mock-config.json."""
    path = MOCK_CONFIG_PATH if os.path.exists(MOCK_CONFIG_PATH) else os.path.join(APP_DIR, "config.json")
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save_raw_config(cfg):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = MOCK_CONFIG_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=1)
    os.replace(tmp, MOCK_CONFIG_PATH)


def sheet_config(db=None):
    """What the real sheet would return from its Materials/Recipes/Workers tabs."""
    cfg = raw_config()
    keep = ("appName", "categoryColors", "materials", "products", "workers", "warnings")
    out = {k: cfg[k] for k in keep if k in cfg}
    low = (db or load_db()).get("lowStock", {})
    for m in out.get("materials", []):
        m["lowStock"] = low.get(m.get("code"), 0)
    return out


def r3(v):
    return round(float(v or 0) * 1000) / 1000


def compute_stock(entries, cfg, date):
    """Same rules as computeStock() in app/js/report.js: counted from each
    material's first stock entry; left = added - removed - used - wasted."""
    key = lambda e: str(e.get("date", "")) + " " + (str(e.get("time") or "") or "00:00")
    live = [e for e in entries if e.get("status") != "deleted" and len(str(e.get("date", ""))) == 10 and str(e.get("date")) <= date]
    start = {}
    for e in live:
        if e.get("type") == "stock":
            for l in e.get("lines") or []:
                code = l.get("material")
                if code and (code not in start or key(e) < start[code]):
                    start[code] = key(e)
    rows, order = {}, []

    def row(code, unit, low):
        if code not in rows:
            rows[code] = {"code": code, "unit": unit or "", "color": "", "lowStock": r3(low), "tracked": False, "since": "",
                          "added": 0, "removed": 0, "used": 0, "wasted": 0, "usedLoss": 0, "wastedLoss": 0, "left": 0, "low": False,
                          "day": {"added": 0, "removed": 0, "used": 0, "wasted": 0}}
            order.append(code)
        return rows[code]

    for m in cfg.get("materials", []):
        row(m["code"], m.get("unit", "kg"), m.get("lowStock") or 0)
    for e in live:
        t = e.get("type")
        field = ("removed" if e.get("move") == "out" else "added") if t == "stock" else {"production": "used", "waste": "wasted"}.get(t)
        if t == "waste" and not e.get("material") and e.get("madeBefore") is True:
            continue  # spoiled batch already recorded as made
        if not field:
            continue
        for l in e.get("lines") or []:
            code = l.get("material")
            if not code or code not in start or key(e) < start[code]:
                continue
            r = row(code, l.get("unit"), 0)
            r[field] = r3(r[field] + r3(l.get("qty")))
            if l.get("ideal") is not None and field + "Loss" in r:  # lost while making
                r[field + "Loss"] = r3(r[field + "Loss"] + max(0, r3(l.get("qty")) - r3(l.get("ideal"))))
            if e.get("date") == date:
                r["day"][field] = r3(r["day"][field] + r3(l.get("qty")))
    for code in order:
        r = rows[code]
        r["tracked"] = code in start
        r["since"] = start[code][:10] if r["tracked"] else ""
        r["left"] = r3(r["added"] - r["removed"] - r["used"] - r["wasted"])
        r["low"] = r["tracked"] and r["lowStock"] > 0 and r["left"] < r["lowStock"]
    return [rows[c] for c in order]


def compute_finished(entries, cfg):
    """Same rules as computeFinished() in app/js/report.js."""
    rows = {}
    for p in cfg.get("products", []):
        kg = re.findall(r"(\d+(?:[.,]\d+)?)\s*kg\b", p.get("batchNote") or "", re.I)
        size = float(kg[-1].replace(",", ".")) if kg else 1
        rows[p["name"]] = ({"name": p["name"], "made": 0, "sold": 0, "spoiled": 0, "added": 0, "removed": 0, "left": 0, "other": {}}, size or 1)
    live = [e for e in entries if e.get("status") != "deleted" and not e.get("material") and e.get("product") in rows]
    key = lambda e: str(e.get("date", "")) + " " + (str(e.get("time") or "") or "00:00")
    start = {}
    for e in live:
        if e.get("type") == "stock" and str(e.get("entered") or "").lower().startswith("opening count"):
            start[e["product"]] = max(start.get(e["product"], ""), key(e))
    for e in live:
        if key(e) < start.get(e["product"], ""):
            continue
        r, size = rows[e["product"]]
        ready = r3(size * float(e.get("batches") or 0))
        kind, qty = e.get("type"), float(e.get("qty") or 0)
        if kind == "production":
            r["made"] = r3(r["made"] + ready)
        elif kind == "waste" and e.get("madeBefore") is True:
            r["spoiled"] = r3(r["spoiled"] + ready)
        elif kind == "stock":
            k = "removed" if e.get("move") == "out" else "added"
            r[k] = r3(r[k] + qty)
        elif kind == "sale":
            unit = e.get("unit") or "kg"
            if unit.lower() in ("kg", "kgs"):
                r["sold"] = r3(r["sold"] + qty)
            else:
                r["other"][unit] = r3(r["other"].get(unit, 0) + qty)
    for r, _ in rows.values():
        r["left"] = r3(r["made"] + r["added"] - r["sold"] - r["spoiled"] - r["removed"])
    return [r for r, _ in rows.values()]


def in_out_only(r):
    """Same as inOutOnly() in app/js/report.js."""
    def fold(o):
        o = dict(o)
        o["added"] = r3(o.get("added", 0) + o.get("made", 0))
        o["removed"] = r3(sum(o.get(k, 0) for k in ("removed", "used", "wasted", "sold", "spoiled")))
        for k in ("made", "used", "wasted", "sold", "spoiled"):
            if k in o:
                o[k] = 0
        return o
    out = fold(r)
    if out.get("day"):
        out["day"] = fold(out["day"])
    if "other" in out:
        out["other"] = {}
    out.pop("usedLoss", None)
    out.pop("wastedLoss", None)
    return out


# ---- people and logins (the same rules as google-sheet/server.js, kept simple) ----
# Starting people on the pretend sheet, with PINs already chosen so the app can be
# tried at once. "Make invite" on the People screen works too.
DEMO_PEOPLE = [
    {"id": "u3", "name": "Admin", "name_hi": "", "role": "admin", "pin": "123456"},
    {"id": "u4", "name": "Sales 1", "name_hi": "", "role": "sales", "pin": "3333"},
]


def demo_people():
    names = (raw_config().get("workers") or ["Worker 1", "Worker 2"])[:2]
    workers = [{"id": "u%d" % (i + 1), "name": n, "name_hi": "", "role": "worker", "pin": ("1111", "2222")[i]} for i, n in enumerate(names)]
    return workers + DEMO_PEOPLE
ROLES = ("worker", "sales", "inventory")


def pin_length(role):
    return 6 if role == "admin" else 4


def role_of(text):
    if text == "admin":
        return "admin"
    return "+".join(r for r in ROLES if r in str(text).split("+")) or "worker"


# Stock planning values the admin can type (the maths runs in the app: planStock() etc.).
PLAN_KEYS = ("serviceLevel", "holdingPct", "historyDays", "leadTime", "orderCost", "unitCost")


ADMIN_ACTIONS = {"report", "setLowStock", "planning", "savePlanning", "saveProduct", "deleteProduct", "listPeople", "savePerson", "makeInvite", "revokePhone", "prices", "savePrice", "saveCustomer", "deleteCustomer"}


def people(db):
    if "users" not in db:
        db["users"] = [dict(p, active=True, tries=0, lockedUntil=0, invite="", inviteExpires=0) for p in demo_people()]
    return db["users"]


def can(u, role):
    return u["role"] == "admin" or role in u["role"].split("+")


def config_for(u, db=None):
    """What one login gets: the same rules as configFor_() in google-sheet/server.js."""
    cfg = sheet_config(db)
    if u["role"] == "admin":
        return cfg
    cfg.update(workers=[], warnings=[])
    if not can(u, "inventory"):
        for m in cfg.get("materials", []):
            m["lowStock"] = 0
    if not can(u, "worker"):
        if not can(u, "inventory"):
            cfg["materials"] = []
        for p in cfg.get("products", []):
            p.update(recipe={}, batchNote="", batchNote_hi="")
    return cfg


def me(u):
    return {"id": u["id"], "name": u["name"], "name_hi": u.get("name_hi", ""), "role": u["role"], "pinLength": pin_length(u["role"])}


def session(db, token):
    if not token:
        return None
    p = db.setdefault("logins", {}).get(token)
    if not p or p.get("revoked"):
        return None
    u = next((x for x in people(db) if x["id"] == p["userId"] and x.get("active")), None)
    return (u, p) if u else None


def start_session(db, u, req):
    phone_id = str(req.get("phoneId") or "")
    if len(phone_id) < 8:
        return {"ok": False, "error": "no-phone-id"}
    logins = db.setdefault("logins", {})
    for t in [t for t, p in logins.items() if p.get("phoneId") == phone_id]:
        del logins[t]
    token = uuid.uuid4().hex + uuid.uuid4().hex
    db.setdefault("lastUser", {})[phone_id] = u["id"]
    logins[token] = {"phoneId": phone_id, "userId": u["id"], "phone": req.get("phone", ""), "lastSync": now_text(), "appVersion": req.get("appVersion", "")}
    return {"ok": True, "token": token, "me": me(u), "config": config_for(u, db), "version": FAKE_VERSION}


def list_people(db):
    now = time.time()
    return {
        "ok": True,
        "people": [
            {"id": u["id"], "name": u["name"], "name_hi": u.get("name_hi", ""), "role": u["role"], "active": u.get("active", True),
             "hasPin": bool(u.get("pin")), "invitePending": bool(u.get("invite")) and u.get("inviteExpires", 0) > now,
             "inviteExpires": "", "locked": u.get("lockedUntil", 0) > now}
            for u in people(db)
        ],
        "phones": [
            {"phoneId": p["phoneId"], "phone": p.get("phone", ""), "userId": p["userId"], "lastSync": p.get("lastSync", ""),
             "appVersion": p.get("appVersion", ""), "loggedIn": not p.get("revoked"), "revoked": bool(p.get("revoked"))}
            for p in db.setdefault("logins", {}).values()
        ],
        "oldPhones": [],
        "oldPhonesUntil": "",
    }


def login_scope(db, users, req):
    """Whose PIN may be typed on this phone: loginScope_() in google-sheet/server.js."""
    known = [str(x) for x in (req.get("known") or [])][-20:]
    fresh = not known
    known += [x for x in [db.setdefault("lastUser", {}).get(req.get("phoneId"))] if x]
    return [u for u in users if u.get("active") and u.get("pin") and (u["id"] in known or (fresh and u["role"] == "admin"))]


def handle_people(db, action, req, who):
    """Actions before login, and the People screen. Returns None for other actions."""
    users = people(db)
    now = time.time()
    knows_pins = tuple(int(x) for x in FAKE_VERSION.split(".")[:2]) >= (0, 8)
    if action == "hello" and not knows_pins:  # an older script sent everyone's name
        return {"ok": True, "appName": raw_config().get("appName", "Prism"), "version": FAKE_VERSION,
                "people": [{"id": u["id"], "name": u["name"], "name_hi": u.get("name_hi", ""), "pinLength": pin_length(u["role"])}
                           for u in users if u.get("active") and u.get("pin")]}
    if action == "hello":
        return {"ok": True, "appName": raw_config().get("appName", "Prism"), "version": FAKE_VERSION,
                "pinLengths": sorted({pin_length(u["role"]) for u in login_scope(db, users, req)})}
    if action == "findPin" and knows_pins:
        pin = str(req.get("pin") or "")
        scope = login_scope(db, users, req)
        if not scope:
            return {"ok": False, "error": "no-pin"}
        could = [u for u in scope if pin_length(u["role"]) == len(pin)]
        hits = [u for u in could if u.get("lockedUntil", 0) <= now and u["pin"] == pin]
        if hits:
            return {"ok": True, "version": FAKE_VERSION, "people": [{"id": u["id"], "name": u["name"], "name_hi": u.get("name_hi", "")} for u in hits]}
        bad = [handle_people(db, "login", {"user": u["id"], "pin": pin}, None) for u in could]
        locked = [b for b in bad if b["error"] == "locked"]
        return locked[0] if locked else min(bad, key=lambda b: b["triesLeft"]) if bad else {"ok": False, "error": "wrong-pin"}
    if action == "login":
        u = next((x for x in users if x["id"] == req.get("user") and x.get("active")), None)
        if not u:
            return {"ok": False, "error": "unknown-user"}
        if not u.get("pin"):
            return {"ok": False, "error": "no-pin"}
        if u.get("lockedUntil", 0) > now:
            return {"ok": False, "error": "locked"}
        if str(req.get("pin")) != u["pin"]:
            u["tries"] = u.get("tries", 0) + 1
            if u["tries"] >= 5:
                u["tries"], u["lockedUntil"] = 0, now + 15 * 60
                return {"ok": False, "error": "locked", "triesLeft": 0}
            return {"ok": False, "error": "wrong-pin", "triesLeft": 5 - u["tries"]}
        u["tries"] = 0
        return start_session(db, u, req)
    if action in ("checkInvite", "join"):
        u = next((x for x in users if x.get("active") and x.get("invite") and x["invite"] == str(req.get("code") or "") and x.get("inviteExpires", 0) > now), None)
        if not u:
            return {"ok": False, "error": "bad-invite"}
        keep_pin = bool(u.get("pin")) and not u.get("inviteResets")
        if action == "checkInvite":
            return {"ok": True, "person": dict(me(u), keepPin=keep_pin)}
        pin = str(req.get("pin") or "")
        if keep_pin:  # a new phone for someone with a PIN: check it, never change it
            if u.get("lockedUntil", 0) > now:
                return {"ok": False, "error": "locked"}
            if pin != u["pin"]:
                u["tries"] = u.get("tries", 0) + 1
                if u["tries"] >= 5:
                    u["tries"], u["lockedUntil"] = 0, now + 15 * 60
                    return {"ok": False, "error": "locked", "triesLeft": 0}
                return {"ok": False, "error": "wrong-pin", "triesLeft": 5 - u["tries"]}
        elif not (pin.isdigit() and len(pin) == pin_length(u["role"])):
            return {"ok": False, "error": "bad-pin", "pinLength": pin_length(u["role"])}
        u.update(pin=pin, invite="", inviteExpires=0, inviteResets=False, tries=0, lockedUntil=0)
        return start_session(db, u, req)
    if action == "upgrade":  # a phone from before logins: logs in as the worker it already was
        u = next((x for x in users if x.get("active") and x["role"] != "admin" and can(x, "worker") and x["name"].lower() == str(req.get("worker") or "").strip().lower()), None)
        return start_session(db, u, req) if u else {"ok": False, "error": "login-needed"}
    if action == "logout":
        db["logins"].pop(req.get("token"), None)
        return {"ok": True}
    if action == "listPeople":
        return list_people(db)
    if action == "savePerson":
        pid = req.get("id")
        u = next((x for x in users if x["id"] == pid), None) if pid else None
        if pid and not u:
            return {"ok": False, "error": "unknown-user"}
        name = str(req.get("name", u["name"] if u else "")).strip()
        if not name:
            return {"ok": False, "error": "no-name"}
        if any(x is not u and x["name"].lower() == name.lower() for x in users):
            return {"ok": False, "error": "name-taken"}
        new = u or {"id": "u%d" % (len(users) + 1), "role": "worker", "pin": "", "active": True, "name_hi": ""}
        old_role = new["role"]
        new["name"] = name
        if "name_hi" in req:
            new["name_hi"] = str(req.get("name_hi") or "")
        if "role" in req:
            new["role"] = role_of(req["role"])
        if "active" in req:
            new["active"] = req["active"] is not False
        if not any(x.get("active") and x["role"] == "admin" for x in (users if u else users + [new])):
            new["role"], new["active"] = old_role, True
            return {"ok": False, "error": "last-admin"}
        if u is None:
            users.append(new)
        new_pin = bool(u) and pin_length(old_role) != pin_length(new["role"])
        if new_pin:
            new["pin"] = ""
        if not new["active"] or new_pin:
            for t in [t for t, p in db["logins"].items() if p["userId"] == new["id"] and p["phoneId"] != who[1]["phoneId"]]:
                del db["logins"][t]
        return dict(list_people(db), saved=new["id"])
    if action == "makeInvite":
        u = next((x for x in users if x["id"] == req.get("id")), None)
        if not u:
            return {"ok": False, "error": "unknown-user"}
        if not u.get("active"):
            return {"ok": False, "error": "not-active"}
        code = "%06d" % random.randint(0, 999999)
        u.update(invite=code, inviteExpires=now + 48 * 3600, inviteResets=req.get("resetPin") is True and bool(u.get("pin")))
        expires = datetime.datetime.utcfromtimestamp(u["inviteExpires"]).isoformat() + "Z"
        return dict(list_people(db), code=code, person=me(u), expires=expires)
    if action == "revokePhone":
        if req.get("phoneId") == who[1]["phoneId"]:
            return {"ok": False, "error": "own-phone"}
        hit = [p for p in db["logins"].values() if p["phoneId"] == req.get("phoneId")]
        if not hit:
            return {"ok": False, "error": "unknown-phone"}
        for p in hit:
            p["revoked"] = True
        return list_people(db)
    return None


def refuse_entry(e, old, who):
    u = who[0]
    if u["role"] == "admin":
        return ""
    kinds = [e.get("type")] + ([old.get("type")] if old else [])
    if "stock" in kinds:
        if not can(u, "inventory") or any(k != "stock" for k in kinds):
            return "admin-only"
    is_sale = e.get("type") == "sale" or bool(old and old.get("type") == "sale")
    if "stock" not in kinds and not can(u, "sales" if is_sale else "worker"):
        return "wrong-role"
    if not old:
        return ""
    if (old.get("userId") or "") != u["id"] and not (not old.get("userId") and old.get("worker") == u["name"]):
        return "not-yours"
    today = datetime.date.today().isoformat()
    if old.get("date") != today and str(old.get("createdAt", ""))[:10] != today:
        return "too-old"
    return ""


# ---- sales and prices (the same rules as google-sheet/server.js) ----
def money(v):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return ""
    return "" if n < 0 else round(n, 2)


def sales_db(db):
    db.setdefault("sales", {})
    db.setdefault("prices", {"product": {}, "material": {}})
    db.setdefault("customers", [])
    db.setdefault("customerPrices", {})
    return db


def find_customer(db, name):
    return next((c for c in db["customers"] if c.lower() == str(name).strip().lower()), None)


def sales_lists(db):
    sales_db(db)
    return {"customers": list(db["customers"]), "units": {k: v["unit"] for k, v in db["prices"]["product"].items() if v.get("unit")}}


def prices_view(db):
    sales_db(db)
    cfg = sheet_config(db)
    pp, mp = db["prices"]["product"], db["prices"]["material"]
    return {
        "ok": True,
        "products": [{"name": p["name"], "name_hi": p.get("name_hi", ""), "color": p.get("color", ""), "category": p.get("category", ""),
                      "unit": pp.get(p["name"], {}).get("unit") or "kg", "sell": pp.get(p["name"], {}).get("sell", ""), "cost": pp.get(p["name"], {}).get("cost", "")}
                     for p in cfg.get("products", [])],
        "materials": [{"code": m["code"], "name": m.get("name", m["code"]), "name_hi": m.get("name_hi", ""), "unit": m.get("unit") or "kg",
                       "cost": mp.get(m["code"], {}).get("cost", "")} for m in cfg.get("materials", [])],
        "customers": [{"name": c, "prices": db["customerPrices"].get(c, {})} for c in db["customers"]],
        "config": cfg,
    }


def handle_prices(db, action, req):
    sales_db(db)
    cfg = sheet_config(db)
    if action == "prices":
        return prices_view(db)
    if action == "savePrice":
        kind = "material" if req.get("kind") == "material" else "product"
        name = str(req.get("name") or "").strip()
        names = [m["code"] for m in cfg.get("materials", [])] if kind == "material" else [p["name"] for p in cfg.get("products", [])]
        if name not in names:
            return {"ok": False, "error": "unknown-item"}
        old = db["prices"][kind].get(name, {})
        new = {"cost": money(req["cost"] if "cost" in req else old.get("cost", ""))}
        if kind == "product":
            new["unit"] = (str(req["unit"] if "unit" in req else old.get("unit") or "kg").strip()[:12]) or "kg"
            new["sell"] = money(req["sell"] if "sell" in req else old.get("sell", ""))
        db["prices"][kind][name] = new
        return prices_view(db)
    if action == "saveCustomer":
        name = str(req.get("name") or "").strip()[:60]
        was = str(req.get("was") or "").strip()
        if not name:
            return {"ok": False, "error": "no-name"}
        old = find_customer(db, was) if was else None
        if was and not old:
            return {"ok": False, "error": "unknown-customer"}
        if any(c != old and c.lower() == name.lower() for c in db["customers"]):
            return {"ok": False, "error": "name-taken"}
        prices = req.get("prices") if isinstance(req.get("prices"), dict) else None
        if old:
            kept = db["customerPrices"].pop(old, {})
            db["customers"][db["customers"].index(old)] = name
            db["customerPrices"][name] = kept
        else:
            db["customers"].append(name)
        if prices is not None:
            products = [p["name"] for p in cfg.get("products", [])]
            db["customerPrices"][name] = {k: money(v) for k, v in prices.items() if k in products and money(v) != ""}
        out = prices_view(db)
        out["saved"] = name
        return out
    if action == "deleteCustomer":
        c = find_customer(db, req.get("name"))
        if not c:
            return {"ok": False, "error": "unknown-customer"}
        db["customers"].remove(c)
        db["customerPrices"].pop(c, None)
        return prices_view(db)
    return None


def save_sale(db, e, old, u):
    """Fills in the customer, unit, price and amount, as the sheet does."""
    customer = str(e.get("customer") or "").strip()[:60]
    known = find_customer(db, customer)
    if known:
        customer = known
    elif customer and e.get("status") != "deleted":
        db["customers"].append(customer)
    item = db["prices"]["product"].get(e.get("product"), {})
    own = db["customerPrices"].get(customer, {}).get(e.get("product"))
    if old and old.get("price") not in ("", None) and old.get("product") == e.get("product") and str(old.get("customer", "")).lower() == customer.lower():
        price = old["price"]
    else:
        price = own if own is not None else item.get("sell", "")
    qty = max(0.0, float(e.get("qty") or 0))
    e.update(customer=customer, qty=qty, unit=item.get("unit") or "kg", price=price, amount="" if price == "" else round(price * qty, 2))


def handle_mock(req):
    if req.get("action") in ("checkInvite", "join"):  # a 6-digit code is enough; join sends the key back
        with LOCK:
            db = load_db()
            out = handle_people(db, req.get("action"), req, None)
            save_db(db)
        return dict(out, key=TEST_KEY) if out.get("ok") and req.get("action") == "join" else out
    if req.get("key") != TEST_KEY:
        return {"ok": False, "error": "bad-key"}
    action = req.get("action")
    if action == "ping":
        return {"ok": True, "sheetName": "Test sheet on this computer", "products": len(sheet_config().get("products", [])), "version": FAKE_VERSION}
    with LOCK:
        db = load_db()
        who = session(db, req.get("token"))
        if action not in ("hello", "findPin", "login", "checkInvite", "join", "upgrade"):
            if not who:
                return {"ok": False, "error": "login-needed"}
            if (action in ADMIN_ACTIONS and who[0]["role"] != "admin") or (action == "stock" and not can(who[0], "inventory")):
                return {"ok": False, "error": "admin-only", "me": me(who[0])}
        out = handle_people(db, action, req, who)
        if out is None:
            out = handle_prices(db, action, req)
        if out is not None:
            save_db(db)
            if who and out.get("ok"):
                out["me"] = me(who[0])
            return out
    if action == "sync":
        saved, rejected = [], []
        with LOCK:
            db = load_db()
            u, login = who
            for e in req.get("entries") or []:
                eid = e.get("id")
                if not eid:
                    continue
                is_sale = e.get("type") == "sale"
                table = sales_db(db)["sales"] if is_sale else db["entries"]
                old = table.get(eid)
                if old is not None and str(e.get("updatedAt", "")) <= str(old.get("updatedAt", "")):
                    saved.append(eid)
                    continue
                why = refuse_entry(e, old, who)
                if why:
                    rejected.append({"id": eid, "error": why})
                    continue
                if u["role"] != "admin":
                    e.update(worker=u["name"], userId=u["id"])
                else:
                    owner = next((x for x in people(db) if x["id"] == (e.get("userId") or (old or {}).get("userId"))), None)
                    e.update(userId=owner["id"] if owner else u["id"], worker=owner["name"] if owner else (e.get("worker") or u["name"]))
                e.update(sentBy=u["name"], phoneId=login["phoneId"])
                if is_sale:
                    save_sale(db, e, old, u)
                table[eid] = e
                saved.append(eid)
            login.update(lastSync=now_text(), phone=req.get("phone") or login.get("phone", ""), appVersion=req.get("appVersion") or login.get("appVersion", ""))
            db["phones"][login["phoneId"]] = {"phone": login.get("phone", ""), "lastSync": login["lastSync"], "worker": u["name"], "appVersion": login.get("appVersion", "")}
            save_db(db)
        out = {"ok": True, "saved": saved, "rejected": rejected, "config": config_for(u, db), "version": FAKE_VERSION,
               "serverTime": datetime.datetime.utcnow().isoformat() + "Z", "me": me(u)}
        if can(u, "sales"):
            out["sales"] = sales_lists(db)  # customer names and units, never a price
        return out
    if action == "report" and req.get("period") in ("month", "year"):
        # Month or year: the real Sheet adds the totals up itself; this mock sends the
        # entries and the phone adds them up with the same code (buildPeriodReport).
        period = req["period"]
        today = datetime.date.today().isoformat()
        key = str(req.get("periodKey") or "")
        if not re.match(r"^\d{4}-(0[1-9]|1[0-2])$" if period == "month" else r"^\d{4}$", key):
            key = today[:7] if period == "month" else today[:4]
        db = load_db()
        cfg = sheet_config(db)
        entries = [e for e in db["entries"].values() if str(e.get("date", "")).startswith(key)]
        end = min(today, key + "-31" if period == "month" else key + "-12-31")
        stock = compute_stock(list(db["entries"].values()), cfg, end) if key <= today[:len(key)] else None
        return {"ok": True, "period": period, "periodKey": key, "entries": entries, "config": cfg, "stock": stock, "today": today}
    if action == "report":
        day = str(req.get("day") or datetime.date.today().isoformat())
        month = day[:7]
        db = load_db()
        cfg = sheet_config(db)
        entries = [e for e in db["entries"].values() if str(e.get("date", "")).startswith(month)]
        stock = compute_stock(list(db["entries"].values()), cfg, day)
        return {"ok": True, "entries": entries, "phones": list(db["phones"].values()), "config": cfg, "stock": stock, "today": datetime.date.today().isoformat()}
    if action == "savePlanning":
        db = load_db()
        db.setdefault("plan", {"global": {}, "materials": {}})
        def num(v):
            if v in ("", None):
                return ""
            try:
                n = float(v)
            except (TypeError, ValueError):
                return None
            return None if n < 0 else n
        for k, v in (req.get("global") or {}).items():
            if k in PLAN_KEYS:
                n = num(v)
                if n is None or (k == "serviceLevel" and n != "" and not 50 <= n < 100):
                    return {"ok": False, "error": "bad-number"}
                db["plan"]["global"][k] = "" if n == "" else str(n).rstrip("0").rstrip(".")
        if req.get("material"):
            own = db["plan"]["materials"].setdefault(req["material"], {})
            for k in ("leadTime", "orderCost"):
                if k in req:
                    n = num(req[k])
                    if n is None:
                        return {"ok": False, "error": "bad-number"}
                    own[k] = "" if n == "" else str(n).rstrip("0").rstrip(".")
        save_db(db)
        action = "planning"
    if action == "planning":
        # The real Sheet sends the worked-out plan; this mock sends the entries and the
        # typed values, and the app works it out with the same code (planning-data.js).
        db = load_db()
        cfg = sheet_config(db)
        today = datetime.date.today().isoformat()
        plan = db.get("plan") or {"global": {}, "materials": {}}
        prices = (db.get("prices") or {}).get("material", {})
        own = {}
        for m in cfg.get("materials", []):
            mine = plan["materials"].get(m["code"], {})
            own[m["code"]] = {"leadTime": mine.get("leadTime", ""), "orderCost": mine.get("orderCost", ""),
                              "unitCost": (prices.get(m["code"]) or {}).get("cost", "")}
        return {"ok": True, "today": today, "config": cfg, "stock": compute_stock(list(db["entries"].values()), cfg, today),
                "entries": list(db["entries"].values()), "planRaw": {k: plan["global"].get(k, "") for k in PLAN_KEYS}, "planOwn": own}
    if action == "stock":
        db = load_db()
        cfg = sheet_config(db)
        today = datetime.date.today().isoformat()
        entries = list(db["entries"].values())
        stock, finished = compute_stock(entries, cfg, today), compute_finished(entries + list(sales_db(db)["sales"].values()), cfg)
        if who[0]["role"] != "admin":
            stock, finished = [in_out_only(r) for r in stock], [in_out_only(r) for r in finished]
        return {"ok": True, "stock": stock, "finished": finished, "config": config_for(who[0], db), "today": today}
    if action == "setLowStock":
        code = str(req.get("material") or "")
        value = req.get("value")
        try:
            value = 0 if value in ("", None) else float(value)
        except (TypeError, ValueError):
            return {"ok": False, "error": "bad-number"}
        if value < 0:
            return {"ok": False, "error": "bad-number"}
        with LOCK:
            db = load_db()
            if code not in [m.get("code") for m in sheet_config(db).get("materials", [])]:
                return {"ok": False, "error": "unknown-material"}
            if value:
                db["lowStock"][code] = value
            else:
                db["lowStock"].pop(code, None)
            save_db(db)
        cfg = sheet_config(db)
        today = datetime.date.today().isoformat()
        return {"ok": True, "config": cfg, "stock": compute_stock(list(db["entries"].values()), cfg, today), "today": today}
    if action == "saveProduct":
        name = str(req.get("name") or "").strip()
        if not name:
            return {"ok": False, "error": "no-name"}
        recipe = {}
        for code, value in (req.get("recipe") or {}).items():
            try:
                v = float(value)
            except (TypeError, ValueError):
                return {"ok": False, "error": "bad-amount"}
            if v < 0:
                return {"ok": False, "error": "bad-amount"}
            if v > 0:
                recipe[code] = v
        if not recipe:
            return {"ok": False, "error": "no-amounts"}
        with LOCK:
            cfg = raw_config()
            products = cfg.setdefault("products", [])
            found = next((p for p in products if str(p.get("name", "")).lower() == name.lower()), None)
            row = found if found is not None else {"color": ""}
            row.update({
                "name": name,
                "name_hi": req.get("name_hi", ""),
                "batchNote": req.get("batchNote", ""),
                "batchNote_hi": req.get("batchNote_hi", ""),
                "category": req.get("category", ""),
                "recipe": recipe,
            })
            if found is None:
                products.append(row)
            save_raw_config(cfg)
            db = load_db()
        return {"ok": True, "created": found is None, "config": sheet_config(db)}
    if action == "deleteProduct":
        name = str(req.get("name") or "").strip()
        with LOCK:
            cfg = raw_config()
            kept = [p for p in cfg.get("products", []) if str(p.get("name", "")).lower() != name.lower()]
            if len(kept) == len(cfg.get("products", [])):
                return {"ok": False, "error": "unknown-product"}
            cfg["products"] = kept
            save_raw_config(cfg)
            db = load_db()
        return {"ok": True, "config": sheet_config(db)}
    return {"ok": False, "error": "unknown-action"}


def view_page():
    db = load_db()
    rows = sorted(db["entries"].values(), key=lambda e: (e.get("date", ""), e.get("time", "")), reverse=True)
    esc = lambda v: html.escape("" if v is None else str(v))

    def lines(e):
        return ", ".join("%s %s %s" % (l.get("material"), l.get("qty"), l.get("unit", "")) for l in e.get("lines") or [])

    trs = "".join(
        "<tr class='%s'><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>"
        % (
            "del" if e.get("status") == "deleted" else "",
            esc(e.get("date")), esc(e.get("time")), esc(e.get("type")), esc(e.get("product")), esc(e.get("batches")),
            esc(e.get("material")), esc(e.get("qty")), esc(e.get("reason")), esc(lines(e)),
            esc(e.get("worker")) + " / " + esc(e.get("phone")), esc((e.get("status") or "").upper()),
        )
        for e in rows
    )
    phones = "".join(
        "<tr><td>%s</td><td>%s</td><td>%s</td></tr>" % (esc(p.get("phone")), esc(p.get("lastSync")), esc(p.get("worker")))
        for p in db["phones"].values()
    )
    stock = compute_stock(list(db["entries"].values()), sheet_config(db), datetime.date.today().isoformat())
    stock_rows = "".join(
        "<tr class='%s'><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>"
        % ("low" if r["low"] else "", esc(r["code"]), esc(r["since"] or "not counted yet"), esc(r["added"]), esc(r["removed"]),
           esc(r["used"]), esc(r["wasted"]), esc(r["left"] if r["tracked"] else ""), esc(r["lowStock"] or ""))
        for r in stock
    )
    status = "OFF (phones can't reach it)" if STATE["offline"] else "ON"
    return """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test sheet</title><style>
body{font-family:system-ui,sans-serif;margin:16px;color:#0f172a;background:#fff}
table{border-collapse:collapse;width:100%%;font-size:14px;margin-bottom:24px}
th,td{border:1px solid #cbd5e1;padding:5px 7px;text-align:left;vertical-align:top}
th{background:#f1f5f9} tr.low td{background:#fef2f2;color:#b91c1c} tr.del td{color:#94a3b8;text-decoration:line-through}
form{display:inline-block;margin-right:8px} button{font-size:15px;padding:8px 12px;border-radius:8px;border:1px solid #94a3b8;background:#f8fafc;cursor:pointer}
.box{padding:10px 12px;border-radius:8px;background:#f1f5f9;margin-bottom:14px}
</style></head><body>
<h1>Pretend Google Sheet</h1>
<div class="box">Internet for phones: <b>%s</b> &nbsp;
<form method="post" action="/mock-sheet/admin"><input type="hidden" name="do" value="toggle"><button>Switch %s</button></form>
<form method="post" action="/mock-sheet/admin" onsubmit="return confirm('Clear all test data?')"><input type="hidden" name="do" value="clear"><button>Clear test data</button></form>
<a href="/mock-sheet/view">Refresh</a></div>
<h2>Entries (%d)</h2>
<table><tr><th>Date</th><th>Time</th><th>Type</th><th>Product</th><th>Batches</th><th>Material</th><th>Qty</th><th>Reason</th><th>Raw material</th><th>Worker / Phone</th><th>Status</th></tr>%s</table>
<h2>Stock</h2>
<table><tr><th>Material</th><th>Counted since</th><th>Added</th><th>Removed</th><th>Used</th><th>Wasted</th><th>Left</th><th>Alert below</th></tr>%s</table>
<h2>Phones</h2><table><tr><th>Phone</th><th>Last sync</th><th>Worker</th></tr>%s</table>
</body></html>""" % (status, "on" if STATE["offline"] else "off", len(rows), trs, stock_rows, phones)


class Handler(SimpleHTTPRequestHandler):
    extensions_map = dict(
        SimpleHTTPRequestHandler.extensions_map,
        **{".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".png": "image/png"}
    )

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=APP_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "/mock-sheet" in (self.path or ""):
            super().log_message(fmt, *args)

    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_html(self, text):
        body = text.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/admin":  # clean address, same as Cloudflare
            self.path = "/admin.html" + self.path[len("/admin"):]
        if path.startswith("/mock-sheet/view"):
            return self.send_html(view_page())
        if path == "/mock-sheet":
            return self.send_json({"ok": True, "app": "Prism test sheet", "note": "Phones talk to this link with POST."})
        return super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else b""
        if path == "/mock-sheet/admin":
            form = body.decode("utf-8")
            if "do=toggle" in form:
                STATE["offline"] = not STATE["offline"]
            elif "do=clear" in form:
                with LOCK:
                    save_db({"entries": {}, "phones": {}, "lowStock": {}})  # people and logins start over too
            self.send_response(303)
            self.send_header("Location", "/mock-sheet/view")
            self.end_headers()
            return
        if path != "/mock-sheet":
            return self.send_error(404)
        if STATE["offline"]:
            return self.send_error(503, "Pretending the internet is off")
        try:
            req = json.loads(body.decode("utf-8") or "{}")
        except ValueError:
            return self.send_json({"ok": False, "error": "bad-json"})
        self.send_json(handle_mock(req))


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # no packet is sent; this just picks the Wi-Fi address
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


def main():
    ap = argparse.ArgumentParser(description="Prism local test server")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--lan", action="store_true", help="also allow phones on the same Wi-Fi")
    args = ap.parse_args()
    host = "0.0.0.0" if args.lan else "127.0.0.1"
    server = ThreadingHTTPServer((host, args.port), Handler)
    print("Prism test server is running.")
    print("  App on this Mac:   http://localhost:%d" % args.port)
    print("  Pretend sheet:     http://localhost:%d/mock-sheet/view" % args.port)
    if args.lan:
        ip = lan_ip()
        if ip:
            print("  On a phone (same Wi-Fi): http://%s:%d" % (ip, args.port))
    print("Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
