# Northline

[中文说明](README.md) | [Windows releases](https://github.com/RoB8080/northline-tarkov/releases) | [Privacy policy](PRIVACY.md#english)

Northline is an independent Windows tactical map and quest journal for Escape from Tarkov. Explore floors, plan routes, check exits and track local progress.

Northline has no floating overlay or global hotkeys. It does not monitor game windows, inject code into processes, read game memory, modify game files, intercept network traffic or track other players.

**Screenshot position starts automatically when the desktop app finds your screenshots folder.** Turn it off or on in View. Your choice stays on this device. On the web, grant access to your screenshots folder or import a one-time snapshot. Use Locate me to center the map and follow new positions. During a raid, with the map page open, Northline reads coordinates and heading only from filenames in Screenshots. It checks timestamps to select the latest capture for the raid. It does not read image pixels for positioning. The marker appears on the main 3D map and updates on a new screenshot. New positions are not saved to raid history.

The x64 installer runs per user. Remove it through Windows Settings → Apps → Installed apps. The standalone executable requires WebView2. The external-data edition downloads verified data on first use and map packs as needed. Back up local progress before removing NorthlineData.

## Code signing policy

Application in preparation. The following credit applies only to releases signed after approval. Check the digital signature on each download.

> Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/)

| Proposed role | Member | Responsibility |
| --- | --- | --- |
| Author | [@RoB8080](https://github.com/RoB8080) | Maintains the source and build scripts. |
| Reviewer | [@RoB8080](https://github.com/RoB8080) | Reviews changes from contributors without commit rights. |
| Approver | [@RoB8080](https://github.com/RoB8080) | Checks the revision, workflow and provenance and manually approves each signing request. |

Confirm the roster before enabling signing. Members must use MFA on GitHub and [SignPath.io](https://about.signpath.io/). The CI account can only submit requests. Only Northline executables and NSIS installers built from this public repository on [GitHub-hosted Windows runners](.github/workflows/release-signpath.yml) qualify under this policy. External content and updater signatures are separate.

[Application and CI checklist](docs/signpath.md) | [SignPath Foundation terms](https://signpath.org/terms) | [Privacy policy](PRIVACY.md#english) | [Source license](LICENSE) | [Third-party notices](THIRD_PARTY_LICENSES.md)
