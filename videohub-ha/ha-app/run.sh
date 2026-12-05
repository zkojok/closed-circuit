#!/usr/bin/with-contenv bashio
export VIDEOHUB_HOST="$(bashio::config 'videohub_host')"
export VIDEOHUB_OUTPUTS="$(bashio::config 'outputs')"

# MQTT: use the options if filled in, otherwise the Mosquitto broker app's service credentials.
if bashio::config.has_value 'mqtt_host'; then
    export MQTT_HOST="$(bashio::config 'mqtt_host')"
    export MQTT_PORT="$(bashio::config 'mqtt_port')"
    export MQTT_USER="$(bashio::config 'mqtt_user')"
    export MQTT_PASSWORD="$(bashio::config 'mqtt_password')"
elif bashio::services.available mqtt; then
    export MQTT_HOST="$(bashio::services mqtt host)"
    export MQTT_PORT="$(bashio::services mqtt port)"
    export MQTT_USER="$(bashio::services mqtt username)"
    export MQTT_PASSWORD="$(bashio::services mqtt password)"
else
    bashio::exit.nok "No MQTT broker found. Install/start Mosquitto or fill in the mqtt_* options."
fi

bashio::log.info "Starting Videohub bridge: ${VIDEOHUB_HOST} -> MQTT ${MQTT_HOST}:${MQTT_PORT}"
exec python3 /videohub_bridge.py
