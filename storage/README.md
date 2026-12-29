# Shared Android icons

From this directory, use Node 22+ and the Neon CLI with the intended project
and branch linked. Confirm Object Storage is available in that region.

```sh
npm install
neon config plan
# Check that the only intended change is the private uploads bucket.
neon deploy
node --env-file=.env.local smoke.mjs
```

Use .env if the CLI wrote there. The smoke test creates a unique text object
under smoke/, lists that key, and verifies the downloaded contents. It leaves
the test object available for inspection. Never commit credentials.

Set AWS_ENDPOINT_URL_S3, AWS_REGION, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY
from that branch on the Spring service only. With no endpoint configured the
icon routes are disabled. Set ICON_PUBLISHER_CLERK_ID to one trusted Clerk user
ID to allow publication. Without it, the catalog is read-only. Use matching
Postgres and storage branches. Hibernate's existing schema update creates
app_icons with package_name as the primary key.

On the publisher's Android device, open App Settings and enable the app.
Visible enabled rows with local icons check the catalog and automatically
publish missing icons. Only use a trusted device with original icons. The
publisher is responsible for icon authenticity. No user-specific overrides.
Other Android devices keep local rendering. On iOS, open the synced app list
or detail and verify its icon. Missing icons retain the existing fallback.
Reopen after one minute to retry a miss. Signed links expire in five minutes.

The client can only PUT to pending-icons/. The backend validates and re-encodes
a PNG (up to 256 KiB and 512x512) before inserting a unique published key.
The limits apply at publication, not to bytes transferred to temporary storage.
Interrupted uploads can leave temporary objects. Periodically clear abandoned
pending-icons/ objects older than a day. Never use that prefix for published files.
