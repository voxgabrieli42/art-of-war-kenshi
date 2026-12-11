# Broadcasting a live "battle camera" and a live web battle map for Art of War (Kenshi), as of Dec 2026

Research date: 2026-12-11. Budget-limited pass (about 18 tool calls). Where a statement comes from prior knowledge rather than a page fetched in this session, it is put under Inferences or Gaps and labelled as such. Some primary pages could not be read (the Twitch help center returned a CSS error page, and the Discord changelog was truncated after 100k characters).

## 1. Capturing frames from the game client (DLL Present hook vs OBS, Windows and Proton/Linux) and encoding cheaply

### Takeaway
On Windows, the lowest-effort and lowest-risk path is to let OBS Studio do the capture (its Game Capture already hooks the D3D11 swap chain) and drive it from the mod or a helper via obs-websocket, rather than writing our own Present hook plus encoder. On Linux/Proton, Kenshi's D3D11 is translated to Vulkan by DXVK, so the obs-vkcapture Vulkan layer is the matching capture method. A custom in-DLL Present hook plus NVENC is possible but is weeks of work and duplicates OBS.

### Cited Findings
- obs-vkcapture "adds the capability to capture Vulkan or OpenGL programs by hooking into those APIs directly", instead of using generic Xorg/Wayland window capture. It is a Vulkan layer plus an OBS plugin, licensed GPLv3. — [OBS forum resource: Linux Vulkan/OpenGL game capture](https://obsproject.com/forum/resources/linux-vulkan-game-capture.1236); [SourceForge mirror](https://sourceforge.net/projects/obs-linux-vulkan-opengl.mirror/)
- For Proton games, the usual setup is the Steam launch option `OBS_VKCAPTURE=1 %command%` plus a "Game Capture" source in OBS. One user on Linux Mint ran Flatpak OBS with `OBS_USE_EGL=1`. — [steamtinkerlaunch wiki: obs-vkcapture](https://www.github.com/sonic2kk/steamtinkerlaunch/wiki/obs-vkcapture); [OBS forum resource](https://obsproject.com/forum/resources/linux-vulkan-game-capture.1236)
- NVIDIA requirements: driver >= 515.43.04 and the `nvidia-drm.modeset=1` kernel parameter. On X11, OBS must run with EGL. The plugin captures one game at a time and won't capture Wine launcher windows. — [OBS forum resource](https://obsproject.com/forum/resources/linux-vulkan-game-capture.1236)
- AUR packages obs-vkcapture 1.5.5-1. The Arch wiki recommends also installing the 32-bit build for 32-bit games (Kenshi is 64-bit, so this does not apply). — [AUR obs-vkcapture](https://aur.archlinux.org/packages/obs-vkcapture); [Arch Wiki OBS](https://wiki.archlinux.org/title/OBS)
- PipeWire screencast does not do per-window game capture, while XComposite does. Per-application audio on PipeWire needs the community plugin obs-pipewire-audio-capture. — [OBS forum thread](https://obsproject.com/forum/threads/what's-the-proper-system-setup-to-record-wine.178834/post-656585); [obs-pipewire-audio-capture](https://obsproject.com/forum/resources/pipewire-audio-capture.1458/)
- Known issues: one report of a black preview with game capture on OBS 31.0.2, with no confirmed fix. Older reports say DXVK fullscreen captured black while windowed worked. — [OBS forum: game capture not working anymore](https://obsproject.com/forum/threads/game-capture-not-working-anymore.185304/); [OBS forum: DXVK fullscreen](https://obsproject.com/forum/threads/obs-problem-when-capturing-wine-proton-dxvk-game-windows-in-fullscreen.97187/latest)
- Hardware encoders: Twitch/OBS/NVIDIA Enhanced Broadcasting was announced with several concurrent NVENC encodes from one GeForce PC, AV1 on RTX 40 and HEVC on older GeForce. — [NVIDIA blog](https://blogs.nvidia.com/blog/twitch-multiencode-av1-livestreaming); [Twitch blog, Jan 8 2024](https://blog.twitch.tv/en/2024/01/08/introducing-the-enhanced-broadcasting-beta)
- OBS 30.2 added multitrack video streaming, which Twitch calls Enhanced Broadcasting. — [Elgato: OBS 30.2 update](https://www.elgato.com/es/en/explorer/news/streaming/obs-studio-30-2-update/)
- One OBS forum report says HEVC was unavailable on an AMD RX 7800 XT with Twitch Enhanced Broadcasting. The tracks fell back to H.264, so AMF/HEVC support is not guaranteed. — [OBS forum](https://obsproject.com/forum/threads/gpu-rx-7800-xt-hevc-is-unavailable-on-twitch.195587/latest)

### Inferences
- Unverified, from prior knowledge: obs-websocket v5 has shipped inside OBS Studio since v28. It exposes requests such as `StartStream`, `StopStream`, `StartRecord`, `SetCurrentProgramScene` and `SetInputSettings` over a local WebSocket (default port 4455, password auth). A mod could therefore send "battle started at X" to a small local helper, which then switches scenes and starts or stops the stream or recording. This is about 1–3 days of work.
- Unverified, from prior knowledge, about a custom DLL path: Kenshi renders through Ogre3D's D3D11 render system. A Present hook on IDXGISwapChain (via MinHook, or the existing RE_Kenshi/KenshiLib hook infrastructure) can copy the back buffer to a staging texture. NVENC's SDK accepts D3D11 textures directly (`NV_ENC_INPUT_RESOURCE_TYPE_DIRECTX`), and AMF and Intel QSV have D3D11 equivalents, so encoding never needs a CPU readback. Doing this ourselves also means muxing (FLV/RTMP or WHIP), audio capture (WASAPI loopback), fallback to x264 on machines without a hardware encoder, and anti-cheat or overlay conflicts. That is realistically 2–6 weeks of work for a small team. Under Proton the D3D11 hook still works inside Wine, but zero-copy hardware encode does not (no NVENC D3D11 interop under DXVK). It would need a CPU readback plus a Linux-side encoder, so OBS + vkcapture is strongly preferable there.
- Hardware-encoder CPU cost is typically a few percent. x264 at 1080p60 "veryfast" can take several cores, which matters because Kenshi is already CPU-bound. Recommend NVENC, AMF or QSV, and 720p as the default.
- A cheaper "camera" alternative to video: a spectator view rendered from game-state data (see section 6). It needs no capture, works for every client and costs almost nothing.

### Gaps
- No primary source for obs-websocket's 2026 request list was fetched. Check https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md.
- Nothing found yet on whether Kenshi community frameworks (RE_Kenshi) already expose a Present hook point that is safe to share.
- No measured CPU/GPU overhead figures were found for NVENC, AMF or x264 in Kenshi specifically.

## 2. Streaming targets: Twitch, YouTube Live, Discord, self-hosted WebRTC/HLS

### Takeaway
Twitch and YouTube are free and reach phones natively through their apps, but carry several seconds of latency. Each player streams from their own account and stream key, with no API needed to "start" a stream beyond pushing RTMP. Discord does not allow bots to stream video into voice channels: there is no API, and selfbots are banned. The viable Discord options are (a) posting links or embeds of a Twitch/YouTube/web stream, or (b) a Discord Activity (embedded web app) showing the battle map or a WebRTC player. For sub-second, phone-friendly viewing under our own control, use a WebRTC relay (MediaMTX self-hosted, Cloudflare Stream/Realtime, or LiveKit).

### Cited Findings
**Twitch**
- Enhanced Broadcasting (multitrack, E-RTMP) began as a beta in Jan 2024. Twitch is working with the Veovera group on the Enhanced RTMP multitrack spec. — [Twitch blog, Jan 8 2024](https://blog.twitch.tv/en/2024/01/08/introducing-the-enhanced-broadcasting-beta)
- Twitch supports HEVC in the Enhanced Broadcasting closed beta. — [NVIDIA blog](https://blogs.nvidia.com/blog/studio-twitch-enhanced-broadcasting-hevc-driver)
- Conflicting claims on AV1 ingest: Streaming Media (undated in results) says Enhanced Broadcasting supports H.264 and HEVC ladders and that AV1 is not yet accepted for ingest. A 2026 Dutch guide claims AV1 and 2K were rolled out to Partners and Affiliates in June 2026, but this was not verified against any Twitch source. — [Streaming Media](https://www.streamingmedia.com/Articles/News/Online-Video-News/Twitchs-Dual-Layout-Streaming-Technical-Innovation-or-Industry-Revolution-170053.aspx); contradicted by [tech-insider.org (secondary)](https://tech-insider.org/nl/obs-studio-instellen-twitch-2026/)
- Automated/24-7 streams: no Twitch rule specifically about always-on channels was found. Prerecorded content should be marked with the "Rerun" checkbox and a [Rerun] title tag. Around 2020, Twitch cracked down on 24/7 rerun channels that presented VODs as "live" to farm Drops. — [streamer.guide](https://streamer.guide/guides/stream-pre-recorded-video); [Dot Esports: Twitch stops 24/7 VALORANT reruns](https://dotesports.com/news/twitch-puts-a-stop-to-24-7-valorant-rerun-streaming); Community Guidelines entry point: [safety.twitch.tv](https://safety.twitch.tv/articles/en_US/Knowledge/Community-Guidelines)

**Discord**
- Searches found no official API for bots to stream video or use Go Live in voice channels. A public petition asks Discord to add it. Community "video stream" libraries rely on selfbot clients (discord.js-selfbot-v13). — [change.org petition](https://www.change.org/p/enable-discord-s-public-api-to-allow-bots-to-stream-in-voice-channels); [npm @…/discord-video-stream](https://www.npmjs.com/package/%40gabrielmaialva33%2Fdiscord-video-stream); [Discord-RE/Discord-video-stream](https://awesome.ecosyste.ms/projects/github.com%2FDiscord-RE%2FDiscord-video-stream)
- Discord on selfbots: its API "provides a separate type of user account dedicated to automation, called a bot account", and selfbot activity "is completely against our Terms of Service and Community Guidelines." — [Discord support: Automated user accounts (self-bots)](https://support.discord.com/hc/articles/115002192352)
- Since 1 Mar 2026, Discord only supports end-to-end-encrypted (DAVE) calls for audio and video in DMs, group DMs, voice channels and Go Live streams. Clients and apps without DAVE can no longer join calls. This also breaks older unofficial streaming libraries that lack DAVE. — [Discord developer changelog, Voice, 2 Sep 2025 entry](https://docs.discord.com/developers/change-log?topic=Voice)
- No voice changelog entries through 17 Nov 2026 mention bot video streaming. They cover the Social SDK, Krisp, `SET_VOICE_CHANNEL_STATUS` and so on. — [Discord developer changelog, Voice](https://docs.discord.com/developers/change-log?topic=Voice)
- The Discord Developer Policy (effective 8 Jul 2024) is part of the Developer Terms. — [Discord Developer Policy](https://support-dev.discord.com/hc/en-us/articles/8563934450327)
- Discord Activities are "a web app that is run in an iframe in Discord on desktop, mobile, and web", built with the Embedded App SDK. — [Discord Activities overview](https://docs.discord.com/developers/activities/overview)

**Self-hosted / managed WebRTC and HLS**
- MediaMTX publishes via Media-over-QUIC, SRT, WebRTC, RTSP, RTMP, HLS, MPEG-TS and RTP. Players can read via MoQ, SRT, WebRTC, RTSP, RTMP and HLS. It converts between protocols automatically and can record to fMP4 or MPEG-TS and play recordings back. — [MediaMTX docs: introduction](https://mediamtx.org/docs/kickoff/introduction)
- Cloudflare Stream Live: ingest and encoding are free. Delivery costs $1 per 1,000 minutes, storage $5 per 1,000 minutes per month (prepaid). A live input with no viewers incurs no delivery charge, but its recording counts as storage. WebRTC broadcasts are not recorded. Stream Live WebRTC (WHIP/WHEP) is GA, with WebRTC delivery billing since 15 Oct 2026. Simulcasting via SRT/RTMP counts as delivery. Page modified 2026-10-27. — [Cloudflare Stream pricing](https://developers.cloudflare.com/stream/pricing/)
- Cloudflare Realtime (formerly Calls) SFU and TURN: $0.05 per GB egress, with the first 1,000 GB per month free (shared by SFU, TURN and the WebSocket adapter). Page updated 2026-09-22. — [Cloudflare Realtime SFU pricing](https://developers.cloudflare.com/realtime/sfu/pricing/)
- LiveKit Cloud (as read on 2026-12-11):
  - Build tier is $0/month with 5,000 WebRTC minutes, 50 GB downstream, 100 concurrent connections, 60 transcode minutes and 2 concurrent imports.
  - Ship is from $50/month with 150k minutes, 250 GB, 1,000 concurrent connections and 600 transcode minutes. Overage is $0.12/GB and $0.02/min for video transcode.
  - Scale is from $500/month with 1.5M minutes and 3 TB.
  - Transcode-less imports such as WHIP are free. — [LiveKit pricing](https://livekit.com/pricing)

### Inferences
- Unverified, from prior knowledge, typical glass-to-glass latency:
  - Twitch about 2–5 s with low-latency mode, YouTube Live about 2–5 s on "ultra-low latency", 10+ s at normal settings.
  - Plain HLS 6–30 s, LL-HLS about 2–5 s.
  - WebRTC (WHIP in, WHEP out) under 1 s.
  - SRT contribution 0.2–1 s plus the player.
- Twitch has no "start stream" API. The player's encoder (OBS) pushes RTMP or E-RTMP to `ingest.twitch.tv` with their own stream key, and the Helix API can only set title and category or read stream status. For a mod, the right model is that each willing player streams under their own Twitch account. A shared "Art of War" channel would mean handing out one stream key, which is a security problem.
- Recommended Discord integration: a bot (allowed) that posts "Battle at X started" with a link or button to the Twitch/YouTube/web viewer, plus optionally a Discord Activity embedding the web battle map. Individual players can still Go Live manually themselves in a voice channel. That is user-initiated and fine, but it cannot be automated.
- Unverified, from prior knowledge: Activities can only reach the network through Discord's proxy (`<app_id>.discordsays.com` with URL mappings configured in the Developer Portal), under a strict CSP. A WebSocket or SSE feed for the map would have to be mapped through it, and a WHEP player probably would too. Media (TURN/UDP) behaviour inside Activities is unverified. Public distribution of an Activity may require app verification or approval.

### Gaps
- Twitch help-center pages (broadcasting guidelines, bitrates, rerun rules) failed to load (CSS error). Official 2026 bitrate caps were not confirmed.
- No 2026 primary source found on YouTube Live ingest (RTMP/HLS/SRT, AV1/HEVC) or its latency modes. Not researched in this pass.
- No official Discord statement found that explicitly says "bots may not stream video". The conclusion rests on there being no API, plus the selfbot ban.
- Discord Activities networking and approval details were not confirmed from primary docs (only the overview page was read). See https://docs.discord.com/developers/activities/how-activities-work.
- No self-hosted SRS or LiveKit-OSS docs were fetched.

## 3. Costs, latency and bandwidth for 720p/1080p

### Takeaway
At typical H.264 bitrates (about 3–4.5 Mbps for 720p, 6 Mbps for 1080p60), each viewer-hour is about 1.4–2.7 GB. Twitch and YouTube cost nothing. Cloudflare Stream works out to about $0.06 per viewer-hour. Cloudflare Realtime and LiveKit's free tiers cover hundreds of viewer-hours a month. A self-hosted MediaMTX on a cheap VPS is effectively free until it hits the VPS's bandwidth cap.

### Cited Findings
- Cloudflare Stream delivery is $1 per 1,000 minutes, so $0.06 per viewer-hour regardless of bitrate. Ingest is free. — [Cloudflare Stream pricing](https://developers.cloudflare.com/stream/pricing/)
- Cloudflare Realtime: $0.05/GB after 1,000 GB free per month. — [Cloudflare Realtime pricing](https://developers.cloudflare.com/realtime/sfu/pricing/)
- LiveKit Cloud Build: 50 GB per month free. Ship: 250 GB included, then $0.12/GB. — [LiveKit pricing](https://livekit.com/pricing)

### Inferences
- Computed from assumed bitrates, not from a source: 3 Mbps for 720p30, 4.5 Mbps for 720p60, 6 Mbps for 1080p60. Bitrate × 3600 s ÷ 8 gives about 1.35, 2.0 and 2.7 GB per viewer-hour.

  | Service | Free capacity | Cost after the free tier |
  |---|---|---|
  | Cloudflare Realtime | 1,000 GB/month, about 500 viewer-hours at 720p60 | about $0.10 per viewer-hour at 720p60 |
  | LiveKit Build | 50 GB/month, about 25 viewer-hours | — |
  | Cloudflare Stream | none | $0.06 per viewer-hour |

  Example: 10 battles per week × 1 hour × 20 viewers is about 870 viewer-hours a month.
  - Cloudflare Stream: about $52.
  - Cloudflare Realtime: 1,740 GB at 720p60, so about $37. That is cheaper at lower bitrates and free under about 500 viewer-hours.
  - Twitch or YouTube: $0.
  - VPS + MediaMTX: the VPS fee only (unverified prior knowledge: Hetzner, OVH and similar include about 1–20 TB of traffic for about €4–6 a month).
- Upload needed per streaming player is about 4–7 Mbps. Simulcasting to Twitch and a WebRTC relay at once doubles it, unless the relay re-pushes (MediaMTX can forward to Twitch, and Cloudflare simulcast counts as delivery).

### Gaps
- Current (Dec 2026) VPS prices and traffic allowances were not verified.
- Twitch's official max bitrate (traditionally 6,000 kbps for H.264, higher with Enhanced Broadcasting) was not confirmed.

## 4. Public access to a Node.js server on a private Tailscale VM

### Takeaway
For the battle-map web view (small JSON/WebSocket traffic), Tailscale Funnel or a named Cloudflare Tunnel both work at no cost. A Cloudflare Tunnel gives a custom domain and Cloudflare's CDN/edge, while Funnel is limited to `*.ts.net` and ports 443/8443/10000 under undisclosed bandwidth caps. Do not push video through Funnel or a Quick Tunnel. Video should go to a relay (Cloudflare Stream/Realtime, LiveKit, or a VPS with MediaMTX) directly from the player's PC, and the VPS can reach the private VM over Tailscale.

### Cited Findings
- Tailscale Funnel is "currently in beta" and "available for all plans". It listens only on ports 443, 8443 and 10000, uses `tailnet-name.ts.net` hostnames (no custom domain mentioned), terminates TLS on the device with automatic certificates, and "Traffic sent over a Funnel is subject to non-configurable bandwidth limits" (no numbers given). It requires Tailscale v1.38.3+, MagicDNS, HTTPS certificates and a `funnel` node attribute in the policy file. DNS can take up to 10 minutes to propagate. — [Tailscale Funnel docs](https://tailscale.com/kb/1223/funnel)
- Cloudflare Quick Tunnels (trycloudflare.com) are for "testing and development". Each supports up to 200 in-flight requests (more return 429), does not support Server-Sent Events, has no uptime guarantee and gets a random hostname on every start. Cloudflare recommends a named Cloudflare Tunnel for production. — [Cloudflare Quick Tunnels docs](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/)

### Inferences
- Unverified, from prior knowledge:
  - Named Cloudflare Tunnels are free (Cloudflare Zero Trust free plan) and need a domain on Cloudflare (about $10/year for a domain). They proxy WebSockets.
  - Cloudflare's self-serve terms historically restricted using the CDN to serve disproportionate video or non-HTML content unless it goes through Stream, R2 or Images. That is why video should go via Cloudflare Stream/Realtime and not through the tunnel.
- The private VM should not take video ingest at all, so it never needs a public IP. Players push to the relay, and the Node server only publishes game events and map state.
- Pattern: the Node server on the Tailscale VM pushes events to a public edge (Cloudflare Tunnel → static site + WebSocket endpoint, or a small VPS that joins the tailnet and runs Caddy + MediaMTX). The VPS option costs about €4–6 a month (unverified) and gives full control, a fixed IP, RTMP/SRT/WHIP ingest for video, and no third-party bandwidth caps.
- Note the user's host constraint: only ports 4000–4099 are allowed on the staging host. That host is not the private Tailscale VM, but any local test relay there must bind in that range.

### Gaps
- Tailscale's actual Funnel bandwidth limits are undisclosed.
- Pricing pages for Cloudflare Tunnel and Cloudflare's current CDN content terms were not fetched this session.
- No WebSocket confirmation on the Funnel page itself (likely supported, since it proxies TCP/HTTPS, but unverified).

## 5. Recording and replay: events for a web map vs stored video

### Takeaway
Storing battle events (unit positions, orders, deaths, territory changes) as a timestamped log and replaying them on the web map is orders of magnitude cheaper than video. It works for every battle, not only ones where a player was streaming, and it can be scrubbed and shared. Video storage is best left to Twitch VODs and YouTube, or used selectively via MediaMTX recording or Cloudflare Stream.

### Cited Findings
- MediaMTX can record streams to disk (fMP4/MPEG-TS) and play them back. — [MediaMTX docs](https://mediamtx.org/docs/kickoff/introduction)
- Cloudflare Stream live recordings count toward storage at $5 per 1,000 minutes per month. WebRTC broadcasts cannot be recorded. — [Cloudflare Stream pricing](https://developers.cloudflare.com/stream/pricing/)
- LiveKit Cloud recording/egress uses transcode minutes (60 on Build, 600 on Ship, then $0.02/min for video). — [LiveKit pricing](https://livekit.com/pricing)

### Inferences
- Rough sizing (assumptions, not sourced): 200 units sending position snapshots at 2 Hz, about 30 bytes each after delta and compression, comes to about 12 KB/s, so about 40 MB per raw battle-hour, and much less with delta encoding or only sending orders and events. A 1 h 720p video at 4.5 Mbps is about 2 GB. Event logs can live in the project's existing Postgres or Mongo (per user rules: Postgres `gabriel_dev` or Mongo on 4017 during development).
- Replays should be deterministic from server events (the authoritative Node server), not client video. That way a battle the server saw can be replayed even if no one streamed it.
- Video recordings: keep only highlighted battles, using Twitch VOD/Clips or YouTube for free storage, or a MediaMTX recording to object storage.

### Gaps
- No primary data on Kenshi's unit counts and positional update rates. The sizing above is illustrative only.

## 6. Legal and ToS points: Kenshi/Lo-Fi Games video policy, Twitch automated streams, Discord bot rules

### Takeaway
Lo-Fi Games publishes no explicit video/streaming policy on its site (FAQ or homepage), so streaming Kenshi gameplay falls under general industry norms, where monetised Let's Plays are commonly allowed. Get written confirmation from Lo-Fi before running an official, monetised or 24/7 channel. Twitch requires prerecorded content to be marked as rerun and has acted against 24/7 channels presenting VODs as live. Discord forbids selfbots, so any "bot streams battle into voice" design is out.

### Cited Findings
- Lo-Fi Games' FAQ covers modding ("the game is totally data driven and will be released with the same editors that are used to make the game") and says Kenshi is single-player only. It says nothing about streaming, YouTube, Let's Plays or monetisation. — [Lo-Fi Games FAQ](https://lofigames.com/about/faq/)
- The Lo-Fi Games homepage has no streaming or video policy. It links the FAQ, Terms of Service, Press and Contact pages. — [lofigames.com](https://lofigames.com/); [Terms of Service](https://lofigames.com/terms-of-service/)
- A search found no Lo-Fi/Kenshi-specific streaming policy. Other studios (Supergiant, Raw Fury, Thunder Lotus, Robot Gentleman) explicitly allow monetised gameplay videos, often with carve-outs for music and standalone assets. — [Supergiant policy](https://supergiantgames.com/blog/policy-on-lets-play-videos); [Raw Fury](https://rawfury.com/?p=4198); [Robot Gentleman](https://robotgentleman.com/RobotGentlemanStreamingPolicy.htm); [study of UGC policies](https://policyreview.info/articles/analysis/merit-and-monetisation-video-game-user-generated-content-policies)
- Twitch: rerun labelling, and the 2020 crackdown on 24/7 VOD channels that claimed to be "live". — [streamer.guide](https://streamer.guide/guides/stream-pre-recorded-video); [Dot Esports](https://dotesports.com/news/twitch-puts-a-stop-to-24-7-valorant-rerun-streaming)
- Discord: selfbots violate the ToS and Community Guidelines. — [Discord support](https://support.discord.com/hc/articles/115002192352)
- Discord requires DAVE E2EE for all calls from 1 Mar 2026. — [Discord changelog](https://docs.discord.com/developers/change-log?topic=Voice)

### Inferences
- A live, automated (unattended) battle camera that pushes real gameplay is live content, not a rerun. The risk on Twitch is more about spam or "artificial" content and unattended-channel moderation (chat must still be moderated) than about a rule against automation. Each stream should be opt-in by the player under their own account.
- The music in Kenshi's soundtrack may carry separate rights. Many studios carve music out, as the examples above show. Consider muting game music in automated streams to avoid DMCA hits.
- Since Kenshi is officially single-player, the multiplayer mod itself sits in community-modding territory. The FAQ encourages modding, but no statement covers multiplayer or networked mods.

### Gaps
- No statement from Lo-Fi Games on streaming or monetisation was found. The ToS page was not read in this pass and should be checked. Contacting Lo-Fi directly is advised.
- The text of Twitch's Community Guidelines on unattended or automated streams could not be retrieved (help-center CSS error).
- The Discord Developer Policy text was not read in detail for clauses about media relays or embedding third-party streams in Activities.
