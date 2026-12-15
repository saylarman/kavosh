# Security

Run development services on loopback. Keep the environment file, logs and storage directory private at the Windows filesystem ACL level. File reads must use metadata from an authorized application record and a trusted storage directory. Signature checks and checksums are independent of malware scanning. The storage adapter has no user-facing media endpoints yet. Authentication MFA, invitation and recovery workflows, privilege administration and production security acceptance remain open.

## Revision 20 provider media boundary

Telegram media uses provider-issued file references, a fixed HTTPS host, an IPv4 public-address allow policy, DNS validation with address pinning, redirect rejection, response limits and format checks. Collected media uses generated private storage keys and independently authorized observation file grants. Provider credentials and references stay server-side. The worker checks current access and its lease before publishing file metadata. Remaining work includes profile media, broader orphan recovery and live acceptance.

Instagram JPEG and MP4 transfer use the same pinned streaming boundary with Meta CDN hostname checks and strict MIME validation. MP4 also requires a bounded file-type box. The Graph request verifies the owned post before and after transfer. Signed URLs and credentials are excluded from persisted media job records and public responses.

Invitation and account recovery links carry one-time tokens in URL fragments. The page consumes the fragment without adding it to browser history, keeps it in memory, and sends it only in the same-origin confirmation request. Opening a new fragment cancels the previous UI request and discards its pending result. The API remains responsible for token digest verification, expiry, replay prevention and session revocation.
