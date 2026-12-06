"""Blackmagic ATEM <-> Home Assistant bridge (MQTT discovery).

Entities per M/E: Program select, Preview select, CUT + AUTO buttons.
Per DSK: On Air switch + AUTO button. One button per used macro.
Needs: pip install PyATEMMax paho-mqtt
"""
import argparse, json, logging, os, re, threading, time

log = logging.getLogger("atem")
STATUS = "atem/status"


class AtemIO:
    """Thin adapter over PyATEMMax so the bridge logic can be tested with a fake."""
    def __init__(self, host, dsks=None):
        import PyATEMMax
        self.sw = PyATEMMax.ATEMMax()
        self.host = host
        self.all_sources = os.environ.get("ATEM_ALL_SOURCES", "") in ("1", "true", "yes")
        self.dsks = dsks   # override: the library can misreport the DSK count
        self.A = PyATEMMax

    def connect(self):
        """Connect and wait; retry the handshake every 15 s and say we are still waiting."""
        tries = 0
        while True:
            tries += 1
            self.sw.connect(self.host)
            t0 = time.time()
            while time.time() - t0 < 15:
                if self.connected:
                    time.sleep(2)   # let the initial state dump arrive
                    return
                time.sleep(0.2)
            log.warning("no answer from the ATEM yet (attempt %d): model=%r mEs=%r handshakeStarted=%r - retrying",
                        tries, self.sw.atemModel, self.sw.topology.mEs, getattr(self.sw, "handshakeStarted", None))
            try:
                self.sw.disconnect()
            except Exception:
                pass

    @property
    def connected(self):
        # The library's `connected` flag can stay False even while the ATEM is sending its full
        # state (seen on a Constellation HD). Treat "model + M/E count known" as connected too.
        return bool(self.sw.connected) or bool(self.sw.atemModel and self.sw.topology.mEs)
    @property
    def model(self): return str(self.sw.atemModel or "ATEM")
    def num_mes(self):
        # The topology packet is misread by the library on some firmware: count only the M/Es
        # that really report a program source (max 4).
        n = min(int(self.sw.topology.mEs or 1), 4)
        real = 0
        for me in range(n):
            try:
                if self.sw.programInput[me].videoSource.value is not None:
                    real = me + 1
            except Exception:
                break
        return real or min(n, 2)
    def num_dsks(self):
        if self.dsks is not None:
            return self.dsks
        n = int(self.sw.topology.downstreamKeyers or 0)
        return n if n <= 4 else 2   # no ATEM has more than 4; the library once reported 12

    def sources(self):
        out = []
        consts = [v for v in vars(type(self.sw.atem.videoSources)).values()
                  if isinstance(v, self.A.ATEMConstant)]
        for c in consts:
            try:
                name = self.sw.inputProperties[c].longName
            except Exception:
                continue
            if name and (self.all_sources or self._useful(int(c.value))):
                out.append((int(c.value), str(name)))
        return out

    @staticmethod
    def _useful(i):
        """Black, the numbered inputs, colour bars, colour generators, media players,
        Super Source and the M/E program buses - hides aux/clean-feed/mask/direct sources."""
        return (0 <= i <= 40 or i in (1000, 2001, 2002, 3010, 3020, 6000, 6001, 10010, 10020, 10030, 10040))

    def macros(self):
        out = []
        for i in range(100):
            try:
                p = self.sw.macro.properties[i]
            except Exception:
                break
            if p.isUsed:
                out.append((i, str(p.name)))
        return out

    def program(self, me): return self.sw.programInput[me].videoSource.value
    def preview(self, me): return self.sw.previewInput[me].videoSource.value
    def set_program(self, me, src): self.sw.setProgramInputVideoSource(me, src)
    def set_preview(self, me, src): self.sw.setPreviewInputVideoSource(me, src)
    def _me_cmd(self, cmd, me):
        # Same packet as the library's execCutME/execAutoME, but without its `connected` check
        # (that flag stays False on some switchers even though state arrives and other commands work).
        sw = self.sw
        sw._prepareCommandPacket(cmd, 4)
        sw._outBuf.setU8(0, sw.atem.mixEffects[me].value)
        sw._finishCommandPacket()

    def cut(self, me): self._me_cmd("DCut", me)
    def auto(self, me): self._me_cmd("DAut", me)
    def dsk_on_air(self, k): return bool(self.sw.downstreamKeyer[k].onAir)
    def set_dsk_on_air(self, k, v): self.sw.setDownstreamKeyerOnAir(k, bool(v))
    def dsk_auto(self, k):
        sw = self.sw   # same packet as execDownstreamKeyerAutoKeyer, minus the `connected` check
        sw._prepareCommandPacket("DDsA", 4)
        sw._outBuf.setU8(0, sw.atem.dsks[k].value)
        sw._finishCommandPacket()
    def num_keyers(self, me):
        """Upstream keyers per M/E (max 4): those that already report a fill source."""
        env = os.environ.get("ATEM_KEYERS")
        if env:
            return int(env)
        n = 0
        for k in range(4):
            try:
                if self.sw.keyer[me][k].fillSource.value is not None:
                    n = k + 1
            except Exception:
                break
        return n or 4
    def keyer_fill(self, me, k): return self.sw.keyer[me][k].fillSource.value
    def keyer_key(self, me, k): return self.sw.keyer[me][k].keySource.value
    def keyer_on_air(self, me, k): return bool(self.sw.keyer[me][k].onAir.enabled)
    def set_keyer_fill(self, me, k, src): self.sw.setKeyerFillSource(me, k, src)
    def set_keyer_key(self, me, k, src): self.sw.setKeyerKeySource(me, k, src)
    def set_keyer_on_air(self, me, k, v): self.sw.setKeyerOnAirEnabled(me, k, bool(v))
    def dsk_fill(self, k): return self.sw.downstreamKeyer[k].fillSource.value
    def dsk_key(self, k): return self.sw.downstreamKeyer[k].keySource.value
    def set_dsk_fill(self, k, src): self.sw.setDownstreamKeyerFillSource(k, src)
    def set_dsk_key(self, k, src): self.sw.setDownstreamKeyerKeySource(k, src)
    def run_macro(self, i): self.sw.setMacroAction(i, self.sw.atem.macroActions.runMacro)


def slug(s):
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


class Bridge:
    def __init__(self, io, client, prefix="homeassistant", allow_control=False, control_mes=None, allow_dsk=False):
        self.io, self.c, self.disc = io, client, prefix
        self.control_mes = control_mes     # e.g. {2}: only these M/Es accept commands (None = all)
        self.allow_dsk = allow_dsk
        self.allow_control = allow_control   # False = read-only: commands are ignored
        self.sig = None
        self.last = {}
        self.labels = {}   # source id -> unique label

    def pub(self, t, p, retain=True):
        self.c.publish(t, p, retain=retain)

    def build_labels(self):
        seen, out = {}, {}
        for sid, name in sorted(self.io.sources()):
            lab = name
            if lab in seen:
                lab = f"{name} ({sid})"
            seen[lab] = sid
            out[sid] = lab
        self.labels = out

    def discovery(self):
        io = self.io
        dev = {"identifiers": ["atem"], "name": io.model, "manufacturer": "Blackmagic Design", "model": io.model}
        base = {"availability_topic": STATUS, "device": dev}
        opts = list(self.labels.values())
        for me in range(io.num_mes()):
            n = me + 1
            for kind, icon in (("program", "mdi:video"), ("preview", "mdi:eye")):
                self.pub(f"{self.disc}/select/atem/me{n}_{kind}/config", json.dumps({
                    **base, "name": f"ME{n} {kind.title()}", "unique_id": f"atem_me{n}_{kind}",
                    "options": opts, "icon": icon, "state_topic": f"atem/me/{n}/{kind}/state",
                    "command_topic": f"atem/me/{n}/{kind}/set"}))
            for act in ("cut", "auto"):
                self.pub(f"{self.disc}/button/atem/me{n}_{act}/config", json.dumps({
                    **base, "name": f"ME{n} {act.upper()}", "unique_id": f"atem_me{n}_{act}",
                    "command_topic": f"atem/me/{n}/{act}/set", "payload_press": "PRESS"}))
        for me in range(io.num_mes()):
            for k in range(io.num_keyers(me)):
                n, kk = me + 1, k + 1
                for kind in ("fill", "key"):
                    self.pub(f"{self.disc}/select/atem/me{n}_key{kk}_{kind}/config", json.dumps({
                        **base, "name": f"ME{n} Key{kk} {kind.title()}", "unique_id": f"atem_me{n}_key{kk}_{kind}",
                        "options": opts, "icon": "mdi:layers-outline", "state_topic": f"atem/me/{n}/key/{kk}/{kind}/state",
                        "command_topic": f"atem/me/{n}/key/{kk}/{kind}/set"}))
                self.pub(f"{self.disc}/switch/atem/me{n}_key{kk}_onair/config", json.dumps({
                    **base, "name": f"ME{n} Key{kk} On Air", "unique_id": f"atem_me{n}_key{kk}_onair",
                    "state_topic": f"atem/me/{n}/key/{kk}/onair/state", "command_topic": f"atem/me/{n}/key/{kk}/onair/set",
                    "payload_on": "ON", "payload_off": "OFF", "icon": "mdi:layers"}))
        for k in range(io.num_dsks()):
            n = k + 1
            self.pub(f"{self.disc}/switch/atem/dsk{n}_onair/config", json.dumps({
                **base, "name": f"DSK{n} On Air", "unique_id": f"atem_dsk{n}_onair",
                "state_topic": f"atem/dsk/{n}/onair/state", "command_topic": f"atem/dsk/{n}/onair/set",
                "payload_on": "ON", "payload_off": "OFF", "icon": "mdi:layers"}))
            for kind in ("fill", "key"):
                self.pub(f"{self.disc}/select/atem/dsk{n}_{kind}/config", json.dumps({
                    **base, "name": f"DSK{n} {kind.title()}", "unique_id": f"atem_dsk{n}_{kind}",
                    "options": opts, "icon": "mdi:layers-outline", "state_topic": f"atem/dsk/{n}/{kind}/state",
                    "command_topic": f"atem/dsk/{n}/{kind}/set"}))
            self.pub(f"{self.disc}/button/atem/dsk{n}_auto/config", json.dumps({
                **base, "name": f"DSK{n} AUTO", "unique_id": f"atem_dsk{n}_auto",
                "command_topic": f"atem/dsk/{n}/auto/set", "payload_press": "PRESS"}))
        self.cleanup(io)
        for i, name in io.macros():
            self.pub(f"{self.disc}/button/atem/macro{i + 1}/config", json.dumps({
                **base, "name": f"Macro {i + 1} {name}", "unique_id": f"atem_macro{i + 1}",
                "command_topic": f"atem/macro/{i + 1}/run", "payload_press": "PRESS",
                "icon": "mdi:play-box"}))

    def cleanup(self, io):
        """Remove retained discovery configs of entities that no longer exist (empty payload)."""
        for me in range(io.num_mes(), 12):
            n = me + 1
            for kind in ("program", "preview"):
                self.pub(f"{self.disc}/select/atem/me{n}_{kind}/config", "")
            for act in ("cut", "auto"):
                self.pub(f"{self.disc}/button/atem/me{n}_{act}/config", "")
        for me in range(0, 8):
            have = io.num_keyers(me) if me < io.num_mes() else 0
            for k in range(have, 8):
                for kind in ("fill", "key"):
                    self.pub(f"{self.disc}/select/atem/me{me + 1}_key{k + 1}_{kind}/config", "")
                self.pub(f"{self.disc}/switch/atem/me{me + 1}_key{k + 1}_onair/config", "")
        for k in range(io.num_dsks(), 12):
            n = k + 1
            self.pub(f"{self.disc}/switch/atem/dsk{n}_onair/config", "")
            self.pub(f"{self.disc}/button/atem/dsk{n}_auto/config", "")
            for kind in ("fill", "key"):
                self.pub(f"{self.disc}/select/atem/dsk{n}_{kind}/config", "")
        used = {i + 1 for i, _ in io.macros()}
        for n in range(1, 101):
            if n not in used:
                self.pub(f"{self.disc}/button/atem/macro{n}/config", "")

    def poll(self):
        """Publish discovery when sources/macros change, then publish changed state."""
        io = self.io
        self.build_labels()
        sig = (tuple(self.labels.items()), tuple(io.macros()), io.num_mes(), io.num_dsks(),
               tuple(io.num_keyers(m) for m in range(io.num_mes())))
        if sig != self.sig:
            self.sig = sig
            self.discovery()
            self.last = {}
            log.info("discovery published: %d MEs, %d sources, %d macros", io.num_mes(), len(self.labels), len(io.macros()))
        state = {}
        for me in range(io.num_mes()):
            for kind, fn in (("program", io.program), ("preview", io.preview)):
                v = fn(me)
                if v in self.labels:
                    state[f"atem/me/{me + 1}/{kind}/state"] = self.labels[v]
        for me in range(io.num_mes()):
            for k in range(io.num_keyers(me)):
                p = f"atem/me/{me + 1}/key/{k + 1}"
                state[p + "/onair/state"] = "ON" if io.keyer_on_air(me, k) else "OFF"
                for kind, fn in (("fill", io.keyer_fill), ("key", io.keyer_key)):
                    v = fn(me, k)
                    if v in self.labels:
                        state[f"{p}/{kind}/state"] = self.labels[v]
        for k in range(io.num_dsks()):
            state[f"atem/dsk/{k + 1}/onair/state"] = "ON" if io.dsk_on_air(k) else "OFF"
            for kind, fn in (("fill", io.dsk_fill), ("key", io.dsk_key)):
                v = fn(k)
                if v in self.labels:
                    state[f"atem/dsk/{k + 1}/{kind}/state"] = self.labels[v]
        for t, v in state.items():
            if self.last.get(t) != v:
                self.last[t] = v
                self.pub(t, v)

    def handle(self, topic, payload):
        io = self.io
        if not self.allow_control:
            if topic.endswith(("/set", "/run")):
                log.warning("READ-ONLY mode: ignored command %s", topic)
            return
        payload = payload.strip() if isinstance(payload, str) else payload.decode().strip()
        if self.control_mes is not None and topic.endswith(("/set", "/run")):
            mm = re.match(r"atem/me/(\d+)/", topic)
            ok = (int(mm.group(1)) in self.control_mes) if mm else self.allow_dsk
            if not ok:
                log.warning("SAFE MODE: ignored command %s (only M/E %s allowed)", topic, sorted(self.control_mes))
                return
        m = re.fullmatch(r"atem/me/(\d+)/key/(\d+)/(fill|key|onair)/set", topic)
        if m:
            me, k, kind = int(m.group(1)) - 1, int(m.group(2)) - 1, m.group(3)
            if kind == "onair":
                io.set_keyer_on_air(me, k, payload.upper() == "ON")
            else:
                src = next((sid for sid, l in self.labels.items() if l == payload), None)
                if src is None:
                    log.warning("unknown source %r", payload); return
                (io.set_keyer_fill if kind == "fill" else io.set_keyer_key)(me, k, src)
            return
        m = re.fullmatch(r"atem/me/(\d+)/(program|preview|cut|auto)/set", topic)
        if m:
            me, kind = int(m.group(1)) - 1, m.group(2)
            if kind == "cut": io.cut(me)
            elif kind == "auto": io.auto(me)
            else:
                src = next((s for s, l in self.labels.items() if l == payload), None)
                if src is None:
                    log.warning("unknown source %r", payload); return
                (io.set_program if kind == "program" else io.set_preview)(me, src)
            return
        m = re.fullmatch(r"atem/dsk/(\d+)/(fill|key)/set", topic)
        if m:
            k = int(m.group(1)) - 1
            src = next((sid for sid, l in self.labels.items() if l == payload), None)
            if src is None:
                log.warning("unknown source %r", payload); return
            (io.set_dsk_fill if m.group(2) == "fill" else io.set_dsk_key)(k, src)
            return
        m = re.fullmatch(r"atem/dsk/(\d+)/(onair|auto)/set", topic)
        if m:
            k = int(m.group(1)) - 1
            if m.group(2) == "auto": io.dsk_auto(k)
            else: io.set_dsk_on_air(k, payload.upper() == "ON")
            return
        m = re.fullmatch(r"atem/macro/(\d+)/run", topic)
        if m:
            io.run_macro(int(m.group(1)) - 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--atem", default=os.environ.get("ATEM_HOST"))
    ap.add_argument("--mqtt-host", default=os.environ.get("MQTT_HOST", "localhost"))
    ap.add_argument("--mqtt-port", type=int, default=int(os.environ.get("MQTT_PORT", "1883")))
    ap.add_argument("--mqtt-user", default=os.environ.get("MQTT_USER"))
    ap.add_argument("--mqtt-password", default=os.environ.get("MQTT_PASSWORD"))
    ap.add_argument("--dsks", type=int, default=(int(os.environ["ATEM_DSKS"]) if os.environ.get("ATEM_DSKS") else None),
                    help="number of downstream keyers (default: detect)")
    ap.add_argument("--allow-control", action="store_true",
                    default=os.environ.get("ATEM_ALLOW_CONTROL", "") in ("1", "true", "yes"),
                    help="send commands to the ATEM (default: read-only)")
    ap.add_argument("--control-mes", default=os.environ.get("ATEM_CONTROL_MES", ""),
                    help="comma list of M/Es allowed to be controlled, e.g. 2 (default: all)")
    ap.add_argument("--allow-dsk", action="store_true",
                    default=os.environ.get("ATEM_ALLOW_DSK", "") in ("1", "true", "yes"))
    a = ap.parse_args()
    cm = {int(x) for x in str(a.control_mes).replace(" ", "").split(",") if x.isdigit()} or None
    if not a.atem:
        raise SystemExit("Set ATEM_HOST or --atem <ip>")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    import paho.mqtt.client as mqtt
    try:
        c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="atem-bridge")
    except AttributeError:
        c = mqtt.Client(client_id="atem-bridge")
    if a.mqtt_user:
        c.username_pw_set(a.mqtt_user, a.mqtt_password)
    c.will_set(STATUS, "offline", retain=True)
    io = AtemIO(a.atem, a.dsks)
    br = Bridge(io, c, allow_control=a.allow_control, control_mes=cm, allow_dsk=a.allow_dsk)
    log.info("atem_bridge build 12")
    log.info("control %s", "ENABLED" if a.allow_control else "DISABLED (read-only)")

    def on_connect(cl, userdata, flags, rc, *_):
        failed = rc.is_failure if hasattr(rc, "is_failure") else rc != 0
        if failed:
            log.error("MQTT broker refused the connection: %s", rc); return
        log.info("MQTT connected")
        cl.subscribe("atem/#")
    def on_message(cl, userdata, msg):
        try:
            br.handle(msg.topic, msg.payload)
        except Exception as e:
            log.error("command failed: %s", e)
    c.on_connect, c.on_message = on_connect, on_message
    c.connect(a.mqtt_host, a.mqtt_port, 60)
    c.loop_start()
    log.info("connecting to ATEM %s ...", a.atem)
    try:
        io.connect()
    except KeyboardInterrupt:
        os._exit(0)
    log.info("ATEM connected: %s", io.model)
    c.publish(STATUS, "online", retain=True)
    try:
        while True:
            if not io.connected:
                c.publish(STATUS, "offline", retain=True); log.warning("ATEM disconnected"); br.sig = None
                io.connect(); c.publish(STATUS, "online", retain=True)
            br.poll()
            time.sleep(0.3)
    except KeyboardInterrupt:
        log.info("stopping ...")
    finally:
        try:
            c.publish(STATUS, "offline", retain=True)
            c.loop_stop()
        except Exception:
            pass
        os._exit(0)   # the ATEM library keeps non-daemon threads alive; exit for real


if __name__ == "__main__":
    main()
