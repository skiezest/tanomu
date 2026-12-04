# Releasing Tanomu

Everyone who downloads Tanomu gets new versions on their own. You publish a release with one command; installed copies find it within a few hours, download it in the background and offer **Restart to update**.

## Publish a release

From a checkout of `main` (all changes committed):

```sh
npm run release -- patch --notes "Faster board. Updates wait for your agents."
```

That is the whole routine. The script (`scripts/release-mac.mjs`):

1. Works out the version: `patch`, `minor` or `major` counts on from the newest version already published (or package.json), or give one outright (`0.3.0`). It refuses a version installed copies would never take.
2. Checks this Mac has the release signing certificate before building anything.
3. Builds the commit in a clean temporary checkout (never an agent's worktree: a linked `node_modules` makes an app that can't start), with the version and the feed's address (`https://tanomu.cucos.zip/updates`) baked in. One universal app for Apple silicon and Intel: the Swift helpers are compiled for both (`scripts/native-arch.mjs`).
4. Signs the app and the dmg with Tanomu's own certificate (below), and checks every signature and that the app is pinned to that certificate. Any failed check stops it before anything is uploaded.
5. Uploads the zip, its blockmap and the dmg (also as `Tanomu.dmg`, which the website's link points at) as a GitHub release `v<version>` on `skiezest/tanomu` (a draft until every file is there), then updates the feed, last, so it never points at files that aren't there yet.
6. Writes the version into package.json, commits "Release Tanomu x.y.z" and tags it `v<x.y.z>`.

It prints the release page, the feed and the website's download link. Files and `verification.txt` stay in `dist-release/<version>/`.

| Option | |
|---|---|
| `--notes "…"` or `--notes-file notes.md` | What's new. Shown on the release page and in Settings › About. |
| `beta` or `0.3.0-beta.1` | A beta: only Macs on the Beta channel (Settings › About) get it. A later normal release reaches beta testers too. |
| `--ref <branch, tag or commit>` | Release something other than HEAD. |
| `--to <folder> --feed-url <url>` | Publish to a folder instead of GitHub, for a static host or a test feed. |
| `--no-commit` | Leave package.json and tags alone. |

Agents can run it too, on request, from a checkout of `main`.

## Signing: Tanomu's own certificate, no Apple Developer ID

Releases are signed with a self-signed certificate named **Tanomu**, not an Apple Developer ID. Tanomu isn't tied to a company, and a Developer ID costs 99 USD a year (decided 2026-12-04). What that means:

- **The first open.** macOS can't verify who made a fresh download, so it won't open it straight away. People open System Settings › Privacy & Security once and click **Open Anyway** (on recent macOS, right-click › Open no longer gets past it). The README and the release notes say so.
- **Updates still work.** Squirrel installs an update only if it meets the running app's designated requirement, and that names the certificate (`certificate leaf = H"…"`). Every release signed with the same certificate qualifies, and an update the app downloads itself isn't quarantined, so there's no second Open Anyway. `node scripts/update-e2e.mjs` proves it.
- **Keychain access and permissions stay.** Connector sign-ins (Electron's safeStorage) and the microphone permission belong to that designated requirement, so they carry over to each new version. A build with no signature at all would lose them on every update, and couldn't update itself.
- **No notarization, no hardened runtime.** Both need a Developer ID.

`npm run signing:create` makes the certificate once on the Mac that releases (`scripts/signing-identity.mjs`): a keychain of its own at `~/.tanomu-signing/signing.keychain-db`, a `.p12` backup next to it, both locked with one random password kept in the login keychain as **Tanomu release signing**. electron-builder only signs with certificates macOS trusts, so it signs nothing here; its afterPack hook (`scripts/self-sign.cjs`) signs the app before the dmg and zip are made.

**Back up `~/.tanomu-signing/Tanomu-signing.p12` and its password** (a password manager is a good place). Installed copies only take updates signed with this certificate: without it, everyone has to download Tanomu again. To release from another Mac, copy `~/.tanomu-signing` there and save the password in its login keychain under the same name (Keychain Access › New Password Item: name `Tanomu release signing`, account `signing keychain`).

The certificate was made on 2026-12-04 (SHA-1 `557BFE5754B93ED7F82C0A7F7F84AEEEBFDF4469`). Tanomu 0.1.1 and Scop 0.1.0 were signed with a company Developer ID; both were taken down, and Tanomu 0.1.2 is the first release signed with this certificate.

## How updates reach people

- **Where things live.** Two places, each doing what it's good at:
  - **tanomu.cucos.zip** and **scop.cucos.zip**, the Vercel project `scop-downloads` on Alex's account (`release-host/vercel.json`, no files, only redirects): `/download` (and `/Tanomu.dmg`, `/Scop.dmg`) go to the newest dmg, `/updates/<file>` to the feed, `/` to cucos.zip. New builds have tanomu.cucos.zip baked in; Scop 0.1.0 reads its feed on scop.cucos.zip, so that domain stays on the project for good (`legacyHosts` in `release.config.json`).
  - **GitHub Releases** on `skiezest/tanomu`, the public source repo: the bytes. Each version is a release of its own; one fixed pre-release called `feed` holds `latest-mac.yml` and `beta-mac.yml`. The release's tag is made on the repo's newest snapshot, so publish the source first (`npm run publish:public -- --push`). Until 2026-12-04 releases lived in `skiezest/scop-releases`, now archived.
- **Why not the files on Vercel.** The team is on Hobby: 100 MB per static file (the dmg is about 240 MB) and roughly 100 GB of bandwidth a month, a few hundred downloads. GitHub Releases is free with no bandwidth cap, needs only `gh` (already signed in) and no account for downloading. Because copies only know the host, the files can move later (Vercel Pro, a bucket) by changing a redirect: `release.config.json`, then `npm run release:host -- --deploy`. No new build.
- **Releases never touch Vercel.** `npm run release` uploads to GitHub; the redirects already point at "latest". `npm run release:host -- --deploy` is only for changing the repo, domains or project; it signs in to Vercel in the browser if needed, and adds any domain the project doesn't have yet.
- **The download link** for the website is `https://tanomu.cucos.zip/download`: always the newest normal release. `https://scop.cucos.zip/download` leads to the same file.
- **In the app** (`src/main/shipping/updates.ts`): a check 20 seconds after launch, every 4 hours and on wake; the download runs in the background and is checked against its sha512 and, by Squirrel, against the certificate the running copy was signed with. Then a toast, **Version x is ready**, with **Restart to update** (⌘⇧U), the same in Tanomu › Restart to Update and in Settings › About. Ignored, it installs the next time Scop quits.
- **Never mid-run.** Restart to update with agents working waits until the last one finishes, then restarts (the same rule `scripts/install-tanomu.mjs` follows before swapping the app). Meanwhile the toast and Settings › About say how many are left, with **Restart now** (agents stop cleanly and pick up again afterwards) and **Cancel**.
- **Scop 0.1.0 can't update itself into Tanomu.** Squirrel only installs an update that meets the running app's designated requirement, which names its bundle id (`app.scop.desktop`) and the company certificate it was signed with; Tanomu is `app.tanomu.desktop`, signed with its own. Copies of Scop get Tanomu as a new download (scop.cucos.zip/download serves it), and their data moves on Tanomu's first launch (`src/main/data-move.ts`).
- **Rolling out slowly or pulling a release.** Add `stagingPercentage: 20` to `latest-mac.yml` on the `feed` release to offer a version to a fifth of Macs. To stop a bad version, upload the previous `latest-mac.yml` again, or better, release a fix.

## Test it end to end

```sh
node scripts/update-e2e.mjs
```

Builds "Tanomu Update Test" 0.0.1 and 0.0.2 (signed with the release certificate, like a release) into a feed folder served on localhost and opens 0.0.1. About 20 seconds later the test app finds 0.0.2, downloads it and chooses Restart to update by itself, on the same path as the button (waiting for agents included). It quits, macOS swaps the app and 0.0.2 opens. The script says PASS once 0.0.2 has started from the swapped bundle, or FAIL after five minutes. Add `--manual` to click Restart to update yourself (toast, ⌘⇧U or its app menu). The test app has its own name, bundle id, data folder and update cache, so it never touches Tanomu. `node scripts/update-e2e.mjs --clean` removes its data afterwards.

Last run (2026-12-04, signed with the Tanomu certificate): 0.0.1 found 0.0.2 20 s after launch, downloaded it, restarted, and 0.0.2 was running 17 s later, with no Open Anyway.

## What Alex provides

| What | Status |
|---|---|
| The release signing certificate | Made on this Mac with `npm run signing:create` (2026-12-04), in `~/.tanomu-signing`; its password is in the login keychain as "Tanomu release signing". Keep a backup of the folder and the password. |
| GitHub sign-in with the right to publish releases on `skiezest/tanomu` | `gh` is signed in as `skiezest`. If it ever isn't, the script opens GitHub's sign-in page. |
| The releases repo's name | `skiezest/tanomu` in `release.config.json`. Copies only know the host, so it can change any time (then `npm run release:host -- --deploy`). |
| Vercel | Signed in as `skiezest`, team "Alex's projects" (Hobby); project `scop-downloads`, domains `tanomu.cucos.zip` and `scop.cucos.zip` (cucos.zip's DNS is on Vercel). Feed addresses are baked into every copy: keep both domains. |
| Website download link | `https://tanomu.cucos.zip/download`. |

## Development builds

Nothing changes for development. `npm run dev` and builds installed from source (`node scripts/install-tanomu.mjs`, Settings › About › Install from source) have no feed and never update themselves; they say so in Settings › About. Team builds (`npm run team:mac`) have no feed either.
