# @impact0815/node-red-contrib-shelly-admin 1.0.3

## Purpose

1.0.3 fixes the password-protected Dashboard channel path on top of 1.0.2. The normal discovery and monitoring paths already used the configuration node credentials, but the supplied Dashboard performed channel-state, channel-name and switch requests with a plain Node-RED HTTP Request node. Those direct requests bypassed the shared credentials and could report authentication errors for every device.

## Fix

- The supplied Dashboard now routes Gen1 and Gen2+ channel requests through the new `shelly-admin-request` node.
- The node reuses the selected `shelly-admin-config` runtime and therefore its default credentials, per-device credential profiles, Digest/Basic authentication, protocol/TLS settings, timeout policy and request serialization.
- Gen1 uses authenticated `/status`, `/settings` and `/relay/{id}` requests.
- Gen2+ uses authenticated `Shelly.GetStatus`, `Shelly.GetConfig` and `Switch.Set` RPCs.
- `WWW-Authenticate` is dispatched by scheme case-insensitively. `Basic realm="Shelly"` produces a proper Basic Authorization request from the existing configuration-node credentials; only a real Digest challenge reaches the Digest implementation.
- Multiple challenges are parsed without splitting quoted parameter values. A valid Digest challenge is preferred, Basic is used when available, and a malformed Digest cannot block a valid Basic alternative.
- Malformed supported challenges and unknown-only schemes fail with explicit, non-secret error codes. Passwords and Authorization values are never included in public errors or logs.
- If the request node has no explicit configuration and exactly one deployed Shelly Admin configuration exists, it selects that configuration automatically. With multiple configurations, select the intended configuration in the node editor.
- A successful status read refreshes `channels` and `channelsAt` and clears the previous `channelsError` in the Dashboard model.

## Error handling

Non-success HTTP status codes are classified before JSON decoding. In particular, a plain-text or HTML HTTP 401 response remains an authentication error and no longer becomes the secondary, misleading `JSON parse error` emitted by the generic HTTP Request node.

The Dashboard still preserves existing channel data during transient reboot/shutdown responses. Expected request errors are returned as structured `msg.error` and `msg.statusCode` values so the Dashboard can show the exact state without losing message context.

## Upgrade

1. Back up the Node-RED user directory or Docker `/data` volume and export the current Dashboard flow.
2. Install `@impact0815/node-red-contrib-shelly-admin@1.0.3` or the supplied TGZ, then restart Node-RED.
3. Keep the existing `shelly-admin-config` node and its stored credentials.
4. Replace the old imported Dashboard tab with `08-dashboard-safe-change-tls-1.0.3.json`.
5. Open the node **Shelly HTTP (authenticated)**. If more than one Shelly Admin configuration exists, select the correct one; with exactly one configuration this is automatic.
6. Deploy and test one Gen1 and one Gen2+ device read-only before testing a switch command.

## Verification boundary

Automated tests cover authenticated Gen1 and Gen2+ status/config/switch transport, Basic and Digest challenges, mixed/multiple challenges, malformed and unsupported challenges, shared credential resolution, 401-before-JSON classification, Dashboard wiring and successful channel-error clearing. No hardware-in-the-loop Shelly test was possible in the build container. Test one non-critical, physically recoverable device before broad use.
