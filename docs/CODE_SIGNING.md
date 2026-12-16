# Windows code signing (SignPath)

> [!IMPORTANT]
> **Status: not active yet (2026-12-16).** The project has not been accepted by SignPath Foundation, so the workflow
> below is prepared but switched off, and every release is published **unsigned**. The other options looked at, and
> why they were set aside for now: OSSign (free, but applications are suspended and it requires 6 months of project
> activity), the Microsoft Store (free, signs Store packages only), paid certificates (Certum, Azure Artifact Signing)
> and a self-made certificate (rejected: Windows doesn't trust it, and asking users to install it would put them at
> risk). Releases carry GitHub artifact attestations in the meantime, which prove where a file was built but don't
> remove the Windows warnings.

Unsigned Windows installers make the browser say "not commonly downloaded" and Windows show "Windows protected your
PC" / "Unknown publisher". The file format does not matter (an unsigned `.msi` gets the same warnings), and MSI is not
supported by the auto-updater, so the app keeps the NSIS `.exe` installer and signs it.

Signing is free for open-source projects through the [SignPath Foundation](https://signpath.org). Their certificate is
issued to "SignPath Foundation", and the project's code signing policy is in the [README](../README.md#code-signing-policy).

Even signed, SmartScreen may still warn for the first releases until the certificate has built up download reputation.

## How the release workflow signs

SignPath cannot sign files inside a finished NSIS installer, so the `windows` job in
[release.yml](../.github/workflows/release.yml) signs in two rounds:

1. Build the unpacked app (`--dir`), upload both `Music Library.exe` files (x64, arm64) as a GitHub artifact, and send
   them to SignPath (artifact configuration `app`).
2. Build the installer again. The hook [scripts/windows-presigned.cjs](../scripts/windows-presigned.cjs) swaps the signed
   executables into the app folders before they are packed. Then the installer is sent to SignPath (artifact
   configuration `installer`).
3. [scripts/update-windows-metadata.mjs](../scripts/update-windows-metadata.mjs) recomputes the hash and size in
   `latest.yml` and the `.blockmap`, because signing changed the installer. Without this the auto-updater would reject
   the download.
4. A check fails the job if any of the three files is not validly signed, then the files are uploaded to the draft
   release.
5. Last, the installer, its `.blockmap` and `latest.yml` get a GitHub artifact attestation (see
   [Verifying a download](../README.md#verifying-a-download)). It comes after signing because signing changes the
   installer's bytes, and an attestation is tied to them; the unsigned path attests its files the same way.

Each round waits for a SignPath approver to approve the request (up to one hour each). The uninstaller and
electron-builder's `elevate.exe` helper stay unsigned. They are inside the signed installer, so SmartScreen does not
check them.

Until the repository variable `SIGNPATH_ORGANIZATION_ID` is set, the job builds and publishes unsigned installers as
before.

## Setup

1. **Apply** at <https://signpath.org/apply>. Requirements include an OSI license (MIT), released software, the code
   signing policy on the project page, MFA on GitHub and SignPath for every team member, and manual approval of every
   signing request. A first unsigned release must already exist.
2. **In SignPath**, once approved:
   - Install the SignPath GitHub App on the repository if asked (it is how SignPath checks that artifacts come from this
     repository's workflow on GitHub-hosted runners).
   - Project slug `music-library-app` (or set the variable `SIGNPATH_PROJECT_SLUG`).
   - Signing policy slug `release-signing` (or set `SIGNPATH_SIGNING_POLICY_SLUG`), with manual approval.
   - Two artifact configurations with these slugs, contents copied from:
     - `app` ← [build/signpath/app.xml](../build/signpath/app.xml)
     - `installer` ← [build/signpath/installer.xml](../build/signpath/installer.xml)
   - An API token for a user with the Submitter role on the project.
3. **In GitHub** (Settings → Secrets and variables → Actions):
   - Secret `SIGNPATH_API_TOKEN`: the API token.
   - Variable `SIGNPATH_ORGANIZATION_ID`: the organization ID. Setting it switches signing on.
   - Optional variable `WIN_PUBLISHER_NAME`: the certificate's subject name, exactly as Windows shows it in the file's
     Digital Signatures tab (for SignPath Foundation, `SignPath Foundation`). Installed apps then accept only updates
     signed by that publisher. Set it only after one signed release worked, and never publish unsigned Windows releases
     afterwards: apps with the check would refuse them.
4. **Release** as usual (`npm version patch && git push --follow-tags`) and approve the two signing requests in SignPath.

## Checking a signed file

On Windows: right-click the installer → Properties → Digital Signatures, or in PowerShell:

```powershell
Get-AuthenticodeSignature .\Music-Library-Setup-0.2.0.exe | Format-List
```
