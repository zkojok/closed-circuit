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
    out = [f"Kiloview probe {ip}"]
    base = None
    r = {}
    variants = [("POST", "/users/login"), ("GET", "/users/login"), ("POST", "/user/login"), ("GET", "/user/login"),
                ("POST", "/login"), ("GET", "/login"), ("POST", "/v1/users/login"), ("POST", "/system/login")]
    from urllib.parse import urlencode
    for scheme in ("http", "https"):
        b = f"{scheme}://{ip}"
        for m, p in variants:
            try:
                if m == "POST":
                    r = call(b, p, "POST", {"username": user, "password": pw})
                else:
                    r = call(b, p + "?" + urlencode({"username": user, "password": pw}), "GET")
                out.append(f"{scheme} {m} /api{p}: {str(r.get('result'))}")
                if str(r.get("result")).lower() == "ok" or (isinstance(r.get("data"), dict) and r["data"].get("token")):
                    base = b
                    break
            except Exception as e:
                out.append(f"{scheme} {m} /api{p}: {e}")
        if base:
            break
    if not base:
        open(f"kv_probe_{ip}.txt", "w").write("\n".join(out)); print("\n".join(out)); sys.exit(2)
    tok = (r.get("data") or r).get("token") if isinstance(r, dict) else None
    out.append("token received: " + ("yes" if tok else "NO"))
    calls = [("GET", "/info/get", None), ("GET", "/sys/device/get", None), ("GET", "/output/list", None),
             ("GET", "/output/get?output_id=1", None), ("POST", "/source/groups/list", {}),
             ("GET", "/network/get", None)]
    for m, p, b in calls:
        try:
            res = call(base, p, m, b, tok, user)
            out.append(f"\n=== {m} {p} ===\n" + mask(res))
        except Exception as e:
            out.append(f"\n=== {m} {p} === ERROR {e}")
    try:
        call(base, "/users/logout", "POST", {"token": tok}, tok, user)
    except Exception:
        pass
    text = "\n".join(out)
    open(f"kv_probe_{ip}.txt", "w", encoding="utf-8").write(text)
    print(text[:1500]); print(f"\nSaved kv_probe_{ip}.txt")


if __name__ == "__main__":
    main()
