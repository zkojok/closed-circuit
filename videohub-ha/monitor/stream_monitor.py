"""Stream signal monitor -> Home Assistant (MQTT discovery).

Checks each stream in streams.json with ffmpeg every few seconds and reports:
  ok | black | frozen | no_signal
Each stream becomes a binary_sensor (problem) + a text sensor in HA.
Needs: ffmpeg on PATH, paho-mqtt.
"""
import argparse, json, logging, os, re, subprocess, sys, threading, time

log = logging.getLogger("streammon")
STATUS_TOPIC = "streammon/status"


def check_stream(url, sample=8, ffmpeg="ffmpeg", black_secs=3, freeze_secs=4, timeout_extra=12):
    """Return (state, detail). Pure ffmpeg probe, no MQTT."""
    cmd = [ffmpeg, "-nostdin", "-hide_banner", "-v", "info", "-t", str(sample), "-i", url,
           "-an", "-vf",
           f"blackdetect=d={black_secs}:pix_th=0.10:pic_th=0.98,freezedetect=n=-60dB:d={freeze_secs}",
           "-f", "null", "-"]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, errors="replace",
                           timeout=sample + timeout_extra)
    except subprocess.TimeoutExpired:
        return "no_signal", "timeout"
    except FileNotFoundError:
        return "error", "ffmpeg not found"
    err = p.stderr
    frames = [int(x) for x in re.findall(r"frame=\s*(\d+)", err)]
    if not frames or frames[-1] < 5:
        return "no_signal", "no video frames"
    black = sum(float(x) for x in re.findall(r"black_duration:([\d.]+)", err))
    open_black = bool(re.search(r"black_start:", err)) and "black_end" not in err
    if black >= black_secs or open_black:
        return "black", f"black {black:.0f}s"
    frozen = sum(float(x) for x in re.findall(r"lavfi\.freezedetect\.freeze_duration: ([\d.]+)", err))
    open_freeze = bool(re.search(r"freeze_start", err)) and "freeze_end" not in err
    if frozen >= freeze_secs or open_freeze:
        return "frozen", f"frozen {frozen:.0f}s"
    return "ok", ""


class Monitor:
    def __init__(self, client, streams, interval=20, fails=2, prefix="homeassistant",
                 checker=check_stream, **kw):
        self.client, self.streams = client, streams
        self.interval, self.fails, self.disc = interval, fails, prefix
        self.checker, self.kw = checker, kw
        self.state = {}      # name -> reported state
        self.bad = {}        # name -> consecutive bad count
        self.stop = threading.Event()

    @staticmethod
    def sid(s):
        return re.sub(r"[^a-z0-9]+", "_", s["name"].lower()).strip("_")

    def publish_discovery(self):
        dev = {"identifiers": ["streammon"], "name": "Stream Monitor"}
        for s in self.streams:
            i = self.sid(s)
            base = f"streammon/{i}"
            common = {"availability_topic": STATUS_TOPIC, "device": dev}
            self.client.publish(f"{self.disc}/binary_sensor/streammon/{i}/config", json.dumps({
                **common, "name": f"{s['name']} signal problem", "unique_id": f"streammon_{i}_problem",
                "state_topic": f"{base}/problem", "payload_on": "ON", "payload_off": "OFF",
                "device_class": "problem"}), retain=True)
            self.client.publish(f"{self.disc}/sensor/streammon/{i}/config", json.dumps({
                **common, "name": f"{s['name']} status", "unique_id": f"streammon_{i}_status",
                "state_topic": f"{base}/state", "icon": "mdi:video-input-component"}), retain=True)

    def apply(self, s, state, detail):
        """Debounce: problems need `fails` consecutive reads; recovery is immediate."""
        n = s["name"]
        if state == "ok":
            self.bad[n] = 0
            new = "ok"
        else:
            self.bad[n] = self.bad.get(n, 0) + 1
            new = state if self.bad[n] >= self.fails else self.state.get(n, "ok")
        if new != self.state.get(n):
            self.state[n] = new
            i = self.sid(s)
            self.client.publish(f"streammon/{i}/state", new, retain=True)
            self.client.publish(f"streammon/{i}/problem", "OFF" if new == "ok" else "ON", retain=True)
            log.info("%s -> %s %s", n, new, detail)

    def run_stream(self, s):
        while not self.stop.is_set():
            st, d = self.checker(s["url"], **self.kw)
            self.apply(s, st, d)
            self.stop.wait(self.interval)

    def start(self):
        self.publish_discovery()
        self.client.publish(STATUS_TOPIC, "online", retain=True)
        ts = []
        for k, s in enumerate(self.streams):
            t = threading.Thread(target=self.run_stream, args=(s,), daemon=True)
            t.start(); ts.append(t)
            self.stop.wait(1.5)  # stagger starts
        return ts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=os.path.join(os.path.dirname(__file__), "streams.json"))
    ap.add_argument("--mqtt-host", default=os.environ.get("MQTT_HOST", "localhost"))
    ap.add_argument("--mqtt-port", type=int, default=int(os.environ.get("MQTT_PORT", "1883")))
    ap.add_argument("--mqtt-user", default=os.environ.get("MQTT_USER"))
    ap.add_argument("--mqtt-password", default=os.environ.get("MQTT_PASSWORD"))
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    cfg = json.load(open(a.config, encoding="utf-8"))
    import paho.mqtt.client as mqtt
    try:
        c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="streammon")
    except AttributeError:
        c = mqtt.Client(client_id="streammon")
    if a.mqtt_user:
        c.username_pw_set(a.mqtt_user, a.mqtt_password)
    c.will_set(STATUS_TOPIC, "offline", retain=True)
    c.connect(a.mqtt_host, a.mqtt_port, 60)
    c.loop_start()
    m = Monitor(c, cfg["streams"], interval=cfg.get("interval", 20), fails=cfg.get("fails", 2),
                sample=cfg.get("sample_seconds", 8), ffmpeg=cfg.get("ffmpeg", "ffmpeg"),
                black_secs=cfg.get("black_seconds", 3), freeze_secs=cfg.get("freeze_seconds", 4))
    log.info("monitoring %d streams", len(cfg["streams"]))
    m.start()
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
