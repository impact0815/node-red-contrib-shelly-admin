# @impact0815/node-red-contrib-shelly-admin 1.0.1

## Purpose

1.0.1 is a privacy and release-hygiene patch for the stable 1.0 line. Version 1.0.0 unintentionally retained environment-specific names and identifiers in historical documentation and regression fixtures. No passwords, API tokens, npm/GitHub credentials, production private keys, or CA key material were included.

## Privacy cleanup

The affected examples now use only synthetic or documentation-safe values:

- device name: `Shelly-Canary`;
- technical device ID: `shelly1pmminig3-aabbccddeeff`;
- DNS suffix: `home.arpa`;
- certificate hostname: `shelly-canary.home.arpa`;
- IP address: `192.0.2.42` from the RFC 5737 documentation range; and
- timeout-test identifier: `112233445566`.

Historical release notes, build information, German TLS guides, and the related regression fixtures were updated consistently. A dedicated regression test now scans the release source and fails if any of the known disclosed values reappear.

## Safety documentation

The English and German READMEs now contain matching, explicit safety disclaimers. They describe the real administrative risks of configuration changes, firmware maintenance, backups and restore planning, reboots, TLS certificate deployment, and fleet operations. They require dry-run review, a non-critical Canary, verified backups, a tested recovery path, and sequential rollout. They also warn users to keep private CA keys and device credentials out of flows, messages, logs, dashboards, screenshots, support bundles, and public repositories. The optional Easy-RSA/private-CA integration remains clearly marked as optional and requires PKI and recovery knowledge. Use of the software and its administrative functions remains at the user's own risk.

## Runtime compatibility

There are no runtime or Node-RED flow-contract changes in 1.0.1:

- node types, config-node IDs/references, three-output contracts, Context state, inventory, history, and existing flows remain compatible;
- Dashboard HTTPS states and counters are unchanged;
- TLS capability, DNS, backup, confirmation, sequential rollout, and post-deployment verification gates are unchanged;
- the private-CA integration remains optional and disabled by default; and
- the production PKI broker remains Unix-socket-only.

## Upgrade

1. Back up the Node-RED user directory or Docker `/data` volume.
2. Install `@impact0815/node-red-contrib-shelly-admin@1.0.1` and restart Node-RED.
3. Keep the existing `shelly-admin-config` node and its references.
4. Existing imported Dashboard flows do not need to be replaced solely for this privacy patch; the supplied 1.0.1 Dashboard artifact is functionally unchanged from 1.0.0.
5. Deprecate 1.0.0 in npm after 1.0.1 is available, with a message directing users to 1.0.1 or later.

## Publication note

The already published 1.0.0 cannot be overwritten. Keep the release history transparent and publish 1.0.1 as the corrected `latest` version. The recommended 1.0.0 notice is:

> Superseded by 1.0.1. Version 1.0.0 unintentionally contained environment-specific example/test identifiers. No passwords, API tokens, CA private keys, or production credentials were included.

## Verification boundary

The release is validated by the automated lint, regression, package-content, archive, checksum, and privacy checks recorded in `BUILD-INFO.md`. No hardware-in-the-loop Shelly or fleet certificate rollout was performed in the build container; the documented Canary-first acceptance process remains required for real device changes.
