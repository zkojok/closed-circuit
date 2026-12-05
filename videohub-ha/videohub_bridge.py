#!/usr/bin/env python3
"""Blackmagic Videohub <-> MQTT bridge for Home Assistant.

* Keeps one TCP connection to the Videohub (port 9990, protocol 2.x).
* Publishes one MQTT-Discovery `select` entity per output (dropdown of inputs).
* The dropdown state is read back from the router, so it always shows the
  real routing, even when someone changes it from a panel or Videohub Control.

Numbering: the Videohub protocol is 0-based, everything the user sees here
(entity options, the route/set topic) is 1-based.
"""
import argparse
import json
import logging
import os
import socket
import threading
import time

log = logging.getLogger("videohub")


# --------------------------------------------------------------------------
# Videohub protocol client (no MQTT in here)
# --------------------------------------------------------------------------
class Videohub:
    def __init__(self, host, port=9990, on_event=None):
        self.host, self.port = host, int(port)
        self.on_event = on_event or (lambda kind, data=None: None)
        self.model = "Videohub"
        self.unique_id = ""
        self.num_inputs = 0
        self.num_outputs = 0
        self.input_labels = {}
        self.output_labels = {}
        self.routing = {}  # output -> input (0-based)
        self.connected = False
        self._sock = None
        self._send_lock = threading.Lock()
        self._stop = threading.Event()

    # -- public ------------------------------------------------------------
    def route(self, output, inp):
        """Route input -> output (0-based). Raises OSError if not connected."""
        self._send(f"VIDEO OUTPUT ROUTING:\n{output} {inp}\n\n")

    def stop(self):
        self._stop.set()
        s = self._sock
        if s:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def run_forever(self):
        backoff = 1
        while not self._stop.is_set():
            try:
                self._session()
                backoff = 1
            except OSError as e:
                log.warning("Videohub connection problem: %s", e)
            if self.connected:
                self.connected = False
                self.on_event("disconnected")
            self._stop.wait(backoff)
            backoff = min(backoff * 2, 30)

    # -- internals ---------------------------------------------------------
    def _send(self, text):
        with self._send_lock:
            if not self._sock:
                raise OSError("not connected")
            self._sock.sendall(text.encode())

    def _session(self):
        log.info("Connecting to Videohub %s:%s", self.host, self.port)
        sock = socket.create_connection((self.host, self.port), timeout=10)
        sock.settimeout(5)
        self._sock = sock
        buf, last_ping = "", time.time()
        try:
            while not self._stop.is_set():
                try:
                    data = sock.recv(4096)
                    if not data:
                        raise OSError("connection closed by Videohub")
                    buf += data.decode(errors="replace").replace("\r\n", "\n")
                except socket.timeout:
                    pass
                while "\n\n" in buf:
                    block, buf = buf.split("\n\n", 1)
                    self._handle_block(block.strip("\n"))
                if time.time() - last_ping > 20:
                    self._send("PING:\n\n")
                    last_ping = time.time()
        finally:
            self._sock = None
            sock.close()

    @staticmethod
    def _indexed(lines):
        for line in lines:
            idx, _, rest = line.partition(" ")
            if idx.isdigit():
                yield int(idx), rest.strip()

    def _handle_block(self, block):
        if not block:
            return
        lines = block.splitlines()
        head = lines[0].strip()
        body = lines[1:]
        if head in ("ACK", "ACK:"):
            return
        if head in ("NAK", "NAK:"):
            log.warning("Videohub rejected a command (NAK)")
            return
        if head == "VIDEOHUB DEVICE:":
            for line in body:
                key, _, val = line.partition(":")
                key, val = key.strip().lower(), val.strip()
                if key == "model name":
                    self.model = val
                elif key == "unique id":
                    self.unique_id = val
                elif key == "video inputs" and val.isdigit():
                    self.num_inputs = int(val)
                elif key == "video outputs" and val.isdigit():
                    self.num_outputs = int(val)
        elif head == "INPUT LABELS:":
            for i, v in self._indexed(body):
                self.input_labels[i] = v
            self.on_event("labels")
        elif head == "OUTPUT LABELS:":
            for i, v in self._indexed(body):
                self.output_labels[i] = v
            self.on_event("labels")
        elif head == "VIDEO OUTPUT ROUTING:":
            changed = []
            for o, v in self._indexed(body):
                if v.isdigit():
                    self.routing[o] = int(v)
                    changed.append(o)
            # Before END PRELUDE this is the initial dump; after it, only changes.
            self.on_event("routing", changed)
        elif head == "END PRELUDE:":
            self.connected = True
            log.info("Connected: %s (%d in / %d out)", self.model,
                     self.num_inputs, self.num_outputs)
            self.on_event("connected")


# --------------------------------------------------------------------------
# MQTT / Home Assistant side
# --------------------------------------------------------------------------
class Bridge:
    def __init__(self, hub, client, prefix="videohub",
                 discovery_prefix="homeassistant", outputs=None):
        self.hub, self.client = hub, client
        self.base, self.disc = prefix, discovery_prefix
        self.only_outputs = outputs  # set of 0-based outputs, or None = all
        self._lock = threading.RLock()

    # topics
    @property
    def status_topic(self):
        return f"{self.base}/status"

    def _state_topic(self, o):
        return f"{self.base}/out/{o + 1}/state"

    def _set_topic(self, o):
        return f"{self.base}/out/{o + 1}/set"

    def subscriptions(self):
        return [f"{self.base}/out/+/set", f"{self.base}/route/set"]

    # labels / options
    def input_label(self, i):
        return self.hub.input_labels.get(i) or f"Input {i + 1}"

    def output_label(self, o):
        return self.hub.output_labels.get(o) or f"Output {o + 1}"

    def option(self, i):
        return f"{i + 1:02d} - {self.input_label(i)}"

    def options(self):
        return [self.option(i) for i in range(self.hub.num_inputs)]

    def outputs(self):
        rng = range(self.hub.num_outputs)
        return [o for o in rng if self.only_outputs is None or o in self.only_outputs]

    # publishing
    def _pub(self, topic, payload, retain=True):
        self.client.publish(topic, payload, qos=1, retain=retain)

    def publish_discovery(self):
        uid = (self.hub.unique_id or self.hub.host).replace(":", "")[-12:].lower()
        device = {
            "identifiers": [f"videohub_{uid}"],
            "name": self.hub.model,
            "manufacturer": "Blackmagic Design",
            "model": self.hub.model,
        }
        opts = self.options()
        for o in self.outputs():
            payload = {
                "name": f"Out {o + 1:02d} {self.output_label(o)}",
                "unique_id": f"videohub_{uid}_out{o + 1}",
                "options": opts,
                "state_topic": self._state_topic(o),
                "command_topic": self._set_topic(o),
                "availability_topic": self.status_topic,
                "icon": "mdi:video-switch",
                "device": device,
            }
            self._pub(f"{self.disc}/select/videohub_{uid}/out{o + 1}/config",
                      json.dumps(payload))

    def publish_state(self, outputs=None):
        for o in (outputs if outputs is not None else self.outputs()):
            if self.only_outputs is not None and o not in self.only_outputs:
                continue
            i = self.hub.routing.get(o)
            if i is not None and i < self.hub.num_inputs:
                self._pub(self._state_topic(o), self.option(i))

    def publish_status(self, online):
        self._pub(self.status_topic, "online" if online else "offline")

    def on_mqtt_connected(self):
        """Call after (re)connecting to the MQTT broker."""
        with self._lock:
            if self.hub.connected:
                self.publish_discovery()
                self.publish_state()
                self.publish_status(True)

    # hub events
    def on_hub_event(self, kind, data=None):
        with self._lock:
            if kind == "connected":
                self.publish_discovery()
                self.publish_state()
                self.publish_status(True)
            elif kind == "disconnected":
                self.publish_status(False)
            elif kind == "routing" and self.hub.connected:
                self.publish_state(data)
            elif kind == "labels" and self.hub.connected:
                # label rename after the prelude: refresh option lists
                self.publish_discovery()
                self.publish_state()

    # commands from HA / scripts
    def handle_message(self, topic, payload):
        payload = payload.strip()
        try:
            if topic == f"{self.base}/route/set":
                data = json.loads(payload)
                self._route(int(data["output"]) - 1, int(data["input"]) - 1)
            elif topic.startswith(f"{self.base}/out/") and topic.endswith("/set"):
                out = int(topic.split("/")[-2]) - 1
                self._route(out, self._parse_input(payload))
        except (ValueError, KeyError, TypeError, OSError) as e:
            log.warning("Ignoring bad command %r on %s: %s", payload, topic, e)

    def _parse_input(self, text):
        # "05 - Camera 5" (the dropdown option) or just "5"
        head = text.split(" ", 1)[0].strip()
        return int(head) - 1

    def _route(self, out, inp):
        if not (0 <= out < self.hub.num_outputs and 0 <= inp < self.hub.num_inputs):
            raise ValueError(f"out {out + 1} / in {inp + 1} out of range")
        if self.only_outputs is not None and out not in self.only_outputs:
            raise ValueError(f"output {out + 1} is not exposed")
        log.info("Route input %d -> output %d", inp + 1, out + 1)
        self.hub.route(out, inp)  # state is published when the router confirms


# --------------------------------------------------------------------------
def parse_outputs(spec):
    """'1-8,12' -> {0..7, 11}; empty -> None (all)."""
    if not spec:
        return None
    res = set()
    for part in spec.split(","):
        part = part.strip()
        if "-" in part:
            a, b = part.split("-", 1)
            res.update(range(int(a) - 1, int(b)))
        elif part:
            res.add(int(part) - 1)
    return res


def make_mqtt_client(args):
    import paho.mqtt.client as mqtt
    try:
        client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="videohub-bridge")
    except AttributeError:  # paho 1.x
        client = mqtt.Client(client_id="videohub-bridge")
    if args.mqtt_user:
        client.username_pw_set(args.mqtt_user, args.mqtt_password)
    client.will_set(f"{args.prefix}/status", "offline", qos=1, retain=True)
    return client


def main():
    env = os.environ.get
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--videohub", default=env("VIDEOHUB_HOST"), help="Videohub IP")
    p.add_argument("--videohub-port", default=env("VIDEOHUB_PORT", 9990), type=int)
    p.add_argument("--mqtt-host", default=env("MQTT_HOST", "homeassistant.local"))
    p.add_argument("--mqtt-port", default=env("MQTT_PORT", 1883), type=int)
    p.add_argument("--mqtt-user", default=env("MQTT_USER"))
    p.add_argument("--mqtt-password", default=env("MQTT_PASSWORD"))
    p.add_argument("--prefix", default=env("VIDEOHUB_TOPIC", "videohub"))
    p.add_argument("--discovery-prefix", default=env("MQTT_DISCOVERY", "homeassistant"))
    p.add_argument("--outputs", default=env("VIDEOHUB_OUTPUTS", ""),
                   help="1-based outputs to expose, e.g. '1-8,12' (default: all)")
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args()
    if not args.videohub:
        p.error("--videohub (or VIDEOHUB_HOST) is required")
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s")

    client = make_mqtt_client(args)
    hub = Videohub(args.videohub, args.videohub_port)
    bridge = Bridge(hub, client, args.prefix, args.discovery_prefix,
                    parse_outputs(args.outputs))
    hub.on_event = bridge.on_hub_event

    def on_connect(c, userdata, flags, rc, *_):
        failed = rc.is_failure if hasattr(rc, "is_failure") else rc != 0
        if failed:
            log.error("MQTT broker refused the connection: %s "
                      "(check MQTT user/password and that no other bridge uses the same client id)", rc)
            return
        log.info("MQTT connected")
        for t in bridge.subscriptions():
            c.subscribe(t, qos=1)
        bridge.on_mqtt_connected()

    client.on_connect = on_connect
    client.on_message = lambda c, u, m: bridge.handle_message(
        m.topic, m.payload.decode(errors="replace"))
    client.connect_async(args.mqtt_host, args.mqtt_port, keepalive=30)
    client.loop_start()
    try:
        hub.run_forever()
    except KeyboardInterrupt:
        pass
    finally:
        hub.stop()
        bridge.publish_status(False)
        client.loop_stop()
        client.disconnect()


if __name__ == "__main__":
    main()
