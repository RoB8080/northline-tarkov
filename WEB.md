# Northline Web

Use Node 24 with the checked-in `maps/` and `public/catalog/` data. From the repository root, run `npm ci` followed by `npm run build:web`. Only publish `dist-web/` to Cloudflare Pages. No desktop build, private log service, Worker API or user credentials are needed to run the site.

## Map distribution

Set the public build variable `VITE_PACKS_BASE_URL` to the HTTPS directory that contains `blobs/`, for example `https://cdn.example.org/packs/`. The default is `/packs/` at the site origin. Do not put credentials or signed query strings in this value.

* Use the same schema-2 distribution as desktop. Publish each file from `maps/<name>` listed in `dist-web/packs.json` as `packs/blobs/<sha256>`, or reuse those objects from an existing desktop distribution. The manifest is pinned in the Pages build. Keep older blobs available to clients running an earlier build.
* Allow GET from the Pages origin. Serve bytes unchanged with no automatic Content-Encoding on the NNV1 gzip blobs. Do not rewrite missing blobs to HTML. Publish the blobs before switching Pages builds.
* The app verifies the manifest and member digests, then caches the bytes by content hash in browser Cache Storage. Scenes and navigation download on demand. Page scripts, small public indexes, external prices, images and Wiki requests have separate lifetimes. Browser eviction or private browsing can prevent cache reuse.

## Local access

Open Settings → Game directories. In compatible browsers, choose Logs and Screenshots separately. Access is read-only and the tab checks for changes every 2.5 seconds while running. Background tabs can be throttled. On a return visit use Resume in the header or settings. Disconnect removes the stored directory handle. Other browsers offer a one-time folder snapshot. Choose the folder again to update it.

The browser stores preferences, profiles, parsed task states and raid records in IndexedDB for the current origin. It reads screenshot coordinates from filenames only. Folder contents, raw logs and account identifiers are not sent to the server. Progress backups in Settings → Updates & Data cover the three profiles and parsed task states. They exclude directory handles, raid history and caches. Import replaces those profiles.

Wiki and market requests go directly to public providers. Wiki requests use anonymous CORS. The source link remains available when the provider is offline. For local testing use a secure context or loopback HTTP and a static server with the same blob layout.
