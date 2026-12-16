# Cross-platform installer, code signing and Windows Firewall for "Art Of War Online" (Kenshi MP mod)

Research date: 2026-12-10. Scope: packaging KenshiMP client DLLs + KenshiAoW.dll (Ogre plugin via Plugins_x64.cfg) + config files into an existing Kenshi install (Steam AppID 233860, also GOG) on Windows, Linux (Proton/Steam Deck) and macOS (Wine/CrossOver); code signing; firewall; updates.

## Kenshi on Linux and macOS: does an injected Ogre-plugin mod work, and what must the installer do?

### Takeaway
On Linux/Steam Deck, Kenshi runs under Proton, and Ogre-plugin mods such as RE_Kenshi do load through `Plugins_x64.cfg`. On Linux the "installer" is really a file copy into `steamapps/common/Kenshi` plus a config-file edit, and it does not need to run inside the Wine prefix. macOS has no native Kenshi. Players must run the Windows game through CrossOver, a paid product. Whisky, the free option, ended development in April 2025. Nobody has confirmed that KenshiMP or any multiplayer DLL mod works there.

### Cited Findings
- RE_Kenshi is an Ogre-plugin code-injection mod. Its README says to add `Plugin=RE_Kenshi` as the first plugin in `Plugins_x64.cfg`, before `Plugin=RenderSystem_Direct3D11_x64`. To disable it, remove that line. The README says manual install covers Steam and GOG 1.0.65, and 1.0.68 needs the installer's compatibility setup. — [RE_Kenshi README](https://github.com/BFrizzleFoShizzle/RE_Kenshi)
- A Linux/Proton user reported that the `Plugins_x64.cfg` edit was still needed even after running the RE_Kenshi release installer. This means the Windows installer's config step can fail silently under Proton. — [RE_Kenshi issue #4](https://github.com/BFrizzleFoShizzle/RE_Kenshi/issues/4)
- A community Linux guide runs the Windows RE_Kenshi installer .exe as a "non-Steam game" with Proton Experimental forced in Compatibility. The installer then detects the game files. A commenter suggests protontricks instead, running the .exe inside the Kenshi prefix. The guide says desktop and Start-menu shortcuts don't work on Linux. — [Lemmy.world guide](https://lemmy.world/post/47740115)
- ProtonDB lists community Kenshi reports, mostly on Proton 10.0-3 or GE-Proton, and one says "no issues with mods". I could not render the page to get the tier or the Steam Deck status. — [ProtonDB 233860](https://www.protondb.com/app/233860)
- KenshiMP / Kenshi Online on Windows: a hosting provider's player guide says the core DLL goes next to the game exe. An injector then edits the Ogre plugin config and launches Kenshi through Steam, and Ogre loads the DLL automatically. This is not official mod documentation. — [Citadel Servers guide](https://client.citadelservers.com/knowledgebase/1312/Kenshi-Online-Multiplayer-Installation-and-Setup-Guide-for-Players-Joining-a-Server.html)
- Wine/Proton DLL loading caveats: an Arch forum thread about a plugin mod injected through a `dinput8.dll` proxy reports that plugins did not load on older Proton until a DLL override (`WINEDLLOVERRIDES`) was set. The thread does not name the mod. — [Arch Linux forums](https://bbs.archlinux.org/viewtopic.php?id=314716)
- CodeWeavers keeps a Kenshi tips page for CrossOver, for example "Nothing happens after double-clicking kenshi_x64.exe". So Kenshi on Mac is a CrossOver scenario with known issues. The compatibility page returned HTTP 403 to my fetch. — [CodeWeavers Kenshi tip](https://www.codeweavers.com/compatibility/crossover/tips/kenshi/nothing-happens-after-double-clicking-kenshi-x64exe)
- Whisky development ended in April 2025. Its developer pointed users to the paid CrossOver. — [MacRumors](https://www.macrumors.com/2025/04/23/whisky-ends-mac-gaming-tool-crossover/), [9to5Mac](https://9to5mac.com/2025/04/23/running-windows-games-on-mac-just-got-more-expensive/), [TechSpot](https://www.techspot.com/news/107499-whisky-popular-wine-frontend-mac-gamers-no-more.html)
- Steam library discovery is the same on every OS, so a Linux installer can reuse the Windows logic. Read `steamapps/libraryfolders.vdf` (Valve KeyValues, numbered entries with `path` and an `apps` map of appid to size), then the `installdir` in the app manifest. The game lives at `<library>/steamapps/common/<installdir>`. Default Linux Steam roots are `~/.local/share/Steam`, `~/.steam` and `~/.local/.steam`. Listed libraries may be stale, and the default library must be included even if it isn't listed. — [GameFinder wiki: Steam](https://github.com/erri120/GameFinder/wiki/Steam)
- Flatpak Steam has sandbox limits. Users report it fails to recognize libraries on other drives, and SteamTinkerLaunch's Flatpak only works with Flatpak Steam. — [SteamTinkerLaunch wiki: Steam Flatpak](https://www.github.com/sonic2kk/steamtinkerlaunch/wiki/Steam-Flatpak)

### Inferences
- Because Proton runs the stock Windows `kenshi_x64.exe` with Ogre, which reads `Plugins_x64.cfg` from the game folder, a Linux installer should not run the Windows installer under Proton. It should natively:
  1. find the Steam roots, including `~/.var/app/com.valvesoftware.Steam/.local/share/Steam` for Flatpak Steam (inferred from the Flatpak data layout, not sourced);
  2. parse `libraryfolders.vdf` and find the library whose `apps` contains 233860;
  3. copy the DLLs and config into `steamapps/common/Kenshi`;
  4. idempotently insert `Plugin=KenshiAoW` (and the KenshiMP entries) into `Plugins_x64.cfg`, keeping a backup.
- The Proton prefix is at `<library>/steamapps/compatdata/233860/pfx`. Common Steam knowledge, not sourced here. It is only needed if the mod writes to `%APPDATA%`/`Documents` paths or needs registry keys. Kenshi saves live inside the game folder or the user's Documents, which needs checking.
- Steam Deck: game mode is read-only for most purposes. The simplest UX is a desktop-mode script or AppImage that does the copy.
- If KenshiMP needs DLL proxying (for example a `dinput8.dll` or `version.dll` proxy) rather than a pure Ogre plugin, Linux users will need the launch option `WINEDLLOVERRIDES="dinput8=n,b" %command%`. A pure Ogre plugin entry avoids this, which is a strong argument to load everything through `Plugins_x64.cfg`.
- macOS: support should be "best effort / unofficial (CrossOver)". The installer would copy files into the CrossOver bottle's `drive_c/.../Steam/steamapps/common/Kenshi`. The bottle path is under `~/Library/Application Support/CrossOver/Bottles/<bottle>/`; this path is inferred and not verified in a source this session. Building, signing and notarizing a macOS installer is probably not worth the cost for a tiny audience.

### Gaps
- I found no source confirming that KenshiMP or any Kenshi multiplayer mod works under Proton or CrossOver. Networking under Wine (Winsock to the host) generally works, but this needs testing.
- I could not render the ProtonDB tier or Steam Deck Verified status (the page is JavaScript-rendered).
- The CodeWeavers Kenshi compatibility rating is blocked (HTTP 403).
- The Flatpak and Snap Steam paths and the CrossOver bottle paths are not verified from primary sources.

## Installer tooling and trade-offs (Windows, Linux, macOS)

### Takeaway
On Windows, use Inno Setup (or WiX if MSI is required). Both can detect Kenshi, copy files, edit `Plugins_x64.cfg`, and add and remove a firewall rule. On Linux, use a POSIX shell script, an AppImage, or a small static binary, not Flatpak: a sandbox defeats the purpose of writing into the Steam library. A single "one exe for all OSes" is not realistic. Ship one Windows installer plus a Linux script/AppImage, and treat macOS as manual or CrossOver-only.

### Cited Findings
- Inno Setup: `[Run]` entries run commands after install, and `[UninstallRun]` runs commands at uninstall. The `runhidden` flag launches a hidden window and "Never use this flag when executing a program that may prompt for user input". — [Inno Setup help: [Run] & [UninstallRun]](https://jrsoftware.org/ishelp/topic_runsection.htm)
- WiX Firewall extension, `FirewallException` element:
  - `Name` (required) is shown in the firewall control panel.
  - `Program` is a formatted field, so `[#fileId]` can reference an installed file.
  - `Port` and `Protocol`: TCP is assumed if only `Port` is set.
  - `Scope` (any or local subnet), plus `RemoteAddress` children.
  - `Profile` defaults to all.
  - `Outbound="yes"` makes an outbound rule (default no).
  - With `IgnoreFailure="no"` (the default), a failure causes rollback.
  — [FireGiant WiX docs: FirewallException](https://docs.firegiant.com/wix/schema/firewall/firewallexception/)
- MSI tools such as Advanced Installer show the custom-action pattern: run `netsh advfirewall firewall add rule ...` on install and `netsh advfirewall firewall delete rule name=...` on uninstall. — [Advanced Installer: firewall rules via MSI custom actions](https://www.advancedinstaller.com/configure-firewall-rules-msi.html)
- AppImage bundles everything and has no sandbox. Flatpak and Snap are sandboxed containers. — [Linux Format via PressReader](https://www.pressreader.com/australia/linux-format/20180213/282565903591913), [GamingOnLinux](https://www.gamingonlinux.com/2021/07/you-can-now-support-the-flatpak-package-format-on-open-collective/page=1)
- AppImage and Flatpak both have userspace limits that restrict system-level tasks. — [LinuxToys discussion](https://github.com/psygreg/linuxtoys/discussions/263)
- macOS Sequoia (2024) removed the Control-click Gatekeeper override for software that is not correctly signed and notarized. Users must now go to System Settings > Privacy & Security > "Open Anyway" and enter an admin password. Notarized software does not trigger the Gatekeeper block. — [Apple Developer news](https://developer.apple.com/news/?id=saqachfa), [MacRumors](https://www.macrumors.com/2024/08/06/macos-sequoia-gatekeeper-security-change/), [Eclectic Light](https://eclecticlight.co/2024/08/10/gatekeeper-and-notarization-in-sequoia/)

### Inferences
- Windows recommendation: an Inno Setup installer with `PrivilegesRequired=admin`. Admin is required only for the firewall rule and for `C:\Program Files (x86)\Steam`, which is writable by users only in some configurations. The installer should:
  - detect the Kenshi path with Pascal Script, reading the Steam `SteamPath` registry value, then `libraryfolders.vdf`, then the GOG key;
  - show the detected path on a Browse page;
  - back up and patch `Plugins_x64.cfg`;
  - add or remove the firewall rule on a checkbox task;
  - write an uninstaller that restores the cfg.

  Inno makes a single self-contained `setup.exe`, the "one easy exe" the developer wants. NSIS is equivalent but has a more awkward scripting language. WiX/MSI adds enterprise value only and costs more complexity.
- A self-contained custom exe with an embedded payload (Go, Rust or C#) is a valid alternative. It can be cross-compiled into one codebase that builds a Windows exe, a Linux binary and a macOS binary sharing the Steam/VDF detection logic. That is the closest thing to "one installer for all OSes", but you write the UI and uninstall logic yourself.
- macOS options:
  - A `.pkg` lands files at fixed or scripted locations.
  - A `.app` is more flexible.
  - Both need Developer ID signing and notarization to avoid the Sequoia Gatekeeper friction.
  - A plain shell script run from Terminal avoids Gatekeeper prompts on downloaded binaries, though a quarantined `.command` file still prompts. That last point is not verified.

### Gaps
- I did not fetch the NSIS docs or the AppImage docs (appimage.org) directly. Claims about AppImage rest on secondary sources.
- The Apple notarization doc page (developer.apple.com/documentation/security/notarizing-macos-software-before-distribution) is JavaScript-rendered, so I could not quote it. Hardened Runtime, `notarytool` and stapling are well known but unquoted here.

## Code signing: Authenticode cost, SmartScreen reputation, Apple notarization

### Takeaway
Microsoft's August 2026 guidance says EV certificates no longer bypass SmartScreen. Any valid signature (OV, EV or Artifact Signing) still shows "unrecognized app" until reputation builds over "several weeks and hundreds of clean installs". The cheapest route is Azure Artifact Signing (formerly Trusted Signing), which starts at USD 9.99 a month, but eligibility is limited. Unsigned builds must rebuild reputation on every release, and Windows 11 Smart App Control can block unsigned files outright.

### Cited Findings
- SmartScreen checks publisher reputation (the signing certificate) and file-hash reputation. "Even when signed, a newly created binary could still show a SmartScreen warning". — [Microsoft Learn: SmartScreen reputation (updated 2026-08-17)](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
- "EV certificates no longer bypass SmartScreen... Paying a premium for EV solely to avoid SmartScreen warnings is no longer justified." — [Microsoft Learn: SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
- Unsigned files show "Windows protected your PC" and need "Run anyway". Reputation for unsigned files resets with every new version. Self-signed is treated like unsigned. — [Microsoft Learn: SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
- Reputation threshold: "no exact threshold, but it can take several weeks and hundreds of clean installs". There is no manual submission for consumer endpoints. — [Microsoft Learn: SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
- Signing files that show PUA or malicious behavior can give the certificate a negative reputation. — [Microsoft Learn: SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
- Windows 11 Smart App Control may supersede SmartScreen and block unsigned files unless they have positive reputation. This applies to all executables, not only downloads, so it may also cover the DLLs loaded into kenshi_x64.exe. — [Microsoft Learn: SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
- Artifact Signing: Microsoft's recommended non-Store signing service. It starts at USD 9.99 a month, needs no hardware token, works from CI (GitHub Actions), and requires identity validation. — [Microsoft Learn: SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
- Third-party sources list two tiers: Basic at USD 9.99 a month for 5,000 signatures and Premium at USD 99.99 a month for 100,000.
  - Public Trust is open to organizations, and to individuals only in the US and Canada. Free, trial and sponsored Azure subscriptions are excluded.
  - Trusted Signing was renamed Artifact Signing at general availability in January 2026.
  - These are third-party claims; verify them on Azure's pricing page.

  — [dawloom](https://dawloom.com/blog/code-signing-certificate-cost/), [klarseal](https://klarseal.com/compare/azure-artifact-signing-vs-ev-code-signing/), [my-ssl](https://my-ssl.com/learn/azure-trusted-signing-vs-code-signing-certificate)
- Changing certificates resets publisher reputation. — [codenote](https://codenote.net/en/posts/windows-code-signing-ci-cost-per-signing-volume-2026/), consistent with [Microsoft Learn](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) ("Use a consistent signing identity")
- Apple: since Sequoia, non-notarized software cannot be opened with Control-click. Notarization requires Developer ID signing. — [Apple Developer news](https://developer.apple.com/news/?id=saqachfa)

### Inferences
- Sign everything: the installer exe, the uninstaller, KenshiAoW.dll and the KenshiMP DLLs. Use one stable identity. Unsigned injected DLLs are prime antivirus heuristic targets.
- If the developer is an individual outside the US or Canada, Artifact Signing may not be available. They would need an OV certificate from a CA. Since mid-2023, CA/B Forum rules require OV keys on hardware tokens or cloud HSMs; this is from general knowledge and not sourced in this session. Costs are typically about USD 200–400 a year (unverified).
- Even signed, early players will see SmartScreen prompts. Tell them so in the install instructions.

### Gaps
- I did not fetch Apple's own pricing page this session. The USD 99 a year Apple Developer Program fee in the brief is widely known but was not verified here.
- I did not verify current OV certificate prices from CA vendors.

## Finding the Kenshi install automatically (Steam libraryfolders.vdf, GOG registry)

### Takeaway
For Steam, read `HKCU\Software\Valve\Steam\SteamPath` on Windows, then `<Steam>\steamapps\libraryfolders.vdf`, find the library listing app 233860, and use `steamapps\common\Kenshi`. For GOG, read `HKLM\SOFTWARE\GOG.com\Games\1193046833` (the `path` value), using the 32-bit registry view. Always offer a manual Browse and check for `kenshi_x64.exe`.

### Cited Findings
- On Windows, Steam's path is in `HKEY_CURRENT_USER\Software\Valve\Steam`, value `SteamPath`. The default is `C:\Program Files (x86)\Steam`. — [GameFinder wiki: Steam](https://github.com/erri120/GameFinder/wiki/Steam)
- `libraryfolders.vdf` is at `<Steam>\steamapps\`. It is Valve KeyValues with numbered entries, a `path` and an `apps` map. Manifests (`.acf`) give `installdir`, so the game is at `<library>\steamapps\common\<installdir>`. — [GameFinder wiki: Steam](https://github.com/erri120/GameFinder/wiki/Steam)
- GOG Galaxy and offline installers register each game under `HKLM\Software\GOG.com\Games\<productId>`. Use the correct registry view instead of hardcoding `WOW6432Node`. — [GameFinder wiki: GOG Galaxy](https://github.com/erri120/GameFinder/wiki/GOG-Galaxy)
- Kenshi's GOG product ID is 1193046833, with install directory `Kenshi/`. — [GOGDB build listing](https://www.gogdb.org/product/1193046833/build/57427218689099615)

### Inferences
- The full GOG key is `HKLM\SOFTWARE\GOG.com\Games\1193046833`. This is inferred by combining the two sources above and needs verifying on a GOG install. In Inno Setup, read it with `RegQueryStringValue(HKLM32, 'SOFTWARE\GOG.com\Games\1193046833', 'path', ...)`.
- Other fallbacks: the Steam uninstall key `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Steam App 233860` (`InstallLocation`), and the default path. These are not sourced here.
- The installer should validate the game version (1.0.65 vs 1.0.68 matters for RE_Kenshi-style hooking, per the RE_Kenshi README), for example by hashing `kenshi_x64.exe`.

### Gaps
- I did not find a primary source for the exact GOG value names (`path`, `exe`) for Kenshi, or for the Steam per-app uninstall key.

## Windows Firewall: is a rule needed, how to add it properly, and why "forcing" is wrong

### Takeaway
Windows Firewall allows outbound traffic by default and blocks unsolicited inbound traffic, so a pure client that only connects out needs no rule. The "Allow access" prompt appears only when a program makes a listen call. If the KenshiMP client binds or listens on a socket (common with UDP/ENet-style libraries), pre-create a narrow inbound allow rule for `kenshi_x64.exe` from the elevated installer, as an opt-in checkbox. That avoids a prompt a player might dismiss, which would create permanent block rules. You cannot "force" consent, and trying to bypass UAC, the firewall or Defender looks exactly like malware.

### Cited Findings
- Default policy: `DefaultInboundAction` is Block by default and `DefaultOutboundAction` is Allow by default. Changes through `INetFwPolicy2` "take effect immediately". The firewall service must be running to use the interface. — [Microsoft Learn: INetFwPolicy2](https://learn.microsoft.com/en-us/windows/win32/api/netfw/nn-netfw-inetfwpolicy2)
- "When first installed, network applications and services issue a *listen call*... you must create inbound exception rules to allow the traffic. It's common for the app or the app installer itself to add this firewall rule." — [Microsoft Learn: Windows Firewall rules (updated 2026-10-08)](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules)
- What the prompt does:
  - If there is no allow rule, the user is prompted on first launch.
  - An admin who answers No or cancels gets block rules, typically one each for TCP and UDP.
  - A non-admin gets block rules whatever they choose.
  - Those rules "must be deleted to generate the prompt again".
  — [Microsoft Learn: Windows Firewall rules](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules)
- Precedence: an explicit block beats an allow, and more specific rules beat less specific ones. So a user's earlier block rule overrides the installer's allow rule, and the installer may need to detect or remove stale block rules it created itself. — [Microsoft Learn: Windows Firewall rules](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules)
- Application rules need the full program path; wildcards like `C:\*\teams.exe` are not supported. — [Microsoft Learn: Windows Firewall rules](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules)
- Microsoft recommends:
  - staging allow rules before first launch;
  - documenting rules (app, ports, creation date);
  - keeping inbound exceptions specific;
  - "creating exceptions for inbound connections from non-Microsoft software should be determined by trusted app developers, the user, or the admin on behalf of the user".
  — [Microsoft Learn: Windows Firewall rules](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules)
- Managed environments can disable local policy merge, and then rules the installer creates have no effect. — [Microsoft Learn: Windows Firewall rules](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules)
- Allowing outbound by default is the recommended deployment. — [Microsoft Learn: Windows Firewall rules](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules)
- netsh: `netsh advfirewall firewall add rule` creates rules and `delete rule name=...` "Deletes all matching firewall rules". — [Microsoft Learn: netsh advfirewall](https://learn.microsoft.com/en-ie/windows-server/administration/windows-commands/netsh-advfirewall), [TechNet: Netsh AdvFirewall Firewall commands](https://technet.microsoft.com/en-us/library/dd734783)
- WiX `FirewallException` supports `Program`, `Port`, `Protocol`, `Scope`, `Profile`, `Outbound` and `IgnoreFailure`. — [FireGiant WiX docs](https://docs.firegiant.com/wix/schema/firewall/firewallexception/)
- PowerShell `New-NetFirewallRule` is the modern cmdlet equivalent. — [Microsoft Learn: Windows Firewall rules](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules)

### Inferences
- Confirmation for a pure client: outbound is allowed by default. Replies to connections the client started (TCP, and UDP replies to the same remote endpoint) are allowed by the stateful filter, so no rule is needed. Stateful UDP reply handling is standard WFP behavior, but the pages fetched here do not state it explicitly. Because the process is `kenshi_x64.exe`, any prompt would name Kenshi, not the mod. That confuses players, which is another reason to pre-stage the rule.
- Inno Setup sketch, under `[Tasks]` with a "firewall" checkbox (unverified syntax; test it):
  - In `[Run]`: `Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""Art Of War Online (Kenshi)"" dir=in action=allow program=""{app}\kenshi_x64.exe"" protocol=UDP enable=yes profile=private,public"; Flags: runhidden; Tasks: firewall`
  - In `[UninstallRun]`: `netsh advfirewall firewall delete rule name="Art Of War Online (Kenshi)"`
  - Before adding, delete any existing rule with the same name so reinstalls stay idempotent.
  - Restrict the rule with `localport=` if the client binds a fixed port.
- An outbound rule is only meaningful if the user changed the default outbound action to Block. Offer one only as an option.
- Why "forcing" is impossible and inappropriate:
  - Rule changes need admin rights, so UAC consent is mandatory.
  - Domain, MDM or third-party firewalls can override or ignore local rules.
  - Silently disabling the firewall or prompts, or injecting DLLs from an unsigned installer, matches PUA/malware heuristics. That gets flagged by Defender, can poison the signing certificate's reputation (per Microsoft's SmartScreen guidance on PUA), and erodes player trust.

  The honest UX: an explained, pre-checked checkbox, and a "Repair firewall rule" button in the launcher that re-runs the elevated step and removes stale block rules for kenshi_x64.exe.

### Gaps
- I did not fetch Defender or antivirus documentation on DLL-injection heuristics. The antivirus claim rests on Microsoft's PUA note plus inference.
- I don't know whether KenshiMP's client actually binds a listening socket. Check its networking library: ENet/RakNet clients bind an ephemeral UDP port but normally do not trigger the inbound prompt unless they bind with listen semantics on TCP. This needs testing on a clean Windows 11 VM.

## Updates: self-updater and download verification

### Takeaway
Use a small signed launcher/updater, separate from the game DLLs. It fetches a signed manifest (version, file list, SHA-256), downloads only over HTTPS, checks each hash, swaps files atomically while Kenshi is closed, and keeps a rollback copy. Sign the manifest with a separate key (minisign/Ed25519) and Authenticode-sign the binaries, so a compromised download host cannot push malicious DLLs into players' game processes.

### Cited Findings
- Microsoft: "Sign every release". Avoid modifying files after signing, which breaks the signature. Unsigned files must build reputation anew with every update. — [Microsoft Learn: SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
- Smart App Control checks the signatures of all executable files, so updated DLLs that are unsigned may be blocked on SAC-enabled Windows 11. — [Microsoft Learn: SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)

### Inferences
- Put the DLLs in a location that does not need admin rights to update when possible. Steam libraries outside `Program Files` are user-writable. Otherwise the updater needs elevation on every update, which is bad UX and triggers UAC.
- Version-gate on the game build: Kenshi updates can break hooks (the RE_Kenshi README distinguishes 1.0.65 and 1.0.68). The updater should refuse to activate the mod on an unknown `kenshi_x64.exe` hash.
- On Linux the same updater logic can be a script or a native binary, since files live in the Steam library and need no elevation.
- Existing frameworks such as Velopack and Squirrel install and update apps in `%LocalAppData%`, not into a third-party game folder. A custom small updater or an Inno re-run (download the new `setup.exe` and run it silently with `/SILENT`) is simpler for a mod.

### Gaps
- I did not research Velopack, WinSparkle or minisign documentation in this session. The update-framework recommendations are inference, not sourced comparisons.
