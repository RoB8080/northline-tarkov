# Northline Web

Use Node 24 with the checked-in `maps/` and `public/catalog/` data. From the repository root, run `npm ci` followed by `npm run build:web`. Only publish `dist-web/` to Cloudflare Pages. No desktop build, private log service, Worker API or user credentials are needed to run the site.

The static overview lives at `/`. Bookmark `/app` for the workspace. Pages serves `app.html` at that path. Keep the empty top-level `404.html` to prevent SPA fallback for missing assets and map packs. Do not add a catch-all rewrite. The homepage and first-run guide share four static WebP previews from `ui/showcase/`. The homepage requests the selected preview only and never starts the map renderer.

## Map distribution

Set the public build variable `VITE_PACKS_BASE_URL` to the HTTPS directory that contains `blobs/`, for example `https://cdn.example.org/packs/`. The default is `/packs/` at the site origin. Do not put credentials or signed query strings in this value.

* Use the same schema-2 distribution as desktop. Publish each file from `maps/<name>` listed in `dist-web/packs.json` as `packs/blobs/<sha256>`, or reuse those objects from an existing desktop distribution. The initial manifest is pinned in the Pages build. On a missing blob the web client refreshes the index once from the configured distribution origin and retries the named member after validating its descriptor. Older clients without this fallback may need a page reload.
* Allow GET from the Pages origin. Serve bytes unchanged with no automatic Content-Encoding on the NNV1 gzip blobs. Do not rewrite missing blobs to HTML. Publish the blobs before switching Pages builds.
* The app verifies the manifest and member digests, then caches the bytes by content hash in browser Cache Storage. Opening the web map checks the lightweight manifest and local members only. Select Download Map Pack to fetch the missing bytes for the entire map group, including navigation. Cancel or switch maps to abort. No member is published to the cache before the complete download passes verification. Page scripts, small public indexes, external prices, images and Wiki requests have separate lifetimes. Browser eviction or private browsing can prevent cache reuse.

## Local access

Open Settings → Game directories. In compatible browsers, choose Logs and Screenshots separately. Access is read-only and the tab checks for changes every 2.5 seconds while running. Background tabs can be throttled. On a return visit use Resume in the header or settings. Disconnect removes the stored directory handle. Other browsers offer a one-time folder snapshot. Choose the folder again to update it.

The browser stores preferences, profiles, parsed task states and raid records in IndexedDB for the current origin. It reads screenshot coordinates from filenames only. Folder contents, raw logs and account identifiers are not sent to the server. Progress backups in Settings → Updates & Data cover the three profiles and parsed task states. They exclude directory handles, raid history and caches. Import replaces those profiles.

Wiki and market requests go directly to public providers. Wiki requests use anonymous CORS. The source link remains available when the provider is offline. For local testing use a secure context or loopback HTTP and a static server with the same blob layout.

## Publishing both feeds

Use one publisher at a time for the bucket. Do not run legacy release or rollback jobs during a feed update. With Node 24 and the Cloudflare API token, account ID, R2_BUCKET and NORTHLINE_STORE_PUBLIC_KEY set in the environment, build the web app and run `npm run export:store -- feed` with the dedicated signing key outside the repository. Use the same map source for both builds.

Run `npm run sync:r2 -- feeds --dry-run` to compare the local payloads with R2, then `npm run sync:r2 -- feeds` to upload missing objects, switch both manifests, verify their contents and immediately remove obsolete hash-named blobs. This command reads `dist-web/packs.json`, `maps/` and `.local/store-feed/cdn/`. Keep the prior generation locally if rollback is needed. Re-publish its blobs before switching back.

For cleanup alone, use `npm run sync:r2 -- prune --dry-run` then `npm run sync:r2 -- prune`. Both live indexes must be available and consistent, including signatures for all 15 groups. Only unreferenced hashes under `packs/blobs/` and `data/v1/blobs/` are eligible. This is separate from the older archive distribution workflow. If publication is interrupted, rerun the complete feed command before collecting objects.
