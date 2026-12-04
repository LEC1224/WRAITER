# WRAITER Cloud operations

WRAITER Cloud serves the browser editor, account and mail flows, cloud document library, and suggestion review. The server and browser build use the same release. The data directory contains the SQLite database, including account metadata, documents in the chosen storage format, private key wrappers, sessions and any legacy records awaiting migration.

## Run locally

Use Node.js 24. Install the locked dependencies with `npm ci`, then run the following from the checkout.

```powershell
npm run build:web
node --env-file=cloud/.env.example cloud/server.cjs
```

The web build prepares the same pinned English grammar model as the desktop build and stages about 279 MB of optional files under `dist-web/assets/english-grammar/`. Serve that directory on each web origin. The editor downloads the pack only when a writer chooses **Download English grammar** in Settings. `npm run test:web-grammar` exercises installation, interrupted downloads and offline inference against a temporary local account.

Open `http://127.0.0.1:3020`. To enable registration and password reset, set a transactional mail transport and a verified sender in a private environment file. Configure the initial suggestion administrator and relay as described in the [suggestion guide](SUGGESTIONS.md).

## Configure a hosted service

Set `WRAITER_ORIGIN` to the site's HTTPS origin, `WRAITER_SECURE_COOKIES=1`, and `WRAITER_DATA_DIR` and `WRAITER_STATIC_DIR` to the database and built browser directories. Terminate TLS at the reverse proxy, preserve the Host header and set `WRAITER_TRUST_PROXY=1` when the service accepts traffic only from that proxy. The `/api/health` response reports service and mail readiness. A second origin can share the account store with its own assets, cookies and sender. See [alternate hostname configuration](WRAITER-CLOUD-ALTERNATE-HOST.md).

For a distributable server archive, run `npm run package:cloud`. It builds the browser from the current checkout in a private staging directory and bundles that build with the server and locked SMTP and identity-token dependencies. Extract the archive into a fresh application directory and run `npm ci --omit=dev` there. When running directly from a checkout with SMTP, install that dependency with `npm ci --prefix cloud`.

Run `npm run verify` in the extracted directory before deploying. It starts a loopback server with a temporary database, signs in a synthetic account, checks the browser and service versions, and verifies the byte length and SHA-256 digest of every optional grammar asset over HTTP. From a source checkout, `npm run verify:cloud -- <extracted-directory>` also compares the release manifest with the source pins. Supply the protected production configuration separately for deployment.

## Enable social sign-in

Register Google, Microsoft, Facebook and GitHub separately and add their credentials to the protected service environment. Desktop and web share the cloud callbacks. The setup guide includes both hostnames, the exact redirect paths, the environment variables and a release check. [Social sign-in setup](../cloud/ops/SOCIAL-SIGN-IN.md)

## Roll out private document access

Deploy the matching cloud server and browser build on both hostnames before distributing the new desktop client. Both sites share each account's vault. Existing libraries keep their current format until the writer chooses **Document access → Upgrade document protection**. After upgrading, the writer needs a desktop or web client that supports private vaults. The upgrade also preserves access through any existing recovery key.

Both hostnames must use the same running cloud service for cross-site device approval. It holds each encrypted approval in memory for up to five minutes. After a restart, the writer can request a new code. See the [privacy guide](PRIVACY.md) for what an upgrade means for older backups.

## Optional unencrypted cloud storage

Deploy the matching server and browser bundle for both hostnames before distributing the desktop update. An account's storage choice applies to both sites. Accounts that have changed storage mode require a client that understands that setting. Opted-out clients use a separate, server-readable transport key for document uploads. The service opens each upload and stores the title, project JSON and editing journal in plaintext in SQLite. Switching modes never sends a private vault key to the service. Protect the database and backups accordingly. Switching private encryption back on replaces the live plaintext and generates a new private key. Older backups and filesystem copies retain their original protection.

Clients stage encrypted replacements one document at a time. The server verifies all source revisions and commits the library and storage setting in one transaction. Inactive staging expires after twenty minutes and a service restart clears it. Older wrapped private vault descriptors are retained so writers can recover outstanding browser drafts with their original credentials.

## Windows deployment example

The included PowerShell helpers use dedicated directories under `%ProgramData%\WRAITER`. The startup helper expects the application under `cloud`, browser assets in `cloud\dist-web`, and private settings in `cloud\config\server.env`. The proxy directories are `proxy` and `proxy-alternate`. Store operator-only staging and rollback files under `operator`. Give the operator, Administrators and SYSTEM access to that staging directory before placing credentials there.

From Windows PowerShell, run `cloud/ops/windows-cloud-startup.ps1 -Action Install` on the prepared server to register the limited service account and startup task. The same script accepts `Start`, `Stop` and `Status`. The supervisor writes service state and rotates logs in the application's `.runtime` directory. Keep the data and configuration outside the proxy document root.

For IIS, configure URL Rewrite and ARR to forward the original Host. Run the primary proxy helper with the intended DNS name and the path to an existing proxy configuration containing the approved direct-origin restriction. Use `-IssueCertificate` and `-WinAcme` when issuing a certificate with win-acme. The alternate helper uses the primary proxy’s restriction and its own hostname and certificate.

```powershell
.\cloud\ops\windows-cloud-iis.ps1 -SiteHost write.example.org -OriginRestrictionTemplate $trustedProxyConfig
.\cloud\ops\windows-cloud-alternate-iis.ps1 -SiteHost books.example.net -Action Prepare
```

## Back up and restore

For a consistent online SQLite snapshot, run `node cloud/backup.cjs --data-dir <data-directory> --output <backup-file>`. It checks SQLite integrity and writes the byte count and SHA-256 digest alongside the snapshot. Keep the database, configuration and key material in protected storage.

The Windows backup helper can pull one verified copy daily over SSH. In the example layout, the server uses `C:\ProgramData\WRAITER\cloud` and `C:\ProgramData\WRAITER\proxy`. Install the helper on the backup machine with a dedicated SSH identity and a known-hosts file containing the verified server host key.

```powershell
.\cloud\ops\windows-cloud-backup.ps1 -Action Install -Server 'operator@backup-origin.example.org' -IdentityFile $identity -KnownHostsFile $knownHosts
```

The helper saves the connection settings in the protected backup directory and uses them for scheduled runs. The snapshot includes the database, primary server environment and proxy configuration. Back up any separate alternate-site and suggestion configuration in protected storage as well. Check the task’s `Status`, latest successful completion, and snapshot digest. A task installed as SYSTEM needs access to the supplied SSH identity and known-hosts file.

Before restoring, verify the hashes and SQLite integrity on a copy, stop the service, and retain a rollback copy of the existing database and configuration. Restore a matching database and schema version, preserving wrapped document keys. Restart and check health and sign-in with a test account. A restored database includes its saved sessions.
