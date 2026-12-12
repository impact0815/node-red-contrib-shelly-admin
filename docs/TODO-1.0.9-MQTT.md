# Deferred to 1.0.9 — MQTT credentials (not part of 1.0.8)

- Audit current MQTT client configuration without exposing passwords.
- Configure/rotate the Shelly MQTT username and password; preserve host, port, TLS, topic prefix and other broker settings.
- Perform dry-run, per-device confirmation, verification of MQTT reconnection and partial-failure recovery.
- CCU-Jack 2.14.0 migration: verify actual broker authentication/anonymous access behavior and impact on Node-RED, Zigbee2MQTT and other clients before any switch.
- Never autonomously create, rotate or delete CCU-Jack/Mosquitto broker accounts. Document an operator-controlled broker migration procedure.
- Add Gen1–Gen4 coverage, examples, bilingual docs and separate tests for broker connection verification.

No MQTT credential rotation, broker writes, MQTT password fields or MQTT mutation actions are implemented in 1.0.8.
