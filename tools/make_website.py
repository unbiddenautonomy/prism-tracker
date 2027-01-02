#!/usr/bin/env python3
"""Builds the website copy of the app for Cloudflare Pages.

    python3 tools/make_website.py

Makes:
  site/                 the files to upload
  prism-website.zip     the same files zipped (Cloudflare accepts the zip)

Safety: every file on a website can be downloaded by anyone who has the link.
So the website copy of config.json NEVER has the recipes, the worker names or
the secret key, and there is no switch to put them there. It does carry the
Sheet link, which is harmless without the key. Phones receive the recipes from
the Google Sheet after logging in, and the admin's Recipes screen is where
products are added and changed.
"""
import json
import os
import shutil
import time
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "app")
SITE = os.path.join(ROOT, "site")
ZIP = os.path.join(ROOT, "prism-website.zip")

# The live Sheet web app (Apps Script /exec link). Only the website gets it, so
# the local dev server keeps using its pretend sheet. If the script is deployed
# under a new link, change it here.
SHEET_URL = "https://script.google.com/macros/s/AKfycbwJ5RhqKU-hZ3xmo1fTb2AdULoDmFl4eQiO8q2sElzeIRigEJNgNvCqtYoJMZOGuzGa4g/exec"

HEADERS = """/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  X-Robots-Tag: noindex, nofollow
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://script.google.com https://script.googleusercontent.com; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'

/sw.js
  Cache-Control: no-cache

/*.html
  Cache-Control: no-cache

/config.json
  Cache-Control: no-cache
"""


def main():
    if os.path.exists(SITE):
        shutil.rmtree(SITE)
    shutil.copytree(APP, SITE, ignore=shutil.ignore_patterns(".DS_Store", "*.tmp"))

    # 1. config.json without recipes or keys
    path = os.path.join(SITE, "config.json")
    with open(path, encoding="utf-8") as f:
        cfg = json.load(f)
    safe = {
        "_help": "Website copy. The recipes, the worker names and the Sheet key are NOT here on purpose: anyone with the link can download this file. The Sheet link is here; phones receive the rest from the Sheet after logging in.",
        "appName": cfg.get("appName", "Prism"),
        # The Sheet link is safe to publish: without the key it only answers with
        # the script version. Shipping it means a phone only needs the key.
        "sheet": {"url": SHEET_URL, "key": ""},
        "categoryColors": cfg.get("categoryColors", {}),
        # Raw material codes only: they are on the phones' own screens anyway.
        "materials": cfg.get("materials", []),
        # Never published. Products come from the Sheet, and the admin's
        # Recipes screen is where they are added and changed.
        "products": [],
        "workers": [],
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(safe, f, ensure_ascii=False, indent=2)

    # 2. new offline-cache version for every upload
    sw = os.path.join(SITE, "sw.js")
    with open(sw, encoding="utf-8") as f:
        text = f.read()
    version = "prism-" + time.strftime("%Y%m%d-%H%M%S")
    assert "const VERSION = 'prism-dev';" in text
    with open(sw, "w", encoding="utf-8") as f:
        f.write(text.replace("const VERSION = 'prism-dev';", "const VERSION = '%s';" % version))

    # Phones only ever get the files listed in sw.js, so a file missing from that list
    # would break the app offline and half-way through an update.
    for base, _dirs, files in os.walk(APP):
        for name in files:
            if name.endswith((".js", ".css")) and name != "sw.js":
                rel = "./" + os.path.relpath(os.path.join(base, name), APP).replace(os.sep, "/")
                assert "'%s'" % rel in text, rel + " is missing from CORE in app/sw.js"

    # 3. security + caching rules for Cloudflare
    with open(os.path.join(SITE, "_headers"), "w", encoding="utf-8") as f:
        f.write(HEADERS)
    # The link is meant to be shared with the phones, not found in a search.
    with open(os.path.join(SITE, "robots.txt"), "w", encoding="utf-8") as f:
        f.write("User-agent: *\nDisallow: /\n")

    # 4. final safety check
    with open(path, encoding="utf-8") as f:
        check = json.load(f)
    assert not check["products"], "recipes must not be on the website"
    assert not check["workers"], "worker names must not be on the website"
    assert not check["sheet"]["key"], "the secret key must not be on the website"

    # 5. zip
    if os.path.exists(ZIP):
        os.remove(ZIP)
    count = 0
    with zipfile.ZipFile(ZIP, "w", zipfile.ZIP_DEFLATED) as z:
        for base, _dirs, files in os.walk(SITE):
            for name in sorted(files):
                full = os.path.join(base, name)
                z.write(full, os.path.relpath(full, SITE))
                count += 1
    size_kb = os.path.getsize(ZIP) // 1024
    print("Website ready: site/ (%d files), prism-website.zip (%d KB), version %s" % (count, size_kb, version))
    print("Not included, and cannot be: recipes, worker names, secret key.")


if __name__ == "__main__":
    main()
