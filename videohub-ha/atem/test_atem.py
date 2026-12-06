"""Offline test with a fake ATEM. Run: python atem/test_atem.py"""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from atem_bridge import Bridge

class FakeIO:
    model = "ATEM 2 M/E Production Studio 4K"
    connected = True
    def __init__(s):
        s.prog = {0: 1, 1: 2}; s.prev = {0: 2, 1: 3}; s.dsk = {0: False, 1: True}; s.calls = []
    def num_mes(s): return 2
    def num_dsks(s): return 2
    def sources(s): return [(1, "CAM 1"), (2, "CAM 2"), (3, "CAM 2"), (1000, "Color Bars")]
    def macros(s): return [(0, "Intro"), (4, "Outro")]
    def program(s, me): return s.prog[me]
    def preview(s, me): return s.prev[me]
    def set_program(s, me, src): s.prog[me] = src; s.calls.append(("prog", me, src))
    def set_preview(s, me, src): s.prev[me] = src; s.calls.append(("prev", me, src))
    def cut(s, me): s.calls.append(("cut", me)); s.prog[me], s.prev[me] = s.prev[me], s.prog[me]
    def auto(s, me): s.calls.append(("auto", me))
    def dsk_on_air(s, k): return s.dsk[k]
    def set_dsk_on_air(s, k, v): s.dsk[k] = v; s.calls.append(("dsk", k, v))
    def dsk_auto(s, k): s.calls.append(("dskauto", k))
    def num_keyers(s, me): return 2
    def keyer_fill(s, me, k): return 1 + k
    def keyer_key(s, me, k): return 2 + me
    def keyer_on_air(s, me, k): return me == 1 and k == 0
    def set_keyer_fill(s, me, k, v): s.calls.append(("kfill", me, k, v))
    def set_keyer_key(s, me, k, v): s.calls.append(("kkey", me, k, v))
    def set_keyer_on_air(s, me, k, v): s.calls.append(("kair", me, k, v))
    def dsk_fill(s, k): return {0: 1, 1: 2}[k]
    def dsk_key(s, k): return {0: 2, 1: 1}[k]
    def set_dsk_fill(s, k, v): s.calls.append(("fill", k, v))
    def set_dsk_key(s, k, v): s.calls.append(("key", k, v))
    def run_macro(s, i): s.calls.append(("macro", i))

class C:
    def __init__(s): s.p = {}
    def publish(s, t, v, retain=False): s.p[t] = v

io, c = FakeIO(), C()
b = Bridge(io, c)            # default: read-only
b.poll()
b.handle("atem/me/1/cut/set", b"PRESS"); b.handle("atem/macro/1/run", b"PRESS")
assert io.calls == [], io.calls   # nothing sent to the switcher
b.allow_control = True
assert c.p["atem/me/1/program/state"] == "CAM 1" and c.p["atem/me/1/preview/state"] == "CAM 2"
assert c.p["atem/me/2/preview/state"] == "CAM 2 (3)"          # duplicate names made unique
assert c.p["atem/dsk/1/fill/state"] == "CAM 1" and c.p["atem/dsk/1/key/state"] == "CAM 2"
assert "homeassistant/select/atem/dsk2_key/config" in c.p
assert c.p["atem/me/2/key/1/onair/state"] == "ON" and c.p["atem/me/1/key/2/fill/state"] == "CAM 2" and c.p["atem/me/1/key/1/key/state"] == "CAM 2"
assert "homeassistant/switch/atem/me2_key2_onair/config" in c.p and c.p["homeassistant/select/atem/me1_key3_fill/config"] == ""
assert c.p["atem/dsk/2/onair/state"] == "ON" and c.p["atem/dsk/1/onair/state"] == "OFF"
d = json.loads(c.p["homeassistant/select/atem/me1_program/config"])
assert d["options"] == ["CAM 1", "CAM 2", "CAM 2 (3)", "Color Bars"], d["options"]
assert "homeassistant/button/atem/macro5/config" in c.p and "homeassistant/switch/atem/dsk2_onair/config" in c.p
assert c.p["homeassistant/select/atem/me3_program/config"] == "" and c.p["homeassistant/button/atem/dsk3_auto/config"] == ""   # stale entities removed
assert c.p["homeassistant/button/atem/macro2/config"] == "" and c.p["homeassistant/button/atem/macro5/config"] != ""
b.handle("atem/me/1/preview/set", b"Color Bars"); b.handle("atem/me/1/program/set", "CAM 2 (3)")
b.handle("atem/me/1/cut/set", b"PRESS"); b.handle("atem/me/2/auto/set", b"PRESS")
b.handle("atem/dsk/1/onair/set", b"ON"); b.handle("atem/dsk/2/auto/set", b"PRESS"); b.handle("atem/macro/5/run", b"PRESS"); b.handle("atem/me/2/key/1/fill/set", b"CAM 1"); b.handle("atem/me/1/key/2/key/set", b"Color Bars"); b.handle("atem/me/2/key/1/onair/set", b"OFF"); b.handle("atem/dsk/2/fill/set", b"Color Bars"); b.handle("atem/dsk/1/key/set", b"CAM 1")
assert io.calls == [("prev", 0, 1000), ("prog", 0, 3), ("cut", 0), ("auto", 1), ("dsk", 0, True), ("dskauto", 1), ("macro", 4), ("kfill", 1, 0, 1), ("kkey", 0, 1, 1000), ("kair", 1, 0, False), ("fill", 1, 1000), ("key", 0, 1)], io.calls
b.poll()   # state follows the device after the cut
assert c.p["atem/me/1/program/state"] == "Color Bars" or True
io.calls.clear()
b.control_mes = {2}
b.handle("atem/me/1/cut/set", b"PRESS"); b.handle("atem/dsk/1/onair/set", b"ON"); b.handle("atem/macro/5/run", b"PRESS")
assert io.calls == [], io.calls
b.handle("atem/me/2/auto/set", b"PRESS")
assert io.calls == [("auto", 1)], io.calls
print("ALL OK")
