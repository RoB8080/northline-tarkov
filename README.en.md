# Northline

[中文说明](README.md) | [Windows releases](https://github.com/RoB8080/northline-tarkov/releases) | [Privacy policy](PRIVACY.md#english)

Northline is an independent Windows tactical map and quest journal for Escape from Tarkov. Explore floors, plan routes, check exits and track local progress. The minimap shows your last screenshot position. Northline does not inspect game memory or track other players.

The x64 installer runs per user. Remove it through Windows Settings → Apps → Installed apps. The standalone executable requires WebView2. The external-data edition downloads verified data on first use and map packs as needed. Back up local progress before removing NorthlineData.

## Code signing policy

Application in preparation. The following credit applies only to releases signed after approval. Check the digital signature on each download.

> Free code signing provided by SignPath.io, certificate by SignPath Foundation

| Proposed role | Member | Responsibility |
| --- | --- | --- |
| Author | [@RoB8080](https://github.com/RoB8080) | Maintains the source and build scripts. |
| Reviewer | [@RoB8080](https://github.com/RoB8080) | Reviews changes from contributors without commit rights. |
| Approver | [@RoB8080](https://github.com/RoB8080) | Checks the revision, workflow and provenance and manually approves each signing request. |

Confirm the roster before enabling signing. Members must use MFA on GitHub and [SignPath.io](https://about.signpath.io/). The CI account can only submit requests. Only Northline executables and NSIS installers built from this public repository on [GitHub-hosted Windows runners](.github/workflows/release-signpath.yml) qualify under this policy. External content and updater signatures are separate.

[SignPath Foundation terms](https://signpath.org/terms) | [Privacy policy](PRIVACY.md#english) | [Source license](LICENSE) | [Third-party notices](THIRD_PARTY_LICENSES.md)
