# Optional Offline Ed25519 License Verification

Commercial licensing is implemented as an isolated, build-time-togglable offline verification module using Ed25519 cryptographic signatures. During development (and in open builds), the gate is disabled; for commercial distribution (e.g., Kiwify), keys are signed with the author's private key and verified strictly offline by the embedded public key.

## Considered Options

- **Online license server / third-party activation API**: Rejected because any remote activation check creates ongoing infrastructure or vendor dependency that contradicts lifetime offline ownership.
- **No licensing capability at all**: Rejected because the author wants the option to ship keyed commercial builds without re-architecting later.

## Consequences

- Customers can reinstall and use their purchased build forever even if the author's website or store disappears.
- Remote revocation of leaked keys is not possible; this trade-off is intentionally accepted in favor of zero server coupling and frictionless buyer experience.
