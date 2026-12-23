# 1.0.10 MQTT operator example

Import `12-mqtt-standardization-1.0.10.json` only into a test workspace: it is **disabled** and holds operator guidance, no writable device action. The actual MQTT operation UI is in the deployed `shelly-admin-config` editor's MQTT tab. It deliberately does not connect to or change the existing Dashboard, switching, scheduled reboots, or password rotation examples.

For explicitly confirmed, supported Gen1 models, the MQTT Settings tab provides an authenticated /settings path with enable/server/MQTT ID only. The read-only control does not authorize writing; a separate deployed-target preview and confirmation are required. Unknown-generation devices are excluded and unsupported Gen1 model variants are marked read-only.
