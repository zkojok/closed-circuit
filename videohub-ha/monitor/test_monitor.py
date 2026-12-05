"""Offline test: python test_monitor.py <dir with ok.mp4 black.mp4 frozen.mp4>"""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from stream_monitor import check_stream, Monitor
d = sys.argv[1]
exp = {"ok.mp4": "ok", "black.mp4": "black", "frozen.mp4": "frozen", "missing.mp4": "no_signal"}
for f, e in exp.items():
    got = check_stream(os.path.join(d, f), sample=8)
    print(f, got); assert got[0] == e, (f, got)

class C:
    def __init__(s): s.p = []
    def publish(s, t, v, retain=False): s.p.append((t, v))
c = C(); seq = iter(["ok", "black", "black", "ok"])
m = Monitor(c, [{"name": "Feed 2", "url": "x"}], fails=2)
s = m.streams[0]
for st in ["ok", "black", "black", "ok"]:
    m.apply(s, st, "")
states = [v for t, v in c.p if t.endswith("/state")]
print(states); assert states == ["ok", "black", "ok"], states   # one black blip ignored, 2 in a row reported
m.publish_discovery()
assert any("binary_sensor" in t for t, _ in c.p)
print("ALL OK")
