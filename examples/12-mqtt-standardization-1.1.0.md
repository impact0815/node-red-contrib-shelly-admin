# 1.1.0 MQTT operator example

Import `12-mqtt-standardization-1.1.0.json` only into a test workspace: it is **disabled** and contains operator guidance, no device action. The MQTT operation UI is the **MQTT Settings** tab of the deployed `shelly-admin-config` node; see [MQTT operator guide](../docs/MQTT-1.1.0.md) ([Deutsch](../docs/MQTT-1.1.0.de.md)).

The example does not connect to or change the Dashboard, switching, scheduled reboot or password rotation examples. Gen2+ devices use MQTT RPC; allowlisted Gen1 models use the authenticated `/settings` path (enable, server, MQTT ID). Reading never authorizes a write: a prepared write preview from deployed settings, approved broker targets and explicit confirmations are required.
