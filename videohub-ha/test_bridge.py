"""Offline test: fake Videohub (TCP) + fake MQTT client. Run: python test_bridge.py"""
import json, socket, threading, time
from videohub_bridge import Videohub, Bridge, parse_outputs

PRELUDE = (
    "PROTOCOL PREAMBLE:\nVersion: 2.8\n\n"
    "VIDEOHUB DEVICE:\nDevice present: true\nModel name: Blackmagic Videohub 40x40 12G\n"
    "Unique ID: 094FB315F5F24711A48EF5EBEF9E0ECE\nVideo inputs: 4\nVideo outputs: 3\n\n"
    "INPUT LABELS:\n0 Cam 1\n1 Cam 2\n2 Cam 3\n3 Cam 4\n\n"
    "OUTPUT LABELS:\n0 Lobby TV\n1 Studio\n2 Rec\n\n"
    "VIDEO OUTPUT ROUTING:\n0 0\n1 1\n2 2\n\n"
    "END PRELUDE:\n\n"
)

def fake_hub(srv, log):
    conn, _ = srv.accept()
    conn.sendall(PRELUDE.encode())
    buf = ""
    while True:
        d = conn.recv(4096)
        if not d: break
        buf += d.decode()
        while "\n\n" in buf:
            blk, buf = buf.split("\n\n", 1)
            log.append(blk)
            if blk.startswith("VIDEO OUTPUT ROUTING:"):
                conn.sendall(b"ACK\n\n")
                conn.sendall((blk + "\n\n").encode())  # device echoes the change

class FakeMQTT:
    def __init__(self): self.pub = []
    def publish(self, t, p, qos=0, retain=False): self.pub.append((t, p))
    def last(self, t): return [p for tt, p in self.pub if tt == t][-1]

srv = socket.socket(); srv.bind(("127.0.0.1", 0)); srv.listen(1)
cmds = []
threading.Thread(target=fake_hub, args=(srv, cmds), daemon=True).start()

mq = FakeMQTT()
hub = Videohub("127.0.0.1", srv.getsockname()[1])
br = Bridge(hub, mq, outputs=parse_outputs("1-2"))
hub.on_event = br.on_hub_event
threading.Thread(target=hub.run_forever, daemon=True).start()

for _ in range(50):
    if hub.connected: break
    time.sleep(0.1)
assert hub.connected, "did not connect"
assert mq.last("videohub/status") == "online"
assert mq.last("videohub/out/1/state") == "01 - Cam 1"
assert mq.last("videohub/out/2/state") == "02 - Cam 2"
assert not any(t == "videohub/out/3/state" for t, _ in mq.pub), "output 3 should be hidden"
disc = [json.loads(p) for t, p in mq.pub if t.endswith("/config")]
assert len(disc) == 2 and disc[0]["options"][3] == "04 - Cam 4"
assert disc[0]["name"] == "Out 01 Lobby TV"

# command from HA dropdown -> router -> readback
br.handle_message("videohub/out/1/set", "03 - Cam 3")
time.sleep(0.5)
assert cmds[-1] == "VIDEO OUTPUT ROUTING:\n0 2", cmds
assert mq.last("videohub/out/1/state") == "03 - Cam 3"

# JSON route topic, 1-based
br.handle_message("videohub/route/set", '{"output": 2, "input": 4}')
time.sleep(0.5)
assert cmds[-1] == "VIDEO OUTPUT ROUTING:\n1 3"
assert mq.last("videohub/out/2/state") == "04 - Cam 4"

# bad input is ignored, not sent
n = len(cmds)
br.handle_message("videohub/out/1/set", "99 - nope")
br.handle_message("videohub/out/3/set", "01 - Cam 1")  # hidden output
time.sleep(0.3)
assert len(cmds) == n
print("ALL OK")
