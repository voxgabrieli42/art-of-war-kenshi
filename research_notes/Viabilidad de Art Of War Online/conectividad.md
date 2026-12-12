# Connectivity for the Art Of War Online launcher: Mongoose and reaching gabriel-vm (Tailscale)

Scope: a standalone Windows launcher for the Kenshi multiplayer mod. It must reach:
- KenshiMP: ENet over UDP on port 27800.
- The strategic Node HTTP/WebSocket server on ports 4043-4044.

Both run on gabriel-vm, which today is reachable only over Tailscale. Research date: 2026-12-10.

## 1. Mongoose (Cesanta): licensing and what it gives a desktop client

### Takeaway
Mongoose is a two-file C library (mongoose.c/.h) that runs on Windows. It provides an HTTP client, a WebSocket client, an HTTP/WS server (usable as a local UI server), raw TCP/UDP and TLS 1.3 (built in, or mbedTLS/OpenSSL/wolfSSL). It is dual-licensed: GPLv2, or a commercial licence with an unpublished, quote-only price. A closed-source launcher would need the commercial licence. An open-source (GPLv2) launcher can use it for free, but then the whole launcher's source must be released under GPLv2.

### Cited Findings
- Mongoose is "an embedded networking library for C and C++" with a TCP/IP stack, an HTTP/WebSocket server, MQTT and TLS. It ships as "just two files", mongoose.c and mongoose.h, and is compiled straight into the program (e.g. `cc main.c mongoose.c`) — [cesanta/mongoose GitHub](https://github.com/cesanta/mongoose)
- Built-in protocols are plain TCP/UDP, SNTP, HTTP, MQTT, WebSocket and Modbus-TCP. It also has an async DNS resolver and OTA updates. Supported platforms include Windows, Linux/UNIX, macOS, Android and many MCUs — [cesanta/mongoose GitHub](https://github.com/cesanta/mongoose)
- Client-side APIs exist:
  - HTTP client: `mg_http_connect()`, plus an HTTP proxy client tutorial.
  - WebSocket client: `mg_ws_connect()`.
  - TCP/UDP: `mg_connect()` (TCP/UDP) and `mg_listen()` (can open a UDP listener).

  — [Mongoose documentation](https://mongoose.ws/documentation/)
- TLS options: a built-in TLS 1.3 stack (`MG_TLS=MG_TLS_BUILTIN`), or `MG_TLS_MBED`, `MG_TLS_OPENSSL` or `MG_TLS_WOLFSSL`. A "TLS Helper" exists for fetching CA certificates. On Windows Mongoose runs over the OS BSD-socket API; its own TCP/IP stack targets embedded systems — [Mongoose documentation](https://mongoose.ws/documentation/)
- Licensing:
  - GPLv2 suits "non-commercial, open source, private use, and evaluation". Commercial projects may use GPLv2 only by releasing the entire end product's source under GPLv2.
  - The commercial licence removes the GPLv2 restrictions and allows closed-source redistribution. It is perpetual and royalty-free, with a one-time fee tied to a library version and to one product, a product family or company-wide (company-wide requires maintenance).
  - No prices are published: quote only.
  - Cesanta advises buying about 6 months before launch, because legal review can take months.

  — [Mongoose licensing page](https://mongoose.ws/licensing/)
- The GitHub README also describes GPLv2 as "free for open source projects" and says the commercial licence covers closed-source products with vendor support and early security fixes — [cesanta/mongoose GitHub](https://github.com/cesanta/mongoose)
- An optional yearly maintenance subscription gives security alerts about one month before public advisories — [Mongoose licensing page](https://mongoose.ws/licensing/)

### Inferences
- **Fit for the launcher.** Mongoose covers the launcher's needs for the strategic server: `mg_http_connect` for REST, `mg_ws_connect` with TLS for wss, and optionally `mg_http_listen` on 127.0.0.1 for a local web UI. It does **not** replace ENet. KenshiMP's UDP game traffic stays in the existing ENet code inside the Kenshi DLL. Mongoose's raw UDP could serve at most as a local UDP forwarder (see section 2).
- **Closed mod.** A free, closed-source launcher that statically links Mongoose is still distributing a GPLv2 work. Cesanta's "commercial" framing is aimed at products sold, but GPLv2's obligations apply to any distribution of a binary, paid or free. The safe reading: either release the launcher's full source under GPLv2 (or a compatible licence) or buy a commercial licence.
- **Open mod.** If the launcher is open source under GPLv2 (or GPL-compatible terms), Mongoose is free to use. Mixing in Apache-2.0-only code with GPLv2-only code is a known incompatibility to watch (general GPL knowledge; not verified in this session).
- **Scope of the GPL.** The launcher is a separate executable from Kenshi.exe and the plugin DLL. GPL obligations would attach to the launcher binary, not to Kenshi. If Mongoose were linked into the in-game DLL instead, the GPL-plugin-in-proprietary-host question becomes murkier, which is another reason to keep it in the launcher.
- **Permissive alternatives** to avoid GPL entirely: libcurl (HTTP client), IXWebSocket (WebSocket client), cpp-httplib, Boost.Beast. Their licences are from background knowledge and were not verified in this session.

### Gaps
- The current Mongoose version number was not stated on the fetched pages (the GitHub Releases section was empty; the repo has about 7,300 commits).
- The default behaviour of TLS certificate and hostname verification in the Mongoose client (e.g. whether `mg_tls_opts.name` and the CA must be set explicitly) was not confirmed. Check the TLS tutorial before relying on the built-in TLS for wss.
- Commercial licence prices are not published (quote only).
- Whether the GPL text is "GPLv2 only" or "GPLv2 or later" was not checked in the LICENSE file.

## 2. Can players reach gabriel-vm on the tailnet without each installing Tailscale and joining the tailnet?

### Takeaway
Not in a clean way.
- **Node sharing** still requires every player to run the Tailscale client with their own account, and tagged nodes cannot be shared.
- **Funnel** exposes only TLS/TCP on ports 443, 8443 and 10000 to the public. It is fine for the HTTP/WS strategic server but carries no UDP, so ENet cannot use it.
- **Embedding Tailscale** in the launcher means distributing an auth key in a public binary. The free plan's 1,000 ephemeral minutes per month and 50 tagged resources make it unsuitable at player scale.
- **libtailscale** (C bindings) reportedly does not compile on Windows. tsnet is Go-only.

### Cited Findings

**Funnel**
- Funnel routes internet traffic to a tailnet service so that people *without* Tailscale can reach it.
  - It uses a TCP proxy through Funnel relay servers and "only works over TLS-encrypted connections".
  - Allowed ports are **443, 8443 and 10000 only**. Bandwidth limits apply and cannot be configured.
  - Availability: all plans. Requirements: v1.38.3+, MagicDNS, HTTPS certificates and a `funnel` node attribute in the policy file.
  - Funnel URLs must sit under `<tailnet>.ts.net`. The docs page states "Tailscale Funnel is currently in beta".

  — [Tailscale Funnel docs](https://tailscale.com/kb/1223/funnel)
- The `tailscale funnel` CLI supports `--tcp=<port>` (raw TCP forwarder) and `--tls-terminated-tcp=<port>`. For Funnel, one of the allowed ports (443/8443/10000) must be used. The docs describe only TCP and HTTP(S) forwarding; UDP is not mentioned — [tailscale funnel CLI docs](https://tailscale.com/kb/1311/tailscale-funnel)

**Node sharing**
- The recipient can accept the share from any Tailscale account, but must be an Owner, Admin or IT admin of their own tailnet. They reach the machine through a Tailscale client.
- Recipients see only the shared machine. Shared machines are quarantined (they cannot start connections to the recipient). Ports can be restricted with ACLs via `autogroup:shared`.
- **Tagged machines cannot be shared.**
- Invite links: single-use, or reusable up to 1,000 uses. They expire after 30 days unused. Link sharing is in beta.
- Accepting a share exposes the recipient's email and avatar.

  — [Tailscale sharing docs](https://tailscale.com/kb/1084/sharing)

**tsnet**
- tsnet is a Go library (`tailscale.com/tsnet`, `tsnet.Server`) that embeds Tailscale with a userspace TCP/IP stack. Each server is created with a hostname for "the device that will be created", so each instance is its own tailnet device.
- Without an auth key it prints a login URL. An auth key pre-approves the device — [Tailscale tsnet docs](https://tailscale.com/kb/1244/tsnet)

**libtailscale**
- libtailscale is a C library that embeds Tailscale in a process from userspace. It is built from Go with `go build -buildmode=c-archive` (producing libtailscale.a) or `-buildmode=c-shared`.
- It is BSD-3-Clause licensed, has no published releases, and has bindings for Python, Ruby and Swift in the repo — [libtailscale GitHub](https://github.com/tailscale/libtailscale)
- The libtailscale C API (tailscale.h) includes:
  - Lifecycle and configuration: `tailscale_new`, `tailscale_start`, `tailscale_up`, `tailscale_close`, `tailscale_set_dir`, `tailscale_set_hostname`, `tailscale_set_authkey`, `tailscale_set_control_url`, `tailscale_set_ephemeral`.
  - Connections: `tailscale_dial(sd, network, addr, &conn)`, where `network` is e.g. "tcp" or "udp", and `tailscale_listen` / `tailscale_accept`.
  - `tailscale_loopback`, which starts a local SOCKS5 proxy plus LocalAPI.
  - `tailscale_enable_funnel_to_localhost_plaintext_http1`.
  - Connection handles are `int`s, one half of a socketpair.

  — [libtailscale tailscale.h](https://raw.githubusercontent.com/tailscale/libtailscale/main/tailscale.h)
- A third-party project (TailBox) states that the "official `libtailscale` C API currently uses POSIX file descriptors and does not compile on Windows". It also says `tailscale-rs` "describes itself as unaudited and insecure and does not currently support Windows". This is not an official Tailscale statement, and no fix was found — [TailBox README](https://github.com/franklinbaldo/tailbox)

**Auth keys**
- Key types: one-off keys are revoked automatically after use. Reusable keys "are risky if stolen". Ephemeral keys remove the device once it goes offline. Pre-approved keys skip device approval.
- Expiry is 1–90 days (default 90). Devices already joined stay until their node key expires (default 180 days; tagged devices have expiry disabled by default).
- Tags on a key apply automatically, and the device takes the tag's identity for ACLs.
- **Revoking a key does not deauthorize devices already using it.** They must be deleted from the Machines page.

  — [Tailscale auth keys docs](https://tailscale.com/kb/1085/auth-keys)

**Pricing**
- Personal (free) is "free forever for non-commercial use". It allows up to 6 users with unlimited user devices and 3 ACL groups.
  - 50 tagged resources are included; each extra is $1/month.
  - 1,000 ephemeral minutes per month.
- Standard is $8 per user per month (1,000 ephemeral minutes). Premium is $18 per user per month (10,000 ephemeral minutes).
- An ephemeral device that stays longer than 4 hours stops counting against the minute pool and counts as a standard tagged resource instead. Personal Plus is a legacy plan.

  — [Tailscale pricing](https://tailscale.com/pricing)

### Inferences
- **UDP over Funnel: confirmed not possible in practice.** Funnel is a TLS-only TCP proxy on 443/8443/10000, and its docs describe only TCP and HTTP forwarders. ENet (UDP/27800) cannot go through it, though the docs do not state the word "UDP".
- **Funnel for the strategic server: possible.** `tailscale funnel` on gabriel-vm can map `https://gabriel-vm.<tailnet>.ts.net:443` to Node on 4043, and 8443 to 4044 (wss works since it is HTTP/1.1 upgrade over TLS). Caveats: beta status, bandwidth limits that cannot be configured, and the `ts.net` hostname.
- **Node sharing does not scale to public players.**
  - Every player must install Tailscale, create an account and accept an invite.
  - The invite exposes their email.
  - If gabriel-vm is a tagged node, it cannot be shared at all.
  - Fine for a handful of testers only.
- **Embedding an auth key in a public launcher (tsnet or libtailscale) is high risk.**
  - Anyone can pull the key out of the binary and join the tailnet as that tag, from any tool, indefinitely, until the key is revoked or expires. Even after revocation, devices already joined stay until deleted.
  - Keys last at most 90 days, so every release would need a new key, or a backend that mints keys on demand (an OAuth client calling the Tailscale API), which in turn needs its own abuse protection.
  - If attempted, the minimum safeguards are:
    - an ephemeral, pre-approved key tagged e.g. `tag:player`;
    - a default-deny ACL that only allows `tag:player -> gabriel-vm:27800/udp, 4043-4044/tcp` and blocks player-to-player traffic;
    - no subnet routes or exit nodes reachable;
    - possibly a dedicated tailnet just for the game, so a leaked key exposes nothing else.
- **Free-plan limits make embedding impractical.** 1,000 ephemeral minutes per month is about 16.7 player-hours per month across all players. Sessions over 4 hours turn into tagged resources: 50 included, then $1/month each. The Personal plan is non-commercial only. Paid tiers price per *user*, and how tagged player devices would be billed at scale is unclear.
- **Windows build problem.** If libtailscale truly does not build on Windows, a C++ launcher would need one of these, each a Go toolchain build that adds about 10+ MB and maintenance:
  - (a) its own small Go wrapper around tsnet, built with `-buildmode=c-shared` into a DLL;
  - (b) a Go tsnet sidecar .exe that the launcher starts, exposing local ports.
- **Local forwarding would be required.** The Kenshi DLL's ENet binds a normal OS UDP socket and cannot use a userspace tsnet connection directly. The sidecar would have to listen on 127.0.0.1:27800/udp and forward datagrams over tsnet/libtailscale `dial("udp", ...)` to gabriel-vm, and do the same for TCP 4043-4044.
- **Overall:** a Tailscale-native path for public players is technically feasible but carries:
  - key-leak risk;
  - free-plan quota limits;
  - non-commercial terms;
  - a beta Windows build story.

  It is better kept for the developer's own access and admin traffic.

### Gaps
- Whether gabriel-vm is currently a tagged node (which decides whether node sharing is even possible) is unknown.
- No official Tailscale statement on libtailscale Windows support was found. The "does not compile on Windows" claim comes from a third-party README.
- UDP support in tsnet (`ListenPacket`/`Dial("udp")`) was not confirmed in the tsnet docs page fetched. Only the libtailscale header lists "udp" as an example network value.
- Whether users who *receive* a node share count against the sharer's 6-user Personal limit was not found.
- Funnel bandwidth limits are not published.

## 3. Alternatives: public IP/VPS, Cloudflare Tunnel/Spectrum, VPS UDP relay, Steam Datagram Relay

### Takeaway
The most practical setup is a cheap VPS with a public IP that joins the tailnet as a relay. Clients connect to it with no extra software:
- it forwards UDP 27800 (ENet) to gabriel-vm over Tailscale;
- it reverse-proxies HTTPS/WSS (with TLS) to Node on 4043-4044.

Cloudflare Tunnel handles HTTP/WS only for public clients. UDP needs either the Cloudflare One/WARP client on every player machine or Spectrum UDP (an Enterprise-only paid add-on). Steam Datagram Relay requires the game to ship on Steam, so a Kenshi mod launcher does not qualify.

### Cited Findings
- **Cloudflare Tunnel** is an outbound-only connection from a connector (cloudflared) to Cloudflare. For exposing "a private origin to public TCP or UDP traffic", the docs point to Spectrum — [Cloudflare Tunnel use cases](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/use-cases/)
- **Cloudflare private networks.** Users reach private networks behind cloudflared through the Cloudflare One client: "end users connect to Cloudflare's global network using the Cloudflare One Client" — [Cloudflare Tunnel private networks](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/private-net/cloudflared/)
  - UDP to private networks was added for Zero Trust (WARP) clients — [Cloudflare blog: UDP and internal DNS](https://blog.cloudflare.com/extending-cloudflares-zero-trust-platform-to-support-udp-and-internal-dns/)
  - Cloudflare recommends an MTU of 1,280 for reliable UDP through WARP Connector (from search summary) — [Cloudflare WARP Connector tips](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/private-net/warp-connector/tips/)
- **Spectrum protocols per plan:**
  - Spectrum itself: No on Free, paid add-on on Pro/Business, Yes on Enterprise.
  - **UDP: No on Free/Pro/Business; paid add-on on Enterprise only.**
  - TCP with an IP/DNS origin: Enterprise paid add-on only.
  - Minecraft and SSH: one app each on Pro/Business.

  — [Cloudflare Spectrum protocols per plan](https://developers.cloudflare.com/spectrum/protocols-per-plan/)
- **Spectrum pricing.** No list price was found for Spectrum UDP. A 2018 article said pricing would be based on traffic and was not published — [TechCrunch 2018](https://techcrunch.com/2018/04/12/cloudflare-launches-spectrum-to-protect-the-internet-beyond-the-web)
- **Steam Datagram Relay (SDR):**
  - It is "only available for games distributed on Steam". Cross-platform use requires a Valve-issued keypair and certificates tied to the AppID.
  - Relaying hides IP addresses ("IP addresses are never revealed"), which protects against DoS. Traffic is authenticated, encrypted and rate-limited.
  - Dedicated servers are supported. The simple flow verifies that the player is signed in and "owns the game".
  - The open-source GameNetworkingSockets library is the alternative for games that do not qualify, but it **does not** give access to the relay network.

  — [Steamworks: Steam Datagram Relay](https://partner.steamgames.com/doc/features/multiplayer/steamdatagramrelay)

### Inferences
- **Cloudflare Tunnel.** It can expose the Node HTTP/WS server (4043-4044) publicly with TLS and Cloudflare's HTTP DDoS protection for free. It cannot carry ENet UDP for ordinary players unless:
  - each player installs Cloudflare One/WARP and enrols in the developer's Zero Trust org (as heavy as asking them to install Tailscale); or
  - the developer buys Enterprise plus the Spectrum UDP add-on (unrealistic for a mod).
- **Steam Datagram Relay is out.** Art Of War Online is a mod of Kenshi (owned by Lo-Fi Games), not its own Steam app with an AppID, so SDR does not apply. Even if the mod used GameNetworkingSockets, it would get no relay network.
- **Public IP on gabriel-vm.** Open UDP 27800 and TCP 443 (TLS reverse proxy to 4043-4044). This is the simplest option if the VM's host allows inbound ports, but it exposes the VM's real IP to DDoS and scanning.
- **VPS relay (recommended).** Rent a small VPS with a public IPv4 and install Tailscale on it as a tagged node. Then:
  - forward UDP 27800 to gabriel-vm's tailnet IP (e.g. nftables DNAT/masquerade, socat, or a small UDP proxy);
  - run a TLS reverse proxy (e.g. Caddy with Let's Encrypt) for `wss://` and `https://` that proxies to gabriel-vm:4043-4044 over Tailscale.

  Benefits:
  - gabriel-vm keeps no public ports and its location stays hidden;
  - the launcher just uses a DNS name;
  - the relay can be replaced or scaled;
  - Tailscale stays an internal backbone, where the free plan fits: a few tagged servers, no ephemeral player devices.

  Cost: one extra network hop of latency (pick a VPS region close to gabriel-vm and the players).
- **Hybrid.** Use Tailscale Funnel (or Cloudflare Tunnel) for the HTTP/WS server, and a VPS relay or open port only for UDP 27800.
- **Recommended architecture.**
  - The launcher uses Mongoose (if licensing is accepted) as an HTTPS/WSS client to `api.<domain>` (VPS reverse proxy, or Funnel/Cloudflare) for login, server list, mod/version check and strategic-layer sync.
  - It then starts Kenshi with the plugin configured to connect ENet to `game.<domain>:27800` (VPS UDP relay).
  - No Tailscale on player machines; no secrets in the binary.

### Gaps
- No verified source in this session for the Cloudflare Zero Trust free seat limit (commonly cited as 50 users).
- Cloudflare's current documentation of UDP over WARP-to-Tunnel was seen only via search summaries and a 2021 blog post, not a fetched current docs page.
- Specific VPS prices and providers with game-oriented UDP DDoS filtering were not researched.
- Latency cost of the extra relay hop was not measured.

## 4. Security considerations of exposing the services publicly (rate limits, TLS, DDoS)

### Takeaway
A public exposure should:
- terminate TLS for HTTP/WS at a reverse proxy;
- authenticate every WS and game session with server-issued tokens;
- rate-limit per IP at both the proxy and the firewall (UDP included);
- keep the origin VM's IP hidden behind a relay or provider network that absorbs volumetric attacks.

UDP game traffic is the hardest to protect cheaply. Only SDR or Spectrum-class products offer managed UDP DDoS protection, and neither is realistically available here.

### Cited Findings
- **Funnel** traffic must be TLS-encrypted, and Funnel is subject to bandwidth limits that cannot be configured — [Tailscale Funnel docs](https://tailscale.com/kb/1223/funnel)
- **libtailscale's Funnel helper** warns that exposed endpoints should expect junk traffic from bots — [libtailscale tailscale.h](https://raw.githubusercontent.com/tailscale/libtailscale/main/tailscale.h)
- **Reusable auth keys** are risky if stolen and should live in a key vault. Revoking a key does not remove devices already joined with it — [Tailscale auth keys docs](https://tailscale.com/kb/1085/auth-keys)
- **Node sharing.** Shared nodes are quarantined by default. Access can be limited to specific ports via ACLs (`autogroup:shared`). Invite links should be treated like passwords — [Tailscale sharing docs](https://tailscale.com/kb/1084/sharing)
- **SDR** gives IP hiding plus authenticated, encrypted and rate-limited relayed traffic as DoS protection, but only for Steam-distributed games — [Steamworks: SDR](https://partner.steamgames.com/doc/features/multiplayer/steamdatagramrelay)
- **Spectrum** provides DDoS protection for TCP/UDP, but arbitrary UDP is an Enterprise paid add-on — [Cloudflare Spectrum protocols per plan](https://developers.cloudflare.com/spectrum/protocols-per-plan/)
- **Mongoose security alerts.** The commercial maintenance subscription gives about one month of advance notice of security advisories. GPLv2 users get fixes only when they become public — [Mongoose licensing page](https://mongoose.ws/licensing/)

### Inferences
- **HTTP/WS (4043-4044):**
  - Never expose Node directly. Put Caddy or nginx (on the VPS), Cloudflare Tunnel or Funnel in front for TLS.
  - Enforce `wss://` and set request-size and connection limits.
  - Apply per-IP rate limiting at the proxy, plus auth tokens (e.g. short-lived JWTs) checked on WS upgrade.
  - Validate the Origin header, and cap messages per second per socket inside Node.
  - Cloudflare's free HTTP proxying adds L7 DDoS absorption that a bare VPS lacks.
- **ENet UDP (27800).** ENet has no built-in encryption or authentication (background knowledge about ENet; not verified in this session), so:
  - the server should require a session token, issued by the strategic server over TLS, in the first connect packet or the ENet connect data, and drop unauthenticated peers quickly;
  - cap peers and the bandwidth per peer;
  - at the relay firewall, apply per-source-IP packet-rate limits (e.g. nftables `limit`/`meter` rules) and drop non-ENet ports.
- **DDoS.**
  - A cheap VPS relay hides gabriel-vm, but a volumetric UDP flood can still knock the relay offline. Mitigations are a provider with included network DDoS filtering, or the ability to rotate the relay IP and DNS.
  - At mod scale this is usually acceptable. Managed UDP protection (SDR, Spectrum Enterprise) is not reachable for this project.
- **Launcher binary:**
  - No secrets in the binary: no Tailscale auth keys, no API keys.
  - Pin or verify TLS certificates in the Mongoose client: set the CA and the expected hostname.
  - Sign the launcher, and verify the integrity of any mod/DLL updates it downloads (signature check), since an auto-updating launcher is a malware-distribution target.
- **Tailnet hygiene (if Tailscale stays as the backbone):**
  - Tag gabriel-vm and the relay (e.g. `tag:gameserver`, `tag:relay`).
  - Use an ACL that only allows `tag:relay -> tag:gameserver:27800,4043,4044`.
  - Keep the developer's personal devices separate.
  - Never hand player-facing keys into the same tailnet.

### Gaps
- ENet's lack of built-in encryption and authentication was not verified against ENet's docs in this session.
- No sources were gathered on specific UDP flood mitigation settings or on VPS providers' DDoS offerings.
- No data on expected player counts or bandwidth, which would size the relay and determine whether Funnel's unpublished bandwidth limits matter.
