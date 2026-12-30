# Security

Use [GitHub private vulnerability reporting](https://github.com/hummusonrails/first-blood/security/advisories/new) for risks to keys, transactions, the local collector or the public site. Describe the affected revision, expected behavior, impact and a minimal reproduction with dummy values. Never attach live keys, signed transactions or authenticated URLs.

Only use disposable accounts on Arbitrum Sepolia. Check the [configuration and limits](Docs/Getting-started.md#measure-a-live-pulse) before signing. Keep the collector on loopback. The code is experimental and has not been independently audited.

If a credential leaks, stop the collector and discontinue use of the affected credential. Revoke compromised provider credentials through the provider. Generate a fresh account or feed key for future sessions as appropriate. A key removed from the working tree may still be present in Git history.
