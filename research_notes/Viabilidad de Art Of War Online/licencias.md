# Licensing and trademark questions for "Art Of War Online" (Kenshi fan mod): fonts, art, stock image, name

Research date: 2026-12-10. **Main caveat:** every asset below was identified only from its file name or font name. Several unrelated fonts share each name, "5518-studios-kenshi-N.jpg" is a guess about where the images came from, and "6779330" might not be a Freepik or Vecteezy ID. Before relying on any conclusion here, check the actual file: its embedded font metadata, any license .txt shipped in the font zip, a reverse image search, and the download history.

---

## 1. Font "Dragon Knight": author, distribution, licence, embedding

### Takeaway
At least three different fonts are called "Dragon Knight", and every free copy found is **personal use only / non-commercial**. A mod that earns money through Patreon or Discord would need a paid commercial licence from the actual designer, with embedding (app/game) rights included explicitly. Using the free copy commercially carries a stated penalty for one of the candidates.

### Cited Findings
- **Candidate A, by StringLabs Creative Studio (FontSpace, created 27 Sep 2021, updated 13 Jan 2022).** Listed as "Freeware, Non-Commercial". The notice says the font is "ONLY for PERSONAL USE" and "NO COMMERCIAL USE ALLOWED!" Personal use excludes ads, promotions, video/YouTube and product packaging. Unauthorised commercial use "may incur a custom license fee or 100 times the desktop license price", and licences bought after the use are not accepted. Commercial licences are sold at https://stringlabscreative.com/dragon-knight, and stringlabscreative@gmail.com handles custom/corporate licences. — [FontSpace: Dragon Knight (StringLabs)](https://www.fontspace.com/dragon-knight-font-f73120)
- StringLabs' "Dragon Knight" is also sold on MyFonts. — [MyFonts collection](https://www.myfonts.com/collections/dragon-knight-font-stringlabs-creative-studio)
- **Candidate B, by Maknastudio (FontSpace, created 28 Apr 2026, updated 29 Apr 2026).** Listed as "Freeware, Non-Commercial" and "ONLY FOR PERSONAL USE". Promotional and commercial use need a licence, and corporate use needs a Corporate License. Buy at https://maknastudio.com/product/dragon-knight/. — [FontSpace: Dragon Knight (Maknastudio)](https://www.fontspace.com/dragon-knight-font-f162441)
- **Candidate C, attributed to Virgiawan Listanto (aggregators).** Cufonfonts shows the licence text "ONLY FOR PERSONAL USE… NO PROMOTIONAL & NO COMMERCIAL USE ALLOWED" and warns that the text is auto-extracted from the font file and may be incomplete. — [Cufonfonts](https://www.cufonfonts.com/font/dragon-knight-2); [font.download](https://font.download/font/dragon-knight)
- Befonts also lists a "Dragon Knight" font. — [Befonts](https://befonts.com/dragon-knight-font-2.html)
- No dafont.com or 1001fonts.com listing for "Dragon Knight" came up in search. — (search result set; no URL to cite)
- None of the FontSpace pages mentions **embedding** in software or games specifically. — [FontSpace A](https://www.fontspace.com/dragon-knight-font-f73120); [FontSpace B](https://www.fontspace.com/dragon-knight-font-f162441)

### Inferences
- A free mod with a Patreon or Discord paywall in front of features almost certainly counts as "commercial" under these licences. Even a mod that is fully free could arguably count as "promotional" if a Patreon is attached.
- Shipping the .ttf/.otf inside the mod is redistribution, which personal-use licences do not allow. The commercial licence bought must state **app/game embedding** rights. Many indie foundries sell "desktop" and "app/game" licences separately.
- Lowest-risk option: render the title as a **static image/logo** using a properly licensed font, so no font file is shipped. A commercial licence is still needed, but a desktop licence may be enough for a raster logo; check the terms.

### Gaps
- Which of the three fonts the developer actually has is unknown. Check the font's name table: the copyright and designer fields.
- Prices and the exact embedding terms on stringlabscreative.com and maknastudio.com were not fetched.

---

## 2. Font "Chinese Takeaway": author, distribution, licence, embedding; "chop suey" controversy; OFL alternatives

### Takeaway
At least two FontSpace fonts share the name, both **personal-use only** with paid commercial licences. The style is a "wonton"/"chop suey" mimicry face. Its use is widely contested as an ethnic stereotype, and in 2021 it caused public backlash for World Archery. Using it for menu text adds reputational risk for little benefit. SIL OFL fonts are a safer choice.

### Cited Findings — licence and author
- **Candidate A, by Jonathan S. Harris (FontSpace, created 11 Nov 2012, updated 14 Nov 2024).** Listed as "Freeware, Non-Commercial", for personal use only. Commercial use requires buying a licence at https://jshcreates.com/product/chinese-takeaway-font/. Embedding is not mentioned. — [FontSpace: Chinese Takeaway (J. S. Harris)](https://fontspace.com/chinese-takeaway-font-f15185)
- **Candidate B, by Imam Fathoni (FontSpace, created 28 Aug 2026, updated 22 Nov 2026).** A "Demo" font, "for PERSONAL USE ONLY!" The full version and commercial licence are at flatfont.gumroad.com/l/ChineseTakeaway, contact imamfathoni0@gmail.com. — [FontSpace: Chinese Takeaway (Imam Fathoni)](https://www.fontspace.com/chinese-takeaway-font-f168428)
- Aggregator listings conflict. One licence block credits Jakob Fischer (pizzadude.dk), but the uploader is a different user, so the credit may be a copy-paste error. Another listing calls it a "demo font for personal use only". — [Cufonfonts](https://www.cufonfonts.com/font/chinese-takeaway); [Cufonfonts (2)](https://www.cufonfonts.com/font/chinese-takeaway-2); [font.download](https://font.download/font/chinese-takeaway); [Befonts](https://befonts.com/chinese-takeaway-font.html)

### Cited Findings — "wonton" / "chop suey" font controversy
- Wikipedia describes wonton fonts as mimicry typefaces that evoke East Asian (especially Chinese) style. They are criticised when paired with caricatures tied to "Yellow Peril" imagery, and Asian Americans' reactions range from amusement to finding them offensive or racist. — [Wikipedia: Wonton font](https://en.wikipedia.org/wiki/Wonton_font)
- A 2021 CNN Style article reports critics who call chop suey typefaces racist, "particularly when deployed by non-Asian creators". It cites historical uses such as Texaco wartime posters with buck-toothed caricatures. — [CNN Style](https://amp.cnn.com/cnn/style/article/chop-suey-fonts-hyphenated)
- Historian Paul Shaw and others note the style was not created by Chinese migrants. It developed in the US as shorthand for "Asianness". — [Bunk History](https://www.bunkhistory.org/resources/karate-wonton-chow-fun-the-end-of-chop-suey-fonts); [Typeroom](https://www.typeroom.eu/can-a-font-in-itself-truly-be-racist-cnn-and-more-report-on-chop-suey-fonts)
- In 2021, World Archery was accused of racism for using a chop-suey font in videos about South Korean archers. The federation denied racist intent. — [Yahoo News](https://news.yahoo.com/world-archery-accused-racism-using-164831974.html)
- Views are divided. Some commentators called the CNN piece overreach. — [Gil Asakawa, Nikkei View](https://nikkeiview.com/2021/09/16/is-the-wonton-font-a-racial-stereotype/); [St. Olaf "Can a Font be Racist?"](https://pages.stolaf.edu/americanmusic/2021/10/25/can-a-font-be-racist/)

### Inferences — OFL alternatives (not checked one by one in this session; confirm the licence on each Google Fonts page, which lists "Open Font License")
- Google Fonts serves its catalogue mostly under the **SIL Open Font License 1.1**. OFL allows commercial use and embedding/bundling in software, provided the font is not sold on its own and Reserved Font Names are respected if the font is modified. Licence text: https://openfontlicense.org/
- Candidate replacements suited to Kenshi's look (Kenshi is a post-apocalyptic world with a samurai/wuxia flavour, so the menu font does not need to look "Chinese"):
  - Title / display: Cinzel (https://fonts.google.com/specimen/Cinzel), Uncial Antiqua (https://fonts.google.com/specimen/Uncial+Antiqua), Pirata One (https://fonts.google.com/specimen/Pirata+One), MedievalSharp (https://fonts.google.com/specimen/MedievalSharp).
  - East-Asian brush feel without the faux-Latin caricature: Ma Shan Zheng (https://fonts.google.com/specimen/Ma+Shan+Zheng), Zhi Mang Xing (https://fonts.google.com/specimen/Zhi+Mang+Xing), Yuji Syuku / Yuji Boku (https://fonts.google.com/specimen/Yuji+Syuku). These are real CJK calligraphy fonts. Their Latin glyphs may be limited, so test them.
  - Readable menu text: Noto Serif (https://fonts.google.com/noto/specimen/Noto+Serif), Cormorant (https://fonts.google.com/specimen/Cormorant), Barlow Condensed (https://fonts.google.com/specimen/Barlow+Condensed).
- Ship the OFL.txt licence file with any bundled OFL font.

### Gaps
- Which "Chinese Takeaway" file the developer has is unknown.
- The OFL status of each suggested font comes from general knowledge of Google Fonts and was not fetched page by page.

---

## 3. 5518 Studios Kenshi artwork: ownership, fan-mod use, attribution

### Takeaway
5518 Studios is an LA concept-art and outsourcing studio that did **Kenshi 2 concept art for Lo-Fi Games**. Commissioned outsourcing work is normally owned or exclusively licensed by the client (Lo-Fi), and 5518 keeps at most portfolio-display rights, but the actual contract is not public. Either way, **no one has licensed the images to modders**. Attribution alone does not make the use lawful. Using them in a monetised mod needs written permission from Lo-Fi Games, and ideally from 5518 as well.

### Cited Findings
- A Lo-Fi Games community update ("November community update") said one shared visual was made "following on from concept art by 5518 Studios", giving a glimpse of Kenshi 2's intended look. The same update says Lo-Fi was bringing in freelance artists for Kenshi 2. The primary page could not be fetched (HTTP 429), so this is quoted from the search-result snippet. — [Steam news mirror](https://gamepatchnote.vercel.app/games/831/news/november-community-update-1339); [Kenshi Steam news hub](https://steamcommunity.com/app/233860/allnews/)
- Kotaku described 5518 as a new Los Angeles studio doing concept and partnership work in video games, and pointed readers to its own site and ArtStation. — [Kotaku](https://kotaku.com/nice-digs-bruce-wayne-1790696289)
- Kenshi 2 concept art was published by Lo-Fi around 2019–2020, for example "The Floodlands" and a gate design. — [Automaton](https://automaton-media.com/articles/newsjp/20200930-138466/); [Kenshi Fandom: Kenshi 2 Gate](https://kenshi.fandom.com/wiki/File:Kenshi_2_Gate)
- Lo-Fi's website ToS limits its site materials to "personal, non-commercial transitory viewing only" and forbids copying them or using them "for any commercial purpose". — [Lo-Fi Games Terms of Service](https://lofigames.com/terms-of-service/)

### Inferences
- The file name "5518-studios-kenshi-N.jpg" suggests the images came from 5518's portfolio or ArtStation, or from a site that re-hosts them. A portfolio post is display, not a licence.
- If the images are **Kenshi 2** concept art, they show an unreleased product of Lo-Fi's. Using them in a Kenshi 1 multiplayer mod could also suggest an official tie-in.
- Recommended: email Lo-Fi Games, plus 5518 for courtesy and to confirm who holds the rights, asking for written permission and the credit line they want. Otherwise use the mod team's own screenshots of Kenshi, or commission original art.

### Gaps
- The 5518 Studios ArtStation and portfolio pages were not found or fetched in this session. Which pieces are Kenshi-related, and any "all rights belong to Lo-Fi Games" notes on them, remain unconfirmed.
- The 5518–Lo-Fi contract terms (work-for-hire or licence) are not public.

---

## 4. "6779330.jpg": Freepik or Vecteezy free-licence terms

### Takeaway
Both platforms' free licences **require attribution** and **forbid redistributing the file**. Vecteezy's Free licence forbids "products for resale" and defines merchandise to include video games/software. Freepik (whose legal pages now redirect to "Magnific") forbids use as the *main element* of resold electronic items, explicitly naming apps and videogames. Bundling the raw image in a mod's files is a grey area under both. The safe route is a paid licence, or identifying the image first.

### Cited Findings
- The ID could not be matched. A bare numeric file name like "6779330.jpg" is the default download name on both Freepik and Vecteezy, but it could also come from other sites. This is an inference; no source.
- **Freepik → Magnific.** On 2026-12-10, https://www.freepik.com/legal/terms-of-use returned **301 → https://www.magnific.com/legal/terms-of-use**. The operator is named "Magnific AI, S.L.U." (Málaga), and the header is dated "November 2026". — [Magnific Terms of Use](https://www.magnific.com/legal/terms-of-use)
  - Free use is "conditioned upon any use by the User being duly attributed to the Website/Company". Using content without attribution requires a Premium, Plus or Pro subscription. (§8.1)
  - Content may not be used "in printed or electronic items" for resale where it is the main element. The examples include apps, NFTs and videogames. (§8.1)
  - Content may not be used in any trademark/logo, except in narrow cases. Content may not be redistributed, resold, sublicensed, or put "in a database, archive or in any other media/stock product". (§8.1)
- **Vecteezy Free License.** "Attribution is required". Without attribution you must upgrade to Pro Standard. — [Vecteezy Licensing Agreement](https://www.vecteezy.com/licensing-agreement)
  - Free: "Content may not be used on products for resale". "Merchandise Use" covers items for resale, including video games and software sold to others. — [Vecteezy Licensing Agreement](https://www.vecteezy.com/licensing-agreement)
  - "You may not sublicense, resell, share, transfer, or otherwise redistribute the Content… not even for free". No use "as a trademark, service mark, logo or trade dress". — [Vecteezy Licensing Agreement](https://www.vecteezy.com/licensing-agreement)
  - Pro Standard drops attribution and allows resale of up to 1,000 units. Pro Business allows unlimited resale. — [Vecteezy Licensing Agreement](https://www.vecteezy.com/licensing-agreement)

### Inferences
- A free mod with paywalled features is arguably not "a product for resale" if the image is just a background inside a free download. But shipping the JPG inside the mod's files hands the file to every user, which fits poorly with "no redistribution, not even for free". A Pro/Premium licence removes most of the doubt. Converting the image into an engine texture does not change the legal analysis.
- If the free licence is kept, show a visible credit, for example in a credits screen or on the download page, in the format each site specifies, such as "Image by <author> on Freepik" or "<author> / Vecteezy". Do not use the image in the logo or title.

### Gaps
- The image was not identified. Reverse-search https://www.freepik.com/…_6779330.htm-style URLs or the Vecteezy ID, or use TinEye / Google Lens.
- The exact Freepik/Magnific attribution format was not fetched.

---

## 5. Lo-Fi Games policy on Kenshi trademarks, logos, art; registration; naming; Patreon risk

### Takeaway
**"KENSHI" is a registered US trademark of Lo-Fi Games Ltd** (Reg. No. 6,383,057, Class 9, game software). No public fan-content or mod-monetisation policy from Lo-Fi was found. Lo-Fi ships the official FCS mod editor and tolerates a large free mod scene. "Kenshi: Art Of War Online" looks like an official Lo-Fi title or a sequel. "Art Of War Online — a mod for Kenshi" (descriptive use plus a non-affiliation disclaimer) is the defensible form. Patreon monetisation without Lo-Fi's permission is the biggest risk factor.

### Cited Findings
- KENSHI, US Serial 79296454, Registration 6383057, owner Lo-Fi Games Ltd. Filed 3 Aug 2020 (a Madrid-protocol "79" series), registered 15 Jun 2021, Class 9 downloadable computer game programs. Shown as live per USPTO data last updated 7 Jan 2026. This is a third-party aggregator; confirm on USPTO TSDR. — [Markinton: KENSHI 79296454](https://markinton.com/trademark/kenshi-79296454)
- Other KENSHI filings exist that do not appear to be Lo-Fi's: an abandoned Canadian application for toys/clothing (2211883) and UK journal entries for bags/leather and for game software, with owners not identified in the results. — [CIPO 2211883](https://ised-isde.canada.ca/cipo/trademark-search/pdf/2211883?lang=eng); [UKIPO TMJ 2026/020](https://www.ipo.gov.uk/t-tmj/tm-journals/2026-020/UK00004376244.html)
- Lo-Fi's website has no mod, fan-content or EULA page. Its footer reads "Copyright Lo-Fi Games Ltd." The ToS says materials are "protected by applicable copyright and trademark law" and forbids commercial use of site materials. — [lofigames.com](https://lofigames.com/); [Lo-Fi ToS](https://lofigames.com/terms-of-service/)
- Lo-Fi distributes the FCS (Forgotten Construction Set), the official editor, so players can mod. This comes from a fan site. — [pindrop.gg](https://pindrop.gg/kenshi/mods)
- Existing Kenshi multiplayer projects describe themselves as "not affiliated with Lo-Fi Games". KenshiCoop calls itself a non-commercial fan project. — [KenshiCoop](https://github.com/nhoral/KenshiCoop); [Kenshi-Online (The404Studios)](https://github.zerozr99.workers.dev/The404Studios/Kenshi-Online)
- An unverified forum claim (itch.io, citing a Reddit thread that could not be opened) says Lo-Fi's terms bar paywalling mods but allow Patreon/Ko-fi tips. **Treat as unconfirmed.** — [itch.io post](https://itch.io/post/11867616)
- Platform rules: Nexus Mods allows Patreon/Ko-fi donation links but bans them, along with links to Discords where monetisation is discussed, for anyone **monetising** mods (for example by paywalling). — [Nexus Mods: Donation guidelines](https://www.nexusmods.com/news/14698)
- For comparison, other publishers' EULAs often forbid selling mods or require mods to be free. — [WSGR on mods](https://www.wsgr.com/en/insights/are-gaming-companies-maddened-by-mods-or-embracing-them.html); [MCV/UK legal view on mods](https://mcvuk.com/?p=216762)

### Inferences
- **Naming:** "Kenshi: Art Of War Online" uses the mark as the *title prefix*, the way publishers name official spin-offs. That risks confusion about origin or sponsorship. Prefer "Art Of War Online — a multiplayer mod for Kenshi" or "Art Of War Online (Kenshi mod)": plain text for "Kenshi", no Kenshi logo, and a disclaimer such as "Not affiliated with or endorsed by Lo-Fi Games. Kenshi is a trademark of Lo-Fi Games Ltd. Requires a legitimate copy of Kenshi." Referring to a product by name to describe compatibility is the classic nominative or descriptive use. That is lower risk, but it is a defence, not a licence.
- **Patreon/Discord gating:** Tips for development are the norm and generally tolerated. Paywalling *features* of a mod that runs on Lo-Fi's game and IP turns it into a commercial product built on their copyright and trademark. Without a written OK from Lo-Fi, that invites a takedown or cease-and-desist, and it can break Steam Workshop or Nexus rules. A multiplayer client that hooks or patches the game executable adds a copyright and possibly a ToS/EULA layer, which this research did not cover.
- **Recommended action:** email Lo-Fi Games (for example via the official Kenshi Discord or the lofigames.com contact) and describe the planned monetisation and the name. Get written permission covering name usage, use of Kenshi art and logo, and paid tiers. Until then, keep everything free and use only cosmetic or "supporter" perks that do not gate gameplay.
- "Art of War" by itself (Sun Tzu) is public domain as a phrase. Other games use it in their titles, so a trademark clearance search on "Art of War Online" is advisable.

### Gaps
- The Kenshi EULA text (Steam store EULA or in-game) was not found online. Whether it restricts commercial mods or reverse-engineering is unknown.
- USPTO TSDR, UKIPO and EUIPO were not queried directly. Whether Lo-Fi holds an EU/UK registration for KENSHI, given that the US registration came through the Madrid protocol and so likely rests on a UK or other base mark, is unconfirmed.
- No official Lo-Fi statement on fan art or logo use, or on Patreon, was found. The Reddit source for the "no paywall" claim was not accessible.
- No trademark search was done on "Art of War Online".
