# @impact0815/node-red-contrib-shelly-admin 1.0.6

## Targeted Node.js 24 HTTP(S) hotfix

Version 1.0.6 is a patch-only release based on 1.0.5. It fixes this Node.js 24 HTTPS failure in `lib/http-client.js`:

```text
ERR_INVALID_ARG_TYPE: The "options.checkServerIdentity" property must be of type function. Received undefined
```

The client now omits `checkServerIdentity` when no custom callback is configured. Omitting the option preserves Node.js' built-in certificate hostname verification; it does not disable TLS verification.

## Security behavior retained

- `rejectUnauthorized` remains enabled unless an existing explicit configuration sets it to `false`.
- Configured CA certificates and `servername` continue to be passed to HTTPS.
- A configured `checkServerIdentity` function is still passed through and executed.
- SHA-256 certificate fingerprint pinning remains mandatory when `fingerprint256` is configured. The peer fingerprint is captured while the TLS socket is available and is compared before the response is accepted.
- Certificate hostname mismatches and fingerprint mismatches still fail closed.

## Regression coverage

The new Node.js 24 regression suite starts real local HTTP and HTTPS servers and verifies:

- plain HTTP succeeds without receiving an undefined TLS callback;
- CA-trusted HTTPS with matching hostname succeeds;
- a custom identity callback is executed;
- a matching SHA-256 certificate fingerprint succeeds;
- the default hostname check rejects a mismatched name; and
- fingerprint pinning rejects a mismatched certificate.

## Dashboard availability recovery

The supplied FlowFuse Dashboard flows now reconcile their persistent alert cache after a clean, non-cancelled and structurally complete monitor run. An old `availability` alert is cleared only when the same device is explicitly proven reachable in an authoritative `shelly-admin.monitor-result/2` snapshot with a complete device list and consistent fleet counters. Normal poll results with `processed: 0` and `total: 0` are accepted when that structural evidence is complete. Genuine offline alerts and devices absent from the snapshot remain active and stored; the reconciled recovery is retained in alert history. Cancelled, failed, issue-bearing and incomplete monitor results never clear cached alerts.

Active `opened`, `updated`, and `present` observation lifecycles are retained consistently; `cleared` and `suppressed` remove only their matching active alert. Regression tests cover 28 stored versus 27 monitored devices, accepted 0/0 poll counters, positive complete work counters, recovered and explicitly offline devices, all five lifecycles, non-availability findings, cancellations, runtime errors, issue states and structurally incomplete snapshots in both supplied Dashboard flows.

## Publication workflow

The source and release archives include `.github/workflows/publish.yml` with Node.js 24, immutable action commits, `npm ci`, the mandatory `npm run check` gate, `npm publish --dry-run`, and npm Trusted Publishing/OIDC with provenance. It does not use a long-lived npm publication token.

No Shelly Admin node types, outputs, message contracts, persistence schemas, discovery semantics, policies, credentials or maintenance actions changed.

## Install

```bash
cd ~/.node-red
npm install @impact0815/node-red-contrib-shelly-admin@1.0.6
```

Or install the supplied package directly:

```bash
npm install /path/to/impact0815-node-red-contrib-shelly-admin-1.0.6.tgz
```

Restart Node-RED after installation and run a read-only discovery/monitor check over representative HTTP and verified-HTTPS devices. If the Dashboard flow was already imported, replace it with the supplied `examples/08-dashboard-safe-change-tls.json`; installing the npm package cannot rewrite an existing Node-RED flow.