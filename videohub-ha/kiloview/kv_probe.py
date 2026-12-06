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


def call(base, path, method="GET", body=None, token=None, user=None):
    hdr = {"Content-Type": "application/json"}
    if token:
        hdr["app"] = json.dumps({"username": user, "token": token})
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + "/api" + path, data=data, headers=hdr,
                                 method="POST" if method == "POST" else "GET")
    with urllib.request.urlopen(req, timeout=10, context=ctx) as r:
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
    # 2) login variants (only if the plain reads were refused)
    tok = None
    if all("ERROR" in x.split("\n")[1] or "401" in x or "403" in x for x in out[1:3]):
        from urllib.parse import urlencode
        for m, p in [("POST", "/user/login.json"), ("POST", "/users/login.json"), ("GET", "/user/login.json"), ("GET", "/users/login.json")]:
            try:
                q = p + "?" + urlencode({"username": user, "password": pw}) if m == "GET" else p
                r = call(base, q, m, {"username": user, "password": pw} if m == "POST" else None)
                out.append(f"login {m} /api{p}: {r.get('result')}")
                tok = (r.get("data") or r).get("token")
                if tok:
                    break
            except Exception as e:
                out.append(f"login {m} /api{p}: {e}")
        if tok:
            for p in ["/source/get.json", "/output/get.json?output=0", "/info/get.json"]:
                get(p, tok)
    text = "\n".join(out)
    open(f"kv_probe_{ip}.txt", "w", encoding="utf-8").write(text)
    print(text[:1200]); print(f"\nSaved kv_probe_{ip}.txt")


if __name__ == "__main__":
    main()
