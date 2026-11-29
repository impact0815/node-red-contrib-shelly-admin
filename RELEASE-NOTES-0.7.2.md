# @impact0815/node-red-contrib-shelly-admin 0.7.2

## Purpose

0.7.2 is a patch release based on the complete 0.7.1 source. It corrects the default TLS certificate hostname/SAN derivation and adds a fail-closed DNS safety gate before certificate deployment.

For the first Canary:

- Inventory name: `Shelly-1OG-Flur`
- Technical device ID: `shelly1pmminig3-34b7dac7defc`
- DNS suffix: `schulte.local`
- Current inventory IP: `192.168.4.26`

The plan now produces exactly:

```text
DNS:shelly-1og-flur.schulte.local
IP:192.168.4.26
```

It no longer derives the default hostname `shelly-shelly1pmminig3-34b7dac7defc.schulte.local` for this named device.

## Changed

- The default DNS SAN is derived from the persisted inventory/device `name`.
- Normalization trims whitespace, transliterates common Unicode/diacritic forms to ASCII, lowercases, replaces non-alphanumeric runs with one hyphen, removes edge hyphens and limits the DNS label to 63 characters.
- Overlong labels receive a deterministic SHA-256 suffix rather than an unstable or ambiguous truncation.
- Empty names, names that cannot produce an ASCII DNS label and normalized-name collisions use the stable `shelly-<technical-device-id>` fallback.
- The TLS plan exposes the DNS-name source, whether a fallback was used, the fallback reason and any colliding device IDs.

## DNS safety gate

Every `tls-plan` resolves the generated DNS SAN and compares all resolved addresses with the device's current inventory IP.

- No address: `dns-unresolved`; plan is not eligible.
- Addresses resolve but none match the inventory IP: `dns-inventory-ip-mismatch`; plan is not eligible.
- At least one address matches: `matched`; the other existing gates still apply.

`tls-deploy` calls the same plan and then repeats the DNS gate immediately before broker issuance. A negative gate blocks the broker request, certificate/key upload and reboot. The dashboard model and TLS card retain and display the DNS gate result.

## Identity and compatibility

- The technical Shelly device ID remains unchanged as the inventory key, exact selector, PKI request component and pre-/post-deployment device-identity check.
- Config-node type `shelly-admin-config`, existing config-node ID `fdf7289dd829149e` and Discovery/Monitor/Maintenance `admin` references are preserved.
- Broker socket, public-CA integration, fresh-backup gate, dashboard node IDs, output wiring and existing flows are preserved.
- Existing explicit `msg.certificate.dnsName` overrides remain supported, but are subject to the same DNS-to-inventory-IP gate.

## Canary-first acceptance

Before the first real deployment, run `tls-plan` only for exact device ID `shelly1pmminig3-34b7dac7defc` and verify:

```text
DNS SAN:       shelly-1og-flur.schulte.local
Resolved IP:   192.168.4.26
Inventory IP:  192.168.4.26
DNS gate:      matched
IP SAN:        192.168.4.26
Plan:          eligible
```

Do not deploy if the DNS gate reports `dns-unresolved` or `dns-inventory-ip-mismatch`. Hardware-in-the-loop issuance, upload, reboot and HTTPS verification must still be completed on this physically recoverable Canary.

## Explicitly deferred

A dedicated mechanic to install and roll certificates across all supported devices is a **next-version requirement**. It is intentionally not implemented by this patch. The first priority is to validate the corrected hostname/SAN and DNS gate on the single Canary before designing fleet selection, batching, rollout state, pause/resume and failure containment.

## Automated verification

The release build runs dependency-free lint, the complete Node.js regression suite and `npm pack --dry-run`. Added regressions cover:

1. the exact Canary DNS and IP SANs;
2. Unicode, punctuation and overlong-name normalization;
3. empty/unusable-name fallback;
4. normalized-name collision fallback;
5. successful DNS-to-inventory-IP matching;
6. unresolved DNS blocking;
7. resolved-address mismatch blocking;
8. continued technical-device-ID verification; and
9. dashboard preservation and DNS-gate display.
