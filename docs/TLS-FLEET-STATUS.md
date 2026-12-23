## TLS fleet status in the dashboard

**Recheck TLS state for every device** runs a read-only check. It does not issue certificates or upload anything to devices, and it does not require unlocking maintenance. The status line shows when the last check ran and how many devices have a result.

![German TLS fleet overview with the last check, the enabled recheck button, and clickable result counters](images/tls-fleet-status-1.1.0.png)

*Original German dashboard, cropped to the overview. Device and certificate details are omitted.*

Select a counter to filter the device list. Counters can overlap: **DNS gate** indicates a rollout blocker, not a separate HTTPS status. If it is flagged, check whether the generated DNS name resolves to the device’s inventory IP address. Certificate preparation and deployment still require unlocking maintenance.
