# @impact0815/node-red-contrib-shelly-admin 0.8.0

## Purpose

0.8.0 turns the successfully validated 0.7.3 Canary transaction into an explicit, guarded TLS fleet rollout. It keeps the existing config-node ID, PKI broker boundary, public-CA mount, certificate upload transaction, backup gate and post-reboot validation intact.

## Two explicit “all devices” modes

The Maintenance runtime accepts `msg.deploymentMode` for confirmed `tls-deploy` actions:

- `missing-only`: plan every selected device, skip devices whose current HTTPS endpoint is already verified, and deploy only to eligible devices without verified HTTPS;
- `force`: issue a new certificate and redeploy every eligible selected device regardless of its previous TLS state;
- `selected`: the backward-compatible default for the existing single-device/explicit-selection path.

Fleet-wide modes require `msg.allowAll === true` and real deployments still require `msg.confirm === true`. Invalid modes fail closed. Processing remains strictly sequential with `maxSimultaneouslyUnavailable: 1`; unsupported devices are recorded and the remaining fleet continues when `failFast:false`.

## TLS recheck and retained evidence

After each successful upload, reboot and verified HTTPS recovery, the runtime performs another read-only TLS plan. The result includes:

- current HTTPS state and check time;
- CA trust and hostname/SAN match;
- DNS-SAN and IP-SAN match;
- issued/served fingerprint match;
- technical device-identity match;
- SHA-256 fingerprint, certificate expiry and remaining days;
- DNS and IP SANs; and
- a separate recheck error if the deployment succeeded but the additional status refresh could not be completed.

Private keys and PEM material are never retained in maintenance history or sent to the browser.

## Normal flow UI

`examples/08-dashboard-safe-change-tls.json` now exposes:

1. a fleet-wide TLS status recheck;
2. “deploy to all without verified HTTPS”;
3. “re-create and redeploy for all”;
4. verified/missing/unknown fleet counters;
5. per-device current TLS state and expiry;
6. Canary/fleet certificate fingerprint, CA trust, SANs, algorithm/curve and identity evidence; and
7. the same safe TLS metadata in the regular fleet device-detail view.

The Node-RED Maintenance editor device overview also shows the latest TLS check, expiry, SANs, fingerprint and validation dimensions.

## Safety and compatibility

- Version: `0.7.3` → `0.8.0`.
- Config-node type `shelly-admin-config`, config-node ID `fdf7289dd829149e`, all `admin` references and existing flow node IDs remain unchanged.
- Existing `tls-plan`, selected-device `tls-deploy` and `tls-renew` messages remain compatible.
- DNS-to-inventory-IP validation is repeated before every issuance.
- Native fresh-backup gating, exact JSON POST chunk reconstruction, complete certificate-before-key ordering and final `restart_required:true` acceptance remain mandatory.
- Real hardware-in-the-loop rollout cannot be performed by the build container. Run a fleet plan/recheck first, then use `missing-only` before considering `force`.
