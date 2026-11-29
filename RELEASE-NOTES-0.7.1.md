# @impact0815/node-red-contrib-shelly-admin 0.7.1

## Purpose

0.7.1 is a patch release based on the complete 0.7.0 source. It fixes the config-node editor persistence defect that could export `tlsAutomationEnabled: false` and the default `pkiDnsSuffix: "home.arpa"` even after a user selected Easy-RSA automation and entered a custom suffix such as `schulte.local`.

## Fixed

- Separated editor default population from save-time value capture.
- Read boolean, text and numeric Easy-RSA controls from their live editor inputs when the config dialog is saved.
- Prevented missing/unmounted editor inputs from overwriting already persisted values with migration defaults.
- Verified save, JSON serialization/export and editor reload with:
  - `tlsAutomationEnabled: true`
  - `pkiDnsSuffix: "schulte.local"`
- Verified runtime normalization of all Easy-RSA fields, including broker socket, public CA path, DNS/IP SAN policy, validity, renewal window, upload chunk size and timeout/backup gates.

## Compatibility

- The existing config-node type remains `shelly-admin-config`.
- The deployed config-node ID `fdf7289dd829149e` and existing Discovery, Monitor and Maintenance `admin` references remain unchanged.
- Missing 0.7.0 TLS settings still migrate safely to automation disabled and `home.arpa`.
- Discovery, Maintenance, Monitor, Dashboard, output wiring, state migrations, the Unix-socket PKI broker integration and public-CA integration are unchanged.
- The CA private key remains outside the Node-RED container.

## Verification

The release build runs the complete lint and regression suite, including the new 0.7.1 editor persistence tests, followed by `npm pack --dry-run`. The new tests cover:

1. editor save of every Easy-RSA field;
2. flow serialization/export and JSON reload;
3. preservation of `fdf7289dd829149e` and its `admin` references;
4. editor repopulation after reload;
5. runtime use of the persisted settings;
6. safe 0.7.0 migration defaults; and
7. preservation of saved values when an editor input is unavailable.

No hardware-in-the-loop certificate deployment was run in the build container. Continue to use one uncritical, physically recoverable Shelly as the first TLS canary and retain the existing backup gate and HTTP recovery path.
