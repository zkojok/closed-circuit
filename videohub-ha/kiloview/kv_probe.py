#!/usr/bin/env python3
"""Kiloview Dxx decoder - READ-ONLY probe.

Logs in (POST /api/users/login, only issues a token), then reads info / outputs / source list
and writes everything to kv_probe_<ip>.txt (token, passwords and stream URLs credentials masked).
It never changes any setting.

Usage (Windows):   call windows\\config.bat & python kiloview\\kv_probe.py 192.168.0.50
Env: KV_USER (default admin), KV_PASS (default admin)
"""
import json, os, re, ssl, sys, urllib.request

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE


import http.cookiejar
_jar = http.cookiejar.CookieJar()
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_jar), urllib.request.HTTPSHandler(context=ctx))


def call(base, path, method="GET", body=None, token=None, user=None):
    hdr = {"Content-Type": "application/json"}
    if token:
        hdr["app"] = json.dumps({"username": user, "token": token})
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + "/api" + path, data=data, headers=hdr,
                                 method="POST" if method == "POST" else "GET")
    with _opener.open(req, timeout=10) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def mask(o):
    s = json.dumps(o, ensure_ascii=False, indent=1)
    s = re.sub(r'("(?:token|password|passwordAgain)"\s*:\s*)"[^"]*"', r'\1"***"', s)
    s = re.sub(r"(://[^/\s:@\"]+:)[^@/\s\"]+@", r"\1***@", s)
    return s


def main():
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(1)
    ip = sys.argv[1]
    user, pw = os.environ.get("KV_USER", "admin"), os.environ.get("KV_PASS", "admin")
    base = f"http://{ip}"
    out = [f"Kiloview legacy-API probe {ip}  (read-only GETs)"]

    def get(path, token=None):
        try:
            res = call(base, path, "GET", None, token, user)
            out.append(f"\n=== GET /api{path} ===\n" + mask(res)[:6000])
            return res
        except Exception as e:
            out.append(f"\n=== GET /api{path} === ERROR {e}")
            return None

    # 1) the paths the web page itself uses (no login header needed if the page works without it)
    for p in ["/source/get.json", "/output/get.json", "/output/get.json?output=0", "/output/get.json?output=1",
              "/info/get.json", "/sys/device/get.json", "/network/get.json", "/output/list.json", "/source/groups/list.json"]:
        get(p)
    # 2) login variants (the device answered sessionError -> it wants a login)
    tok = None
    if any("sessionError" in x for x in out[1:3]):
        from urllib.parse import urlencode
        cands = []
        for p in ["/user/login.json", "/users/login.json", "/user/login", "/users/login", "/login.json", "/system/login.json", "/auth/login.json"]:
            cands += [("POST", p), ("GET", p)]
        for m, p in cands:
            try:
                body = {"username": user, "password": pw}
                q = p + "?" + urlencode(body) if m == "GET" else p
                r = call(base, q, m, body if m == "POST" else None)
                d = r.get("data") if isinstance(r.get("data"), dict) else r
                tok = d.get("token") if isinstance(d, dict) else None
                out.append(f"login {m} /api{p}: {r.get('result')} {r.get('msg', '')} token={'yes' if tok else 'no'}")
                if str(r.get("result")).lower() == "ok":
                    break
            except Exception as e:
                out.append(f"login {m} /api{p}: {str(e)[:60]}")
        out.append("cookies: " + ", ".join(c.name for c in _jar))
        for p in ["/source/get.json", "/output/get.json?output=0", "/output/get.json?output=1", "/info/get.json"]:
            get(p, tok)
    text = "\n".join(out)
    open(f"kv_probe_{ip}.txt", "w", encoding="utf-8").write(text)
    print(text[:1200]); print(f"\nSaved kv_probe_{ip}.txt")


if __name__ == "__main__":
    main()
