# Developer downloads

The public pages at /downloads, /downloads/vscode and /downloads/cli serve two reviewed artifacts from frontend/public/downloads. No package is published during a build. A browser downloads each artifact directly without a session. The downloadable CLI is a build of packages/driftmap, distinct from the version already on npm.

## Prepare assets locally

1. Install the locked frontend and packages/driftmap dependencies with npm ci in each directory. Use Node 22 and put @vscode/vsce 3.9.2 on PATH in an isolated tools directory.
2. From the repository root run `node scripts/package-downloads.mjs`. The extension prepublish script and npm prepack script build the two entry points. The generator writes the packages, frontend/lib/downloads/manifest.json and SHA256SUMS.txt together. Retain the exact reviewed artifacts. Repacking a VSIX can change its digest.
3. Inspect both archives, check the included notices and compare bundled code with the build output. Verify SHA256SUMS.txt from the assets directory using `sha256sum -c SHA256SUMS.txt` or the platform equivalent. The digest checks integrity. It is not a developer signature.
4. Install the VSIX in an isolated profile. For the CLI, install the tarball in an empty project. Exercise the examples against both builds before changing the pinned registry version. The npm registry currently hosts `0.1.1` (which supports `compare`), whereas the downloadable `0.1.3` archive adds `diff`, `--config` custom rule overrides, `--insights`, and secure developer authentication commands (`login`, `logout`, `whoami`, `auth`, `workspace`). It is versioned ahead of npm pending separate publish approval.
5. Run the frontend suite and test anonymous downloads from the built app. Review all staged assets before committing. Do not retain superseded archives accidentally.

## Future GitHub Releases

After separate approval, create a versioned release for the reviewed commit. Attach the two files named by the manifest and SHA256SUMS.txt without repacking. Compare public downloads byte for byte with the reviewed artifacts and check that anonymous access works before redirecting any links. Keep same-origin links if repository visibility would require sign-in. Never replace an already published asset with different bytes under the same version.

The editor icon is the [official Microsoft asset](https://code.visualstudio.com/assets/branding/code-stable.png) used to identify editor compatibility under the [VS Code brand guidelines](https://code.visualstudio.com/brand). The screenshots are isolated editor captures with synthetic inputs. The examples are public sample files and must never contain customer data or credentials.
