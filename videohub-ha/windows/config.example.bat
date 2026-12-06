@echo off
rem Copy this file to config.bat and fill in the values. config.bat is NOT committed to git.
set VIDEOHUB_HOST=192.168.0.239
set MQTT_HOST=192.168.0.179
set MQTT_USER=mqttuser
set MQTT_PASSWORD=PUT_PASSWORD_HERE
rem Outputs to expose in Home Assistant (1-based). Leave empty for all 40.
set VIDEOHUB_OUTPUTS=
rem ATEM switcher IP (used by run_atem.bat)
set ATEM_HOST=192.168.0.X
rem Leave ATEM control OFF (read-only) while on air. Set to 1 only when you want HA to send commands.
set ATEM_ALLOW_CONTROL=
rem Safe mode: only these M/Es accept commands (e.g. 2). DSK/macros blocked unless ATEM_ALLOW_DSK=1
set ATEM_CONTROL_MES=
set ATEM_ALLOW_DSK=
