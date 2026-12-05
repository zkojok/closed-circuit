# Videohub Bridge (Home Assistant app)

Local app version of `../videohub_bridge.py`. Keep `videohub_bridge.py` here in sync with the parent copy.

Options: `videohub_host` (router IP), `outputs` (e.g. `1-8,12`, empty = all). MQTT credentials are
picked up automatically from the Mosquitto broker app; the `mqtt_*` options override them.
