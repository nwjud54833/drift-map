# Developer distribution runbook

## Release notes

**CLI 0.1.4** fixes silent success when Node receives a linked executable path. A breaking comparison must report the finding and exit 1. The CLI now resolves its own locked parser dependencies even in a full web checkout. Version output, package metadata and installation guidance reflect the distributed binary.

**VS Code 0.2.1** includes the DriftMap icon, current commands, contract comparison screenshots, and updated privacy and installation guidance. The extension keeps the existing `driftmap.driftmap` identifier and `vscode://driftmap.driftmap/auth-callback` callback. Its local engine and authentication protocol are unchanged.

These files are candidates. Production download URLs still refer to earlier releases until a separate deployment. Do not publish or overwrite an existing version. The published npm release 0.1.1 supports `compare` and does not contain the new developer authentication commands.

## Install the candidates locally

Use a supported Node.js LTS release with npm and VS Code 1.90 or newer. Put the three reviewed files together in an empty directory. Compare the manifest with an independently approved revision. A checksum alone does not authenticate the publisher.

```sh
sha256sum -c SHA256SUMS.txt
npm init -y
npm install --offline --ignore-scripts --save-dev ./driftmap-cli-0.1.4.tgz
npx --offline driftmap-cli --version
code --install-extension ./driftmap-0.2.1.vsix
```

On macOS use `shasum -a 256 -c SHA256SUMS.txt`. In PowerShell compare `Get-FileHash -Algorithm SHA256 *.tgz,*.vsix` against both approved digests before installation.

Save `{"id":1,"currency":"USD"}` to old.json and `{"id":1}` to new.json. Run `npx --offline driftmap-cli diff old.json new.json` and require a breaking finding at `/currency` with exit 1. Run it again with old.json on both sides and require exit 0. A blank successful response is a failure. On older downloads, run `node node_modules/driftmap-cli/dist/cli.js` with the same arguments if linked execution is unreliable.

In VS Code run **DriftMap: Compare API Contracts**, choose old.json then new.json and inspect Problems. Local comparisons do not require sign-in. Cloud actions require a trusted workspace. Browser Workbench access requires authentication. Keep secrets out of sample files, reports and review links. See [developer authentication](developer-auth.md) for login and revocation.

## Validate before approval

1. Follow [the download build instructions](downloads.md). Use the exact artifacts named by the manifest. Review both MIT licenses, dependency notices and SBOMs.
2. Run the package, security and database tests. Run the clean install matrix and keyring checks on all three operating systems for the actual candidate revision. Verify both macOS Keychain and Linux Secret Service, including missing-keyring failure.
3. In isolated profiles and an authorized test environment, verify CLI browser and device consent, refresh, workspace switching and revocation. In the installed VS Code host verify the operating system returns control from the browser, SecretStorage survives a restart and logout clears the session. Do not use production accounts for these write tests.
4. On approved main run **Verify developer downloads and prepare provenance** with publishing unchecked. Verify both downloaded artifacts against the exact SHA and expected signer using [these commands](downloads.md#verify-build-provenance). Stop on any failure. Do not repack an attested artifact.

## npm owner setup

The existing package is [driftmap-cli](https://www.npmjs.com/package/driftmap-cli). Confirm authorized control through npm account settings. A matching repository URL does not confer ownership. Do not use the unrelated npm name driftmap.

1. In GitHub repository settings create the **npm-release** environment restricted to main. Require an independent reviewer and prevent self-review. Leave the release variable unset.
2. In npm package Settings → Trusted Publisher select GitHub Actions. Enter owner **nwjud54833**, repository **drift-map**, workflow filename **release-attestation.yml**, environment **npm-release**. Permit only direct publishing. Use GitHub-hosted runners and npm 11.5.1 or later. No stored npm token is required. See [npm trusted publishers](https://docs.npmjs.com/trusted-publishers/).
3. Only after separate approval of the commit and digests, set the repository variable `DRIFTMAP_NPM_RELEASE` to `approved` for that release. Dispatch the workflow on main with `publish_cli` checked and `approved_cli_sha256` matching the approved CLI tarball. Approve the environment only after verifying the SHA, checks and digests. Clear the variable immediately after the attempt. The job passes the verified tarball to npm with provenance and lifecycle scripts disabled.
4. Confirm the exact registry version, tarball SHA-256 and npm provenance match the release. Run a clean version-pinned install and `npm audit signatures`. Update the registry install examples only after success. If verification fails, keep the old install guidance and investigate before changing dist-tags.

## VS Code publisher setup

Check [Manage Publishers](https://marketplace.visualstudio.com/manage) with the authorized Microsoft identity. Verify rights to the exact **driftmap** publisher. An empty search or 404 does not reserve it. If unavailable, stop. Changing the ID requires coordinated callback, authentication and upgrade testing.

Confirm the screenshots at the URLs in the packaged README are the approved captures before publication. After separate approval, use the Marketplace portal to upload the exact verified VSIX to **driftmap.driftmap**. Do not rebuild during upload. Follow [Microsoft's publishing instructions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension). Check the listing, icon, screenshots, privacy link and fresh installation on each platform. Marketplace signing can change the served bytes. Verify the Marketplace signature and compare the installed contents against the reviewed package.

## Recovery

Keep previous signed or verified artifacts and immutable links. Stop promotion on a failed gate. If already public, pause distribution and direct users to a known-good version. Preserve the release evidence and publish fixes under new versions after approval. Never reset service data or revoke unrelated customer sessions to recover a tool release.
