# Community perks, mod distribution, alerts and feedback for Art Of War Online (Kenshi MP mod)

Research date: 2026-12-10. Some primary pages were not readable by the fetch tool: support.discord.com and support.patreon.com both returned HTTP 403. Those gaps are noted. Statements marked "(unverified, background knowledge)" were not confirmed in this session. They belong to the Gaps or Inferences sections and must be checked before anyone relies on them.

## 1. Patreon API v2: OAuth, scopes, tiers, webhooks and server-side pledge checks

### Takeaway
Use "Log in with Patreon" (OAuth2 authorization code) with the `identity` and `identity.memberships` scopes, then call `/api/oauth2/v2/identity?include=memberships` and read the member's `patron_status` and `currently_entitled_tiers`. Back this up with creator-token webhooks (`members:pledge:create/update/delete`, verified with HMAC-MD5) and a periodic reconcile of `/campaigns/{id}/members`. API v1 is being retired (October 7, 2026, with extensions possible to January 20, 2027), so build only on v2.

### Cited Findings
- Authorize URL: `GET www.patreon.com/oauth2/authorize?response_type=code&client_id=…&redirect_uri=…&scope=…&state=…`. Token exchange and refresh: `POST www.patreon.com/api/oauth2/token` (`grant_type=authorization_code` or `refresh_token`, form-urlencoded). If `scope` is omitted it defaults to the legacy v1 scopes `users pledges-to-me my-campaign`. — [Patreon API docs](https://docs.patreon.com/)
- v2 scopes: `identity` (public profile), `identity[email]`, `identity.memberships` (the user's memberships), `campaigns`, `campaigns.members` (a campaign's member data; "also covers webhook payloads from your client"), and `w:campaigns.webhook` (CRUD on the campaign's webhooks created by the client). Other scopes are `campaigns.members[email]`, `campaigns.members.address` and `campaigns.posts`. Re-authorizing adds scopes to the earlier ones rather than replacing them. — [Patreon API docs](https://docs.patreon.com/)
- `GET /api/oauth2/v2/identity` with `include=memberships`. Without `identity.memberships` it returns only the user's membership to *your* campaign; with that scope it returns all of the user's memberships. Fields must be requested explicitly, e.g. `fields[user]=…`, `fields[member]=…`. — [Patreon API docs](https://docs.patreon.com/)
- `GET /api/oauth2/v2/campaigns/{campaign_id}/members` needs `campaigns.members`. It returns 1000 results per page (500 if pledge events are included) and uses cursor pagination (`meta.pagination.cursors.next`). Its example requests `patron_status`, `currently_entitled_amount_cents` and `last_charge_status` with `include=currently_entitled_tiers`. Patreon recommends `currently_entitled_tiers` as the best indicator of what a member is entitled to. — [Patreon API docs](https://docs.patreon.com/)
- Webhook triggers: `members:create`, `members:update` and `members:delete`. `members:pledge:create` "Does not trigger when a user becomes a free member or redeems a gift." `members:pledge:update` is "Triggered when a member updates (upgrade, downgrade) their pledge." `members:pledge:delete` "Does not trigger when a user cancels a free or gifted membership." The legacy `pledges:create/update/delete` triggers are deprecated, and the Pledge resource has been replaced by Member. — [Patreon API docs](https://docs.patreon.com/)
- Webhook security: the `X-Patreon-Event` header carries the trigger name. `X-Patreon-Signature` is "the HEX digest of the message body HMAC signed (with MD5)" using the webhook's `secret`, and it must be verified before the payload is trusted. — [Patreon API docs](https://docs.patreon.com/)
- Rate limits: 100 requests per 2 seconds per client, and 100 requests per minute per access token (refreshing the token does not reset it). Exceeding either returns 429, possibly with `retry_after_seconds`. More than 2,000 HTTP 4xx responses in 10 minutes triggers a 30-minute edge block, "most often caused by repeated 401s or 429s". — [Patreon API docs](https://docs.patreon.com/)
- Deprecations: Public API v1 retires on October 7, 2026, and extensions to January 20, 2027 had to be requested by October 7. `lifetime_support_cents` is deprecated in favour of `campaign_lifetime_support_cents`; `is_follower`, `vanity` and goals are deprecated. — [Patreon API docs](https://docs.patreon.com/)

### Inferences
- **Recommended design.**
  1. Add a `/link patreon` flow: the bot gives the player a one-time URL to the strategic server. The server runs Patreon OAuth with `state` bound to the Discord ID, or to the game account already linked via `/link`.
  2. Store the Patreon `user.id` and the refresh token, encrypted.
  3. Call `identity?include=memberships&fields[member]=patron_status,currently_entitled_amount_cents,last_charge_status,next_charge_date&include=memberships.currently_entitled_tiers`. Filter to your campaign ID and grant the perk when `patron_status == "active_patron"` and the entitled tiers include a "Modder" tier ID. The exact include path for tiers on identity is not confirmed by the page; the confirmed path is on `/campaigns/{id}/members`.
  4. Use the **creator's** token (`campaigns.members`, `w:campaigns.webhook`) to register webhooks for `members:pledge:create`, `members:pledge:update`, `members:pledge:delete` and `members:update`. Update the entitlement table, then push a role change and a game-session flag.
  5. Run a nightly reconcile over `/campaigns/{id}/members` (1000 per page), because webhooks can be missed and declined payments show up as `last_charge_status` / `patron_status` changes rather than as a delete.
- Server-side checks should read the cached entitlement table, not call Patreon on every login. The 100 req/min per token and the 2,000-4xx edge block make live per-login checks risky.
- HMAC-MD5 is weak cryptographically but is what Patreon specifies. Compare signatures in constant time (`crypto.timingSafeEqual`) over the raw request body, before any JSON parse.

### Gaps
- Could not confirm the exact `include=memberships.currently_entitled_tiers` path on the identity endpoint. The docs page shows tiers only in the members examples.
- No published webhook retry or backoff policy was found on the page that was read.

## 2. Patreon rules on gating game content / mod tools for another company's game (Kenshi, Lo-Fi Games)

### Takeaway
Patreon does not ban game mods outright. It bans IP infringement, requires "original creative works", requires commerce and benefits to follow its Community and Commerce Guidelines, and restricts steering fans off-platform. The decisive constraint is Lo-Fi Games' own policy, and I found no public Lo-Fi statement on paid or gated Kenshi mods. Nexus Mods, the main Kenshi host, forbids Patreon-gated mods and paywalled early access outright. The safest model is **donations/Patreon for the project as a whole, with tools and mods freely available**, plus perks that are not the game's IP: cosmetic Discord roles, credits, voting, priority feedback, and hosting quota for the in-house "workshop".

### Cited Findings
- "Infringing on the intellectual property rights of others is prohibited on Patreon." "Creators on Patreon should offer original creative works." — [Patreon Community Guidelines](https://www.patreon.com/policy/guidelines)
- "Products, services, and benefits offered or sold on Patreon must comply with our Community Guidelines." "We reserve the right to reject, approve, or remove any product, service, or benefit for any reason at any time." — [Patreon Community Guidelines](https://www.patreon.com/policy/guidelines)
- Off-platform: "attempts to direct, coerce, lure, or otherwise lead people from Patreon to third party websites or experiences" are prohibited "unless otherwise stated". — [Patreon Community Guidelines](https://www.patreon.com/policy/guidelines); [Patreon off-Patreon activity guidance](https://support.patreon.com/hc/en-us/articles/35092255980173), via search snippet only because the page itself was not fetched.
- From a search snippet only: games and game mods sold on Patreon must follow the Commerce Guidelines, including "a clear description of the content and how it will be accessed, downloaded, or delivered". — [Patreon support, search snippet](https://support.patreon.com/hc/en-us/articles/35092255980173)
- Nexus Mods: "Mods that require payment to unlock via Patreon/Boosty/Ko-Fi/etc." are "strictly prohibited". "Restricting access to beta/early access builds to paying supporters" is also prohibited. "In the vast majority of cases, direct monetisation of mod content violates the EULAs that players agree to." Donation links (Patreon, Ko-Fi) are allowed only as thanks, not tied to content. — [Nexus Mods Donation Options & Guidelines](https://help.nexusmods.com/article/77-donation-options-guidelines)
- Nexus Mods has a separate "publisher-approved paid modding" category, which requires the publisher's approval. — [Nexus Publisher-Approved Paid Modding FAQ](https://help.nexusmods.com/article/141-publisher-approved-paid-modding-faq)
- Publisher fan-content policies vary. Some forbid commercial fan content (e.g. Pearl Abyss: fan content "must be non-commercial"); others allow donations (Paizo allows Patreon/ko-fi donations). This shows that the rights holder decides. — [Pearl Abyss Fan Content Guidelines](https://crimsondesert.pearlabyss.com/Policy/policy/?policyNo=2); [Paizo Fan Content Policy](https://paizo.com/licenses/fancontent)
- Lo-Fi ships the FCS (Forgotten Construction Set) editor for player modding. No Lo-Fi statement on paid mods or Patreon was found. — search summary referencing [Nexus Kenshi mods](https://www.nexusmods.com/kenshi/mods/1173), which is not a primary Lo-Fi source.

### Inferences
- "Patreon donors get access to tools to create and publish mods" is a **paywall on derivative content of Lo-Fi's IP**. Without written permission from Lo-Fi Games it is legally risky: possible EULA breach, and Patreon can remove the benefit "for any reason". It would also bar the project from Nexus Mods, Kenshi's main mod host, if the tools or mods are listed there.
- Lower-risk alternatives:
  1. Ask Lo-Fi Games for written permission.
  2. Make the modding tools and publishing free for everyone, and give supporters non-content perks: a supporter role and badge, a larger upload quota or faster review in the self-hosted workshop, early *announcements* rather than early *access*, name credits, and votes on the roadmap.
  3. Make perks server-side and cosmetic for the Art Of War Online service itself (hosting, a profile flair on the live map), not Kenshi assets.
- Even with "supporter-only publishing", what is paid for is a hosting/service perk. That is easier to defend than selling the tools.

### Gaps
- No Lo-Fi Games EULA text or official monetization/mod policy was found. This is the key legal question; the next step is to contact Lo-Fi directly.
- Patreon's Commerce/Benefit Guidelines page itself was not retrieved (support.patreon.com returned 403).

## 3. Discord: Linked Roles, Server Subscriptions, Premium Apps, Patreon's integration and checking roles from the bot

### Takeaway
Three Discord-native options exist:
- **Linked Roles**: the app publishes up to 5 metadata fields (e.g. `is_patron` boolean, `tier_level` integer, `linked_since` datetime), and admins create roles that users self-claim after OAuth. This is the cleanest way to turn a Patreon status or a game link into a Discord role.
- **Server Subscriptions**: Discord-run, with a 90/10 split. They give a role automatically, but the owner must be eligible (historically US-based).
- **Premium Apps**: entitlements on the bot itself. They require a verified app, a team owner aged 18+, and US/EU/UK payouts.

Patreon's own Discord integration gives roles but is not an API you can query. Treat the **role**, or better your own entitlement DB, as the source of truth, and check it with a REST guild-member fetch.

### Cited Findings
- Linked roles: "Apps can define their own role connection metadata, which admins can use to configure linked roles". Users authorize via OAuth2 and grant `role_connections.write`, which "is required for an app to update a user's role connection information". The user's data is set with `PUT /users/@me/applications/<application_id>/role-connection`. The developer portal's "Linked Roles Verification URL" points to the app's `/linked-role` route. — [Discord: Configuring App Metadata for Linked Roles](https://docs.discord.com/developers/tutorials/configuring-app-metadata-for-linked-roles)
- Metadata schema: `PUT /applications/{application.id}/role-connections/metadata`, max **5** records. Each record has `type`, `key` (`a-z0-9_`, 1–50 chars), `name` (1–100) and `description` (1–200). Types: INTEGER_LESS_THAN_OR_EQUAL (1), INTEGER_GREATER_THAN_OR_EQUAL (2), INTEGER_EQUAL (3), INTEGER_NOT_EQUAL (4), DATETIME_LESS_THAN_OR_EQUAL (5), DATETIME_GREATER_THAN_OR_EQUAL (6), BOOLEAN_EQUAL (7), BOOLEAN_NOT_EQUAL (8). Datetime comparisons are against a guild-configured number of days; booleans compare against `1`. — [Discord: Application Role Connection Metadata](https://docs.discord.com/developers/resources/application-role-connection-metadata)
- Premium Apps: SKUs can be subscriptions or one-time purchases (durable or consumable). With a user subscription "only the purchasing user is considered entitled"; with a guild subscription "All members of that guild are considered entitled". "App Monetization applies to Bots and Activities." — [Discord Monetization Overview](https://docs.discord.com/developers/monetization/overview)
- Premium Apps eligibility: "App must be verified"; "App belongs to a developer team"; the team owner must be "at least 18 years old"; verified emails and 2FA; slash commands; a ToS and Privacy Policy link; Stripe payouts. Payout setup is available to teams in the US, EU or UK ("Premium Apps is not currently available outside of these regions"). Payout becomes possible after the first $100. — [Discord: Enabling Monetization](https://docs.discord.com/developers/monetization/enabling-monetization)
- Server Subscriptions: Discord takes 10% and the creator gets 90%. At launch the owner had to be US-based, 18+, with 2FA, and the server in good standing. — [Discord blog: Server and Creator Subscriptions](https://discord.com/blog/server-and-creator-subscriptions); [Shacknews 90/10](https://shacknews.com/article/133327/discord-server-subscription-revenue); [Engadget US availability](https://www.engadget.com/discord-server-subscriptions-available-201913877.html). The current regional list was not confirmed because support.discord.com returned 403.
- Patreon's Discord bot must sit at the top of the role list to add and remove tier roles. Roles added by hand to non-paying users get removed. A community post (not official) reports failures when users are in more than 100 servers. — [Patreon support: Setting up Discord](https://support.patreon.com/hc/en-us/articles/213552323), via search snippet; [Patreon community post](https://www.patreon.com/posts/155033459)

### Inferences
- **Is Patreon's integration enough?** It is enough for **Discord-only** perks such as channels and a cosmetic role. It is not enough for **game/server-side** gating, for three reasons: the timing of role removal is undocumented; it depends on the player having connected Discord on Patreon; and a role does not prove the Discord account maps to the right game account. Recommended: keep Patreon's bot for roles, but have your server decide entitlement from Patreon webhooks and API data, with a role check only as a fallback for "Discord subscriber" status.
- **Server Subscriptions as the "Discord subscribers" path.** The bot can treat "has role X" as the entitlement. Background knowledge, not verified here: subscription roles carry a `tags.subscription_listing_id` in the Role object, and `GUILD_MEMBER_UPDATE` fires when roles change.
- **Checking a role from discord.js:** `await guild.members.fetch(userId)` then `member.roles.cache.has(ROLE_ID)`. This is a REST `GET /guilds/{guild.id}/members/{user.id}`. Background knowledge, not verified here: fetching a single member by ID does not need the privileged `GUILD_MEMBERS` intent, but listing members or receiving `guildMemberUpdate` events does. Cache the result and also listen for role-change events.
- **Linked Roles as the game-link proof:** publish metadata `aow_linked` (BOOLEAN_EQUAL), `patreon_tier` (INTEGER_GREATER_THAN_OR_EQUAL) and `modder_since` (DATETIME_GREATER_THAN_OR_EQUAL). Admins then make a "Verified Modder" role that requires the user to have linked through your app. This reuses the existing `/link` flow, with OAuth scopes `identify` and `role_connections.write`.
- Premium Apps is probably out of reach or unnecessary for a fan mod. It requires a verified app and a US/EU/UK team, and it raises the same IP question as Patreon, since it would be selling access to mod content.

### Gaps
- The Discord Server Monetization Policy text (what may be sold, current regions) could not be fetched (403).
- The entitlements endpoint and the `ENTITLEMENT_CREATE/UPDATE/DELETE` events were not confirmed on the pages read. Background knowledge: `GET /applications/{id}/entitlements`, gateway entitlement events, revenue share 85/15 by default. This must be verified.
- No official sync interval or removal delay for Patreon's Discord bot was found.

## 4. "Mod installed" announcements: webhook format, rate limits, privacy

### Takeaway
Post through a channel webhook (`POST /webhooks/{id}/{token}?wait=true`) with an embed, or through the bot. Respect the per-route bucket headers and the 50 req/s global limit. Batch or debounce announcements, for example one digest per mod per N minutes. Announcing what an individual player installed is personal data: make it **opt-in**, default to aggregate counts ("Mod X was installed 37 times today"), and send the same event to the in-game main menu over your own API, not Discord.

### Cited Findings
- Execute Webhook params: `content` (up to 2000 chars), `username`, `avatar_url`, `embeds` (up to 10), `allowed_mentions`, `components`, `files[n]`, `thread_name` and `applied_tags` (forum/media channels only). Query params: `wait` (return the created message; default false) and `thread_id`. For a forum or media channel "you must provide either `thread_id` … or `thread_name`". — [Discord Webhook resource](https://docs.discord.com/developers/resources/webhook)
- Rate limits: "All bots can make up to 50 requests per second to our API", applied separately from per-route limits; interaction endpoints are exempt. Headers: `X-RateLimit-Limit`, `-Remaining`, `-Reset`, `-Reset-After`, `-Bucket`, and `-Scope` (on 429). Do not hard-code limits; on 429 obey `Retry-After` / `retry_after`. Webhooks are a top-level resource for bucketing. If a webhook returns 404, stop using it. The invalid request limit is "**10,000 per 10 minutes**" (401/403/429), and exceeding it gets the IP temporarily blocked by Cloudflare. — [Discord Rate Limits](https://docs.discord.com/developers/topics/rate-limits)

### Inferences
- **Suggested payload:**
  ```json
  {"username":"AoW Workshop","embeds":[{"title":"Mod installed: Holy Nation Siege Pack v1.2.0","url":"https://…/mods/hn-siege","description":"Installed by **Ana** (opted in)","color":12745742,"fields":[{"name":"Installs today","value":"37","inline":true}],"timestamp":"2026-12-10T12:00:00Z"}],"allowed_mentions":{"parse":[]}}
  ```
  Always send `allowed_mentions: {parse: []}` so user-supplied mod names cannot trigger @everyone or role pings.
- **Pipeline:** the game client reports the install to the strategic server (authenticated session). The server dedupes and stores the event, then pushes it to (a) an in-memory queue to Discord with a per-webhook token bucket that reads the `X-RateLimit-*` headers, and (b) the main-menu "news" feed endpoint, or a WebSocket/SSE that the Kenshi client polls. Debounce to roughly one message per mod per 10–15 minutes, or a daily digest, to avoid spam and 429s.
- **Privacy.** The installed-mod list can reveal play habits and, for adult or political mods, sensitive preferences, and the Discord username plus game account is personal data. Recommendations:
  - Use opt-in per player, with display name only and no SteamID or IP.
  - Default to aggregate or anonymous counts.
  - Allow deletion.
  - Publish a privacy notice. Discord Premium Apps already requires a privacy policy, which is a good baseline.
  - Never announce private or unlisted mods.
  - For EU players, GDPR considerations apply: lawful basis or consent, purpose limitation and retention.

### Gaps
- No Discord document was found that describes specific numeric webhook limits; they are only discoverable from the headers. The "~5 requests per 2 seconds per webhook" figure is community folklore and was not verified.
- GDPR applicability was not researched in depth; this is an inference.

## 5. Mod distribution without the Steam Workshop: mod.io, Nexus Mods, self-hosted manifest

### Takeaway
- **Nexus Mods** hosts Kenshi mods, but forbids paywalled or Patreon-gated mods. Its API (20,000 requests/day, then 500/hour) is fine for metadata and download links, but public apps must be registered.
- **mod.io's** API is free "to permitted users". Its ToS assume a *Game Publisher* or an authorized *Relevant Game Admin* owns the game page, so a fan project cannot simply host Kenshi there without Lo-Fi's authorization. This is an inference from the ToS definitions.
- **Best fit:** a self-hosted, signed JSON manifest (id, version, sha256, size, url, deps, loadOrder) served by the strategic server. The client verifies the signature and then the per-file hash before writing into Kenshi's `mods/` folder and the load order.

### Cited Findings
- mod.io API rate limits: game-linked API keys have no request cap; user-linked keys are capped at 60 req/min; user tokens at 120 req/min. Over the limit returns 429. — [mod.io REST rate limiting](https://docs.mod.io/restapi/rate-limiting)
- "mod.io makes the mod.io API available for free to permitted users subject to these API Access Terms." — [mod.io API Access Terms](https://mod.io/legal/apiterms)
- mod.io ToS definitions: a Game Publisher is "the entity that owns, or otherwise is authorized to make available access to a Game"; a Relevant Game Admin is "any person or entity that a Game Publisher authorizes to act on behalf of the Game Publisher". Users must comply with "any policies as may be required by the Game Publisher" (4.1(3)). A Relevant Game Admin may restrict or delete UGC (6.2(4), 11.2). mod.io does not warrant the Services are "free from viruses or other harmful components" (7.3(4)). Uploaders represent that their UGC "is yours or you have the right to use it" (6.3). Creators and games that monetize must accept separate Monetization Terms (1.8). — [mod.io Terms of Use](https://mod.io/legal/terms)
- mod.io monetization is enabled per game by the publisher in the Game Control Panel, and mod.io may approve or deny it. — [mod.io Monetization Terms](https://mod.io/legal/monetization); [docs.mod.io monetization](https://docs.mod.io/monetization/how-it-works)
- mod.io pricing and free-tier limits are not publicly listed; secondary sources conflict. — [CyberPost](https://cyberpost.co/does-mod-io-cost-money/) (low authority); [positioniseverything review](https://www.positioniseverything.net/tools/mod-io/) (low authority)
- Nexus Mods API: 20,000 requests per 24h, then 500/hour once that is used. The daily quota resets at 00:00 GMT and the hourly quota at the top of the hour. — [Nexus help: rate limits](https://help.nexusmods.com/article/105-i-have-reached-a-daily-or-hourly-limit-api-requests-have-been-consumed-rate-limit-exceeded-what-does-this-mean)
- Nexus API: personal keys are for experimenting. Public apps must contact support with a test build, are listed on the API Access page, must identify themselves in headers, and must not use personal keys. Registration is not endorsement. — [Nexus API Acceptable Use Policy](https://help.nexusmods.com/article/114-api-acceptable-use-policy)
- Nexus forbids Patreon-gated mods and paywalled early access. — [Nexus Donation Guidelines](https://help.nexusmods.com/article/77-donation-options-guidelines)

### Inferences
- **Self-hosted manifest (recommended schema):**
  ```json
  {
    "schema": 1,
    "issued_at": "2026-12-10T00:00:00Z",
    "expires_at": "2026-12-17T00:00:00Z",
    "server_profile": "aow-season-3",
    "mods": [
      {"id": "aow-core", "name": "Art of War Core", "version": "3.4.1",
       "kind": "data",            // data | script | native (dll)
       "files": [{"path": "aow-core/aow-core.mod", "url": "https://cdn…/aow-core-3.4.1.mod",
                  "size": 1832211, "sha256": "…"}],
       "depends": [{"id": "rpg-overhaul", "version": ">=1.2 <2"}],
       "conflicts": ["old-aow-core"],
       "load_order": 10, "required": true, "author_id": "…", "reviewed_by": "…"}
    ],
    "sig": {"alg": "ed25519", "key_id": "aow-2026-1", "value": "base64…"}
  }
  ```
  - Sign the canonical JSON (minus `sig`) with Ed25519 (Node `crypto.sign(null, data, privKey)`). Pin the public key, or a small key set with `key_id` for rotation, in the client.
  - Include `expires_at` to block rollback and freeze attacks; this is TUF-style thinking.
  - The client verifies the signature, then the sha256 of every file after download into a temp dir, then moves the files atomically into Kenshi's `mods/` folder. It then writes the load order (Kenshi's `data/mods.cfg`; exact file behaviour is to be confirmed by the client-integration team) using topological sort over `depends`, with `load_order` as the tie-breaker. Hard-fail on a cycle or missing dependency.
  - The "configurable manifest of pre-installed mods" maps to `required: true` entries per `server_profile`. The strategic server can enforce on join that the client's reported hash set equals the manifest.
- **Mods of mods:** hosting a derivative of another modder's mod needs that modder's permission. mod.io §6.3 makes the uploader represent they have the rights, and Nexus mod pages carry per-mod permission settings (background knowledge). The self-hosted workshop should require a "permissions/credits" field and a takedown process.
- **Security risks of code mods (DLLs).** Kenshi's community plugin loaders (e.g. RE_Kenshi-style DLL injection; background knowledge, not verified) run native code with the user's full privileges. A malicious DLL can steal Steam or Discord tokens, browser cookies and files, or install persistence; neither Nexus nor mod.io warrants that content is malware-free (mod.io 7.3(4)). Mitigations, in order of strength:
  1. Workshop user uploads limited to **data-only** (`.mod` FCS data, textures, meshes, configs) with an allow-list of extensions, and archive contents validated server-side to reject PE/ELF files and any `.dll/.exe/.bat/.ps1`.
  2. Native code only from the core team or vetted authors, built by your CI from reviewed source (reproducible), signed with a separate Ed25519 key. The client refuses unsigned native components.
  3. Antivirus/multi-engine scanning as a weak extra layer, never as the gate.
  4. Staged release: private, then reviewers, then public; plus a kill switch, i.e. a manifest revocation list that the client checks every launch.
  5. Scripting, if needed, through a sandboxed interpreter exposed by the core mod (e.g. Lua with no io/os) rather than arbitrary DLLs.
  6. Author identity tied to Discord/Patreon-linked accounts, which raises the cost of abuse.

### Gaps
- No official mod.io statement on whether community-run (non-publisher) game pages are allowed in 2026; the docs.mod.io "game onboarding" rules were not fetched.
- No official mod.io price list.
- The Kenshi mod load-order file format and RE_Kenshi plugin loading were not verified in this session.

## 6. Feedback tab: Discord forum posts, GitHub issues, rate limiting and abuse prevention

### Takeaway
Route in-game and Discord feedback through the strategic server. Validate and rate-limit there. Create a **forum thread** in a Discord forum channel, either via a webhook with `thread_name` + `applied_tags` (Bug / Suggestion tags) or via the bot creating a thread. Optionally mirror confirmed bugs to GitHub Issues with a server-side token. Never expose a webhook URL or GitHub token in the client.

### Cited Findings
- Forum channels: Execute Webhook supports `thread_name` (creates a new thread) and `applied_tags` (array of tag IDs), both requiring a forum or media channel. One of `thread_id` or `thread_name` is mandatory there; `wait=true` returns the created message (and so the thread/channel ID). — [Discord Webhook resource](https://docs.discord.com/developers/resources/webhook)
- Discord global limit is 50 req/s per bot. Invalid requests (401/403/429) are capped at 10,000 per 10 minutes per IP, then there is a temporary ban. — [Discord Rate Limits](https://docs.discord.com/developers/topics/rate-limits)

### Inferences
- **Flow:**
  1. The in-game "Feedback" tab or a Discord `/feedback` modal sends `POST /api/feedback` to the strategic server with an authenticated session. The body has `{type: bug|suggestion, title ≤ 100, body ≤ 4000, game_version, mod_manifest_hash, optional log/screenshot}`.
  2. The server validates, strips mentions, and checks the rate limit.
  3. The webhook posts with `thread_name=title`, `applied_tags=[tagId(type)]` and `allowed_mentions:{parse:[]}`, and the thread ID is stored.
  4. Moderators react or tag "confirmed". The bot creates the GitHub issue via the REST "create an issue" endpoint, with labels and a link back to the thread, using a fine-grained PAT or GitHub App token with `issues:write` held only on the server.
- **Abuse prevention:**
  - Per-account token bucket, e.g. 3 reports per 10 min and 20 per day; stricter for unlinked accounts.
  - Per-IP limit at the HTTP layer.
  - Minimum account age or a linked-account requirement.
  - Duplicate detection by hashing normalized title and body.
  - Attachment size and type limits (images and logs only), uploaded to your storage rather than relayed blindly.
  - A profanity/URL filter.
  - A moderator `/feedback-ban`.
  - A global queue that respects Discord `X-RateLimit-*` headers, so a flood cannot push the bot into the 10k-invalid-requests ban.
  - Patreon/Discord supporters can get a "priority" tag, which is a legitimate non-IP perk.
- Do not auto-create GitHub issues for every report. GitHub's secondary rate limits on content creation and spam handling make moderator-gated mirroring safer. This is background knowledge; see Gaps.

### Gaps
- Discord's "Start Thread in Forum or Media Channel" bot endpoint (`POST /channels/{id}/threads` with a `message` object) was not fetched this session, nor were the forum tag limits.
- GitHub REST "create an issue" docs and secondary rate-limit numbers (content-creation limits per minute/hour) were not fetched. Background knowledge only (≈80 content-creating requests/min, 500/hour); must verify at https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api.
