# Disclaimer and safe-use notice

`@impact0815/node-red-contrib-shelly-admin` is an unofficial community project. It is not affiliated with, endorsed by, or supported by Shelly/Allterco.

The software is provided **as is**, without warranty of any kind. You are responsible for deciding whether an action is appropriate for your devices, electrical installation, network, security model and recovery capability. **Use the software and every administrative function at your own risk.**

The project can discover devices, read health data, change configuration, check and install firmware, create encrypted native backups, prepare restore plans, reboot devices, deploy or prepare TLS certificates and operate on multiple devices. Dry-run modes, confirmation gates, capability checks, DNS checks, sequential rollout and post-operation verification reduce risk but do not eliminate it. Device unavailability, failed updates, configuration loss, loss of connectivity, incomplete recovery or other unexpected effects remain possible.

Before write or fleet operations:

- back up the Node-RED user directory or Docker `/data` volume;
- create and verify current device backups where supported;
- review targets, capability, DNS and dry-run results;
- test one non-critical, physically recoverable Canary device;
- keep local access, power-cycle access and a tested recovery path;
- stop when verification evidence is missing or contradictory; and
- protect credentials, backup keys and private CA material from flows, messages, logs, dashboards, screenshots, support bundles and repositories.

The optional private-CA/Easy-RSA integration is for operators who understand PKI, SAN validation, DNS, trust deployment and key protection. Keep the CA private key outside Node-RED. Do not mount a PKI directory, Docker socket or CA private key into Node-RED.

Restore execution is not implemented; restore is preview-only. Trend observations are not guaranteed failure predictions. The software does not replace manufacturer protections, smoke alarms, professional electrical work, inspection or supervised maintenance. Hardware and firmware capabilities vary; verify them on the actual device.
