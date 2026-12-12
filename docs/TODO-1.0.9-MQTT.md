# MQTT credential backlog — originally scheduled for 1.0.9

**Scheduling update (2026-12-12):** 1.0.9 is exclusively a documentation and release-gate patch for the already-published 1.0.8. This MQTT backlog remains open and must be scheduled for a later feature release; no MQTT functionality is added in 1.0.9.

- Audit current MQTT client configuration without exposing passwords.
- Configure/rotate the Shelly MQTT username and password; preserve host, port, TLS, topic prefix and other broker settings.
- Perform dry-run, per-device confirmation, verification of MQTT reconnection and partial-failure recovery.
- CCU-Jack 2.14.0 migration: verify actual broker authentication/anonymous access behavior and impact on Node-RED, Zigbee2MQTT and other clients before any switch.
- Never autonomously create, rotate or delete CCU-Jack/Mosquitto broker accounts. Document an operator-controlled broker migration procedure.
- Add Gen1–Gen4 coverage, examples, bilingual docs and separate tests for broker connection verification.

MQTT credential rotation, broker writes, password fields and mutation actions are not implemented in 1.0.8 or 1.0.9.
