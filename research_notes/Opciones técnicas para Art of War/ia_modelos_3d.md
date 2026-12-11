# AI services and models for high-resolution 3D game characters (prompt + reference image -> Kenshi-ready assets), as of December 2026

Research date: 2026-12-11. Scope note: about 19 tool calls. Prices are as shown on the cited pages on that date unless stated otherwise. I could not fetch some vendor pages (Tripo licence terms, CSM, Luma, Kaedim, Sudo AI). Those are listed under Gaps rather than filled in from memory.

## 1. Hosted services with text-to-3D / image-to-3D APIs

### Takeaway
Meshy and Tripo are the two most complete API-first options for a solo developer. Both offer image-to-3D, PBR textures, retopology/remesh, auto-rigging and segmentation-style tools at roughly $0.10 to $0.50 per operation. Rodin (Hyper3D) is strongest on photoreal characters, but it sells API access only on a $120/month Business plan, or per call at about $0.40 through resellers. Meshy's paid plans give full ownership of outputs; its free plan outputs are CC BY 4.0, so a free mod would have to credit Meshy.

### Cited Findings

**Meshy (API: docs.meshy.ai)**
- The API requires a Pro plan or higher. Requests are paid from the plan's monthly credits, and extra credit packs are available. The API pricing page gives no dollar value per credit. — [Meshy API pricing](https://docs.meshy.ai/en/api/pricing)
- Image-to-3D / text-to-3D credit costs for meshy-7.5 (latest), meshy-7.1 and meshy-6: mesh only 20 credits; with 2K or 4K textures 30; with 8K textures 35. The cheaper meshy-6-lite / t2 / t2.5 models cost 5 / 15 / 15 / 20. Multi-image-to-3D costs the same. — [Meshy API pricing](https://docs.meshy.ai/en/api/pricing)
- Add-ons: "Ultra" geometry (2K/4K) costs +5 credits (not on meshy-6 or the lite models). A low-poly output (`add_low_poly: true`) costs +10 credits and works on meshy-7.5 only. Remesh is 5, UV Unwrap 5, Retexture 10 (2K/4K) or 15 (8K), Model Edit 20, Convert 1. — [Meshy API pricing](https://docs.meshy.ai/en/api/pricing)
- Rigging costs 5 credits per request and Rigging Check 1. Animation is 3 credits per action (up to 10 per request). Text-to-Motion is 3 or 10, Video-to-Motion 5 per second. — [Meshy API pricing](https://docs.meshy.ai/en/api/pricing)
- Model lifecycle: meshy-7 retires as a 3D generation model on 2026-12-31 but stays available as a texture model. `lowpoly` retired 2026-10-30. Quadruped rigging was added on 2026-11-18 (changelog, per search summary). — [Meshy API pricing](https://docs.meshy.ai/en/api/pricing); [Meshy changelog](https://docs.meshy.ai/api/changelog)
- The pricing page gives no polycount figures. Texture resolutions are 2K, 4K and 8K. — [Meshy API pricing](https://docs.meshy.ai/en/api/pricing)
- Licence: free-plan outputs are CC BY 4.0, so commercial use is allowed with the credit line "Model created with Meshy – CC BY 4.0 License". Paid-plan users own their outputs and need no attribution. Models made while on a paid plan keep those rights after a downgrade. — [Meshy help: commercial use](https://help.meshy.ai/en/articles/9992001-can-i-use-my-generated-assets-for-commercial-projects); [Meshy help: ownership](https://help.meshy.ai/en/articles/10137554-what-is-the-ownership-of-the-generated-models); [Meshy pricing](https://meshy.ai/pricing)
- The Meshy Terms of Service page I found was last updated 2026-03-07, but I could not read the ownership clause itself. — [Meshy ToS](https://www.meshy.ai/cs/terms-of-use)

**Tripo (API: developers.tripo3d.ai)**
- The official developer page prices API usage in USD (no effective date shown; footer "© 2023 - 2026"):
  - Text-to-3D: $0.10–0.20.
  - Image-to-3D: $0.20–0.30. Multiview-to-3D: $0.20–0.30.
  - Texture: $0.10–0.30. Retopology: $0.10–0.40. Format convert: $0.05–0.10.
  - Segmentation & Completion: $0.30–0.50.
  - Auto Rig: $0.25. Rig Check: free. Animation Retarget: $0.10 per animation, with 100+ preset motions.
  - Image generation: $0.05–0.10; image-to-multiview: $0.10.
  — [Tripo developers](https://developers.tripo3d.ai/)
- Current models listed:
  - Tripo H3.5, for visual accuracy, up to 2 million polygons.
  - Tripo P2.0, "native quad topology built for games and real-time pipelines".
  - AI Texture, "true 8K quality".
  - Segmentation V2, part segmentation.
  - Example model ID: "v3.5-20261108".
  — [Tripo developers](https://developers.tripo3d.ai/)
- Outputs: GLB, FBX, OBJ, USDZ. Text-to-3D includes "full PBR materials" (API flags `texture`, `pbr`, `texture_quality: "detailed"`). — [Tripo developers](https://developers.tripo3d.ai/)
- Subscription tiers per a third-party summary: Free, Pro $19.9/mo, Max $89.9/mo, Team $109.9/mo. A Japanese article (Jan 2026) says Pro gives 3,000 credits/month. Credit-dollar values conflict between aggregators ($0.01 vs $0.0179). — [cgworld.jp](https://cgworld.jp/flashnews/01-202601-TripoStudio.html); [cut.pro](https://cut.pro/en/models/tripo-segment); [xpay.sh](https://www.xpay.sh/agent-ready-index/tripo-ai/)
- A Tripo blog post gives credit prices of 25 for auto-rig and 40 for segmentation. This conflicts with cut.pro's 2 credits for segmentation. — [Tripo blog](https://www.tripo3d.ai/blog/what-3d-model-generation-api-can-convert-images-or-text-into); [cut.pro](https://cut.pro/en/models/tripo-segment)

**Rodin / Hyper3D (Deemos)**
- Official plans:
  - Free: $0.
  - Creator: $30/mo ($24/mo yearly). About 60 models. "Unlimited export and any use". Includes Smart Low-Poly, multi-image-to-3D, "baked normals from high-poly", HD textures, and more polycount options.
  - Business: $120/mo ($96/mo yearly). About 416 models. Full API access at 120 or 240 RPM. Adds "High-Poly Quads" and a ChatAvatar commercial licence.
  - Enterprise: custom.
  - Direct credits cost $1.5 each. Billing is pay-by-result: you preview before credits are spent.
  — [Hyper3D pricing](https://hyper3d.ai/pricing?lang=en)
- Per-call reseller prices:
  - Rodin Gen-2 on Runware: from $0.40 per generation.
  - fal.ai: $0.40.
  - Krea: Rodin 2.5 at $0.40 per request.
  - WaveSpeed: Rodin v2 image-to-3D at about $0.31.
  — [Runware](https://runware.ai/docs/models/hyper3d-rodin-gen-2/schema.json); [fal.ai](https://fal.ai/models/fal-ai/hyper3d/rodin/llms.txt); [Krea](https://www.krea.ai/docs/api-reference/3d/rodin-v25.md); [WaveSpeed](https://wavespeed.ai/es/models/hyper3d/rodin-v2/image-to-3d)
- A third-party guide says Rodin's free tier includes commercial rights, but its 10 credits may not cover one high-density Gen-2 download. This is unverified against official terms. — [costbench](https://www.costbench.com/software/ai-3d-generation/rodin-hyper3d/)
- The official pricing page does not mention rigging or segmentation. — [Hyper3D pricing](https://hyper3d.ai/pricing?lang=en)

**Comparative opinions (2026, mostly blogs and vendor pages; low reliability)**
- Roundups rank Tripo "best for game developers" for game-ready topology and auto-rigging, and Rodin best for photorealism and human characters. Meshy wins on iteration speed, Blender/Unity plugins and rigging/animation. Hunyuan3D is "the best free" option. — [Medium roundup 2026](https://medium.com/ideas-with-wings/best-ai-3d-model-generators-in-2026-tripo-ai-vs-meshy-rodin-kaedim-and-more-7eea7b05eb11); [IndieHackers test of 9 tools](https://www.indiehackers.com/post/best-ai-3d-model-generator-in-2026-i-tested-9-of-the-best-and-here-is-what-i-found-70ecab1a0a); [Krea blog](https://www.krea.ai/blog/best-ai-3d-model-generators-2026); [Meshy vs Rodin (vendor page)](https://www.meshy.ai/compare/meshy-vs-rodin)
- A vendor-adjacent head-to-head reports Meshy 6 beating Rodin Gen-2.5 on single-view textured input about 84% of the time, while Rodin won on untextured multi-view. Treat this as biased. — [Meshy vs Rodin](https://www.meshy.ai/compare/meshy-vs-rodin)

### Inferences
- Cost per Three Kingdoms character (one image-to-3D with PBR, one retopology/low-poly pass, one auto-rig) is about $0.55–0.95 on Tripo, using its official USD list. On Meshy it is about 45–50 credits; the dollar figure depends on the Pro plan's credit allowance, which the API page does not state. Either way, iterating on dozens of characters costs tens of dollars, not hundreds.
- Vendor auto-rigging produces the vendor's own humanoid skeleton, not Kenshi's. Its value for Kenshi is limited to giving a T-pose mesh with plausible weights that can be re-targeted. The final weights must still be transferred from Kenshi's body mesh (see section 3).
- For a free, redistributed mod, use a paid Meshy plan or a Tripo/Rodin paid plan whose terms are confirmed. A Meshy free plan also works if the mod credits Meshy as CC BY 4.0 requires.

### Gaps
- No primary sources fetched for CSM (csm.ai), Luma (Genie), Kaedim, Sudo AI or Hitem3D: availability, API status and prices in 2026 are unknown from this session. One roundup lists Kaedim alongside Tripo, Meshy and Rodin, but I did not verify its pricing or terms. — [Medium](https://medium.com/ideas-with-wings/best-ai-3d-model-generators-in-2026-tripo-ai-vs-meshy-rodin-kaedim-and-more-7eea7b05eb11)
- Tripo's Terms of Service (commercial use and redistribution, free vs paid tier) were not readable. The developers page links to them but does not summarise them.
- Typical output polycounts and texture-map sets (normal, metallic/roughness, AO) for Meshy and Rodin were not stated on the pages read.
- Which skeleton the Meshy and Tripo auto-riggers produce (bone names, count) was not documented on the pages read.

## 2. Open-weight models for self-hosting

### Takeaway
Two open-weight options lead in 2026. TRELLIS.2 (Microsoft, MIT licence, 4B parameters, PBR output) needs at least 24 GB VRAM on Linux. Hunyuan3D 2.0/2.1 (Tencent) runs in 6 GB for shape and 16 GB for shape plus texture, but its community licence excludes the EU, UK and South Korea. Neither is practical on the developer's GPU-less 8-core server. Renting a GPU costs about $0.34/h (RTX 4090, community cloud) to $1.2–2.7/h (A100/H100) on RunPod.

### Cited Findings
- **TRELLIS.2-4B (Microsoft)**:
  - Licence: MIT, though some bundled renderers (nvdiffrast, nvdiffrec) carry their own licences.
  - Architecture: a 4B-parameter flow-matching transformer on "O-Voxel" sparse voxels.
  - Materials: full PBR, including transparency and translucency. It can also texture an existing input mesh.
  - Output: GLB, with optional WebP textures.
  - Requirements: NVIDIA GPU with at least 24 GB (verified on A100/H100), Linux only, CUDA 12.4 recommended.
  - Voxel resolution: 512³ to 1536³. Time on H100: about 3 s at 512³, 17 s at 1024³, 60 s at 1536³.
  - Paper: arXiv 2512.14692 (Dec 2025). The project page calls it "purely a research project".
  — [HF model card](https://huggingface.co/microsoft/TRELLIS.2-4B/blob/main/README.md); [project page](https://microsoft.github.io/TRELLIS.2); [HF trellis.2-4b](https://huggingface.co/microsoft/trellis.2-4b)
- A third-party desktop repack of TRELLIS.2 bundles a DINOv3 encoder under Meta's DINOv3 licence, which has trade-control and anti-reverse-engineering clauses. This applies to that bundle, not the official release. — [TRELLIS.2-stableprojectorz](https://github.com/IgorAherne/TRELLIS.2-stableprojectorz)
- A community GGUF quantisation of TRELLIS.2 exists, which may lower VRAM needs. Its VRAM figures are unverified. — [HF GGUF](https://huggingface.co/ChrisColeTech/TRELLIS.2-4B-GGUF)
- **Hunyuan3D 2.0**:
  - Licence: Tencent Hunyuan 3D 2.0 Community License. Its "Territory" is worldwide excluding the EU, UK and South Korea; use outside the Territory is not licensed.
  - VRAM: 6 GB for shape generation, 16 GB for shape plus texture. A `--low_vram_mode` flag exists.
  — [HF LICENSE](https://huggingface.co/tencent/Hunyuan3D-2/blob/main/LICENSE); [GitHub README](https://github.com/Tencent/Hunyuan3D-2)
- **Hunyuan3D 2.1** (June 2025):
  - Release: weights, training/inference code and data pipelines.
  - PBR: albedo, metallic and roughness maps via multi-view diffusion.
  - Licence: custom "tencent-hunyuan-community". The HF card is gated with `extra_gated_eu_disallowed: true`.
  — [HF Hunyuan3D-2.1](https://huggingface.co/tencent/Hunyuan3D-2.1); [arXiv 2506.15442](https://arxiv.org/abs/2506.15442)
- **Hunyuan3D 2.5**: technical report June 2025 (arXiv 2506.16504). I found no open-weight licence or VRAM data. — [arXiv](https://arxiv.org/abs/2506.16504)
- **Hunyuan3D-Omni** (Sept 2025) builds on 2.1. Besides an image, it accepts point clouds, voxels, bounding boxes and **skeletal pose priors** as conditions. — [arXiv 2509.21245](https://arxiv.org/html/2509.21245v1)
- **Hunyuan3D-Part** (Oct 2025) has two components: P3-SAM for part segmentation and X-Part for part generation. The public release is a "light" version; the full version is on Hunyuan3D-Studio. It is described as open under a proprietary licence. — [GitHub mirror](https://github.com/JDScript/Hunyuan3D-Part); [cgworld.jp](https://cgworld.jp/flashnews/01-202510-Hunyuan3D-Part.html)
- A secondary source says the newer Tencent "Hy3D 3.6" model is not open source. — [i-scoop](https://www.i-scoop.eu/tencent-hy3d-3-6/)
- **RunPod GPU prices** (Dec 2026 snapshot; RunPod's own pages conflict, so check live):
  - Community Cloud: RTX 4090 about $0.34/h; A100 PCIe $1.19/h; A100 SXM $1.39/h; H100 PCIe $1.99/h; H100 SXM $2.69/h.
  - Secure Cloud: RTX 4090 $0.69–0.89/h; A100 SXM $2.19/h; H100 SXM $2.99–4.39/h.
  - Billing is per second.
  — [RunPod pricing](https://www.runpod.io/pricing); [RunPod RTX 4090](https://www.runpod.io/gpu-models/rtx-4090); [RunPod GPU instance pricing](https://www.runpod.io/gpu-instance/pricing)

### Inferences
- CPU-only inference of TRELLIS.2 or Hunyuan3D texture stages is not realistic. Both depend on CUDA-compiled renderers (nvdiffrast) and need 16–24 GB VRAM. The 15 GB RAM, GPU-less server should only orchestrate API calls or remote GPU jobs.
- A 24 GB RTX 4090 at about $0.34/h meets TRELLIS.2's stated minimum. Even at minutes per asset plus setup time, an evening of generation costs a few dollars. Cost is no reason to prefer hosted APIs; setup effort and output quality are.
- Hunyuan3D's territorial exclusion matters if the developer or the mod's distribution is in the EU or UK. The licence states use outside the Territory is not licensed. Whether a player downloading a mod counts as "use" is a legal question; the safe reading is to avoid Hunyuan weights for EU/UK-based work. TRELLIS.2 (MIT) has no such restriction.
- Hunyuan3D-Omni's skeletal-pose conditioning could in principle force the generated character into Kenshi's bind pose, which would simplify weight transfer. This is untested.

### Gaps
- TripoSR, TripoSG, Stable Fast 3D (Stability AI Community licence) and InstantMesh: no current sources fetched in this session for VRAM, licence or quality. Tripo's developer page links TripoSR as open source but does not state its licence. These are 2024-era models and possibly outdated next to TRELLIS.2 and Hunyuan 2.1.
- No Vast.ai prices collected.
- No independent benchmark of TRELLIS.2 vs Hunyuan3D 2.1 on humanoid characters found.

## 3. Pipeline from generated GLB to a Kenshi character

### Takeaway
The proven Kenshi workflow does not rig from scratch. You import Kenshi's vanilla male or female body mesh and skeleton into Blender, fit the new garment or character mesh over it, and transfer or merge weights from the body (maximum 3 bone weights per vertex). You then export with the Kenshi OGRE plugin and test in-game. The tooling has two hard constraints: it requires Blender, and it may require Windows. This makes a local laptop or a Windows machine necessary for the final step.

### Cited Findings
- Kenshi_IO_Continued (now at Codeberg; the GitHub repo just points there):
  - Described as "A fork of the Official Kenshi Blender IO addon".
  - Officially supports Blender 3.6 and works on 3.3+.
  - Imports and exports meshes. Meshes with a skeleton can be exported to Scythe (a Kenshi tool). Multi-animation export is fixed.
  - Box and non-convex mesh colliders work. Sphere, capsule and convex colliders are still problematic.
  - Exports only the 3 highest weights per vertex, "because Kenshi supports only 3", and re-normalises weights by default.
  - Last commit 2024-08-21, with no tagged releases. **Flag: older than 2025; possibly outdated or unmaintained.**
  — [Codeberg Kenshi_IO_Continued](https://codeberg.org/Kindrad/Kenshi_IO_Continued); [GitHub redirect](https://github.com/Kindrad/Kenshi_IO_Continued)
- The lucius64 Kenshi IO docs:
  - Blender versions: **2.79 to 5.3, Windows only**.
  - Features: mesh and skeleton import/export, animation fixes, and XML collider import/export.
  - Fixes for vertex-colour alpha, smooth shading and non-ASCII names.
  - The docs compare against the "official version 0.9.0".
  — [Kenshi IO docs](https://lucius64.github.io/kenshi_io_blender/); [Option descriptions](https://lucius64.github.io/kenshi_io_blender/Option_description.html)
- The two sources conflict on supported Blender versions (3.3–3.6 vs 2.79–5.3). They appear to describe different forks/builds. A Kenshi Wiki page notes that missing weights usually mean the wrong Blender/plugin version, and gives Blender 4.0 as correct as of 11/2024. — [Codeberg](https://codeberg.org/Kindrad/Kenshi_IO_Continued); [lucius64](https://lucius64.github.io/kenshi_io_blender/); [kenshi.wiki robotic limbs](https://kenshi.wiki/w/Imports:How_to_make_custom_robotic_limbs)
- Kenshi Wiki armour workflow (via search snippets; the page returned 404 when fetched directly):
  1. Import the vanilla male or female mesh with its skeleton from the character folder.
  2. Duplicate it and split off (P) a copy as the garment base, so it keeps the correct weights. Hide the original to check for clipping.
  3. Add new pieces and either paint their weights or merge their vertices into the base so they inherit weights.
  4. Import with the skeleton selected and "use selected skeleton" ticked.
  5. Test with a custom start that has only the new armour: walk, run and sit, then iterate.
  — [kenshi.wiki armour mesh](https://www.kenshi.wiki/w/Imports:How_to_make_custom_armour_mesh)
- Steam community advice: modders typically copy an existing armour piece or the character mesh as a base. Joining clothing to the body carries weights over. Older threads point to the lofigames forum for the official OGRE plugin. — [Steam discussion](https://steamcommunity.com/app/233860/discussions/3/3314107199318270995); [Nexus mod 290](https://nexusmods.com/kenshi/mods/290?tab=posts); [Nexus article 36](https://www.nexusmods.com/kenshi/articles/36)

### Inferences
- Recommended pipeline:
  1. Generate a high-poly textured character on the API (front/back reference images, A-pose or T-pose requested), or on TRELLIS.2 on a rented GPU.
  2. Get a low-poly or quad version (Meshy `add_low_poly` / Remesh, Tripo P2.0 / Retopology, Rodin Smart Low-Poly).
  3. In Blender, bake normal and albedo maps from high to low.
  4. Align the low-poly mesh to Kenshi's body in its bind pose. Use Data Transfer or weight-proximity transfer from the vanilla body, cap at 3 influences, and split into Kenshi slots.
  5. Export via the Kenshi IO addon. Set up the item in FCS.
- The vendor rig is mostly redundant here, because weights come from Kenshi's body. Vendor auto-rigging is mainly useful for previews.
- The addon may be Windows-only, and the server has no Blender. The Blender/export step should run on the developer's laptop (Blender itself runs on Linux; check whether the IO addon does) or on a Windows machine. The server can still automate generation, download and the API calls.
- Kenshi's art style is relatively low-poly with modest textures. 8K PBR outputs will need downscaling and conversion to Kenshi's material setup (diffuse/normal DDS, per community practice). The PBR metallic/roughness maps probably will not map one-to-one.

### Gaps
- **No source found for Kenshi polygon/triangle budgets** for characters or armour. Inspecting vanilla meshes with the importer would give real numbers.
- I did not verify Kenshi's texture format and material/shader expectations (DDS formats, normal-map conventions, which maps the character shader uses).
- I could not confirm whether the Kenshi IO addon truly fails on Linux (it may depend on a Windows binary, such as an OgreXMLConverter-type tool) or only lacks testing there.
- No documented headless/CLI use of the addon was found. Automating export on the server would need Blender installed in user space, which the server rules do not forbid but which is not present.

## 4. Splitting generation into body parts / armour slots

### Takeaway
Segmentation tools exist: Tripo Segmentation V2 / "Segmentation & Completion" ($0.30–0.50 via API) and Tencent's Hunyuan3D-Part (P3-SAM + X-Part, light open release). A practical alternative is to generate the full character and cut it into Kenshi slots (head/helmet, shirt, chest armour, legs/pants, boots, gloves) by hand in Blender over the Kenshi body. Generating each slot separately as its own prompt is less reliable for fit.

### Cited Findings
- Tripo API offers "Segmentation & Completion" at $0.30–0.50 per task. Segmentation V2 is described as part segmentation for editing. — [Tripo developers](https://developers.tripo3d.ai/)
- Hunyuan3D-Part: P3-SAM (part segmentation) and X-Part (part generation/completion) are released as a light open version, with the full version on Hunyuan3D-Studio. The licence is reported as proprietary-open. ComfyUI lists a hosted Hunyuan-3D-Part API with "License: closed". — [GitHub](https://github.com/JDScript/Hunyuan3D-Part); [cgworld.jp](https://cgworld.jp/flashnews/01-202510-Hunyuan3D-Part.html); [Comfy docs](https://docs.comfy.org/catalog/models/tencent/hunyuan-3d-part)
- Kenshi armour is built by splitting pieces off the base body mesh, so each slot is a separate mesh weighted to the same skeleton. — [kenshi.wiki](https://www.kenshi.wiki/w/Imports:How_to_make_custom_armour_mesh)

### Inferences
- Segmentation "completion" fills the hidden surfaces under a separated part, such as the torso under a cuirass. This is what makes slot separation usable. Without it, removing a helmet leaves a hole in the head.
- Three Kingdoms armour (lamellar cuirass, helmet with plume, skirt plates) maps naturally onto Kenshi's helmet / body armour / leg slots. For best fit, generate the full outfit once from a reference image, segment it, and then refit each slot over the vanilla body.

### Gaps
- No Meshy segmentation API was found among its listed endpoints. Its 3D-print "Auto Split" (10 credits) is a printing feature and may not suit armour slots. — [Meshy API pricing](https://docs.meshy.ai/en/api/pricing)
- No hands-on reports found of segmentation quality on armoured humanoids.

## 5. Pitfalls: topology, manifoldness, baked lighting, licensing and likeness

### Takeaway
The main technical risks are messy triangulated topology, non-manifold or self-intersecting geometry, and textures with baked-in lighting from the reference image, all of which need cleanup. On the legal side, the risks are each service's output licence (attribution on free tiers), restrictive open-weight licences (Hunyuan territory), and rights in reference images and likenesses.

### Cited Findings
- Vendors now sell quad and retopology passes as separate products: Tripo P2.0 "native quad topology" and Retopology ($0.10–0.40); Meshy Remesh (5 credits) and low-poly (+10); Rodin "High-Poly Quads" (Business) and Smart Low-Poly (Creator). This implies the default outputs are not game-ready topology. — [Tripo developers](https://developers.tripo3d.ai/); [Meshy API pricing](https://docs.meshy.ai/en/api/pricing); [Hyper3D pricing](https://hyper3d.ai/pricing?lang=en)
- Roundups note that no 2026 comparison directly tested retopology quality on game characters. — [IndieHackers](https://www.indiehackers.com/post/best-ai-3d-model-generator-in-2026-i-tested-9-of-the-best-and-here-is-what-i-found-70ecab1a0a); [Medium](https://medium.com/ideas-with-wings/best-ai-3d-model-generators-in-2026-tripo-ai-vs-meshy-rodin-kaedim-and-more-7eea7b05eb11)
- Hunyuan3D 2.1 explicitly targets "production-ready PBR" by generating albedo separately from metallic/roughness. Separating material from lighting is a known problem of earlier image-to-3D texturing. — [arXiv 2506.15442](https://arxiv.org/abs/2506.15442)
- Kenshi limits each vertex to 3 bone influences, so meshes weighted to 4+ bones will deform differently after export. The importer also has version-specific bugs (missing weights on the wrong Blender version, the "-0.000000" export bug fixed in Aug 2024). — [Codeberg](https://codeberg.org/Kindrad/Kenshi_IO_Continued); [kenshi.wiki](https://kenshi.wiki/w/Imports:How_to_make_custom_robotic_limbs)
- Licensing:
  - Meshy free tier is CC BY 4.0 (attribution required); paid tiers give full ownership. — [Meshy help](https://help.meshy.ai/en/articles/9992001-can-i-use-my-generated-assets-for-commercial-projects)
  - Hunyuan3D 2.0/2.1 exclude the EU, UK and South Korea. — [HF LICENSE](https://huggingface.co/tencent/Hunyuan3D-2/blob/main/LICENSE)
  - TRELLIS.2 is MIT. — [HF](https://huggingface.co/microsoft/TRELLIS.2-4B/blob/main/README.md)
  - Meshy's ToS advises checking current terms before use in regulated or high-risk contexts (per search summary); terms change over time. — [Meshy ToS](https://www.meshy.ai/cs/terms-of-use)

### Inferences
- Common cleanup steps for every generated mesh: merge-by-distance, remove interior and floating fragments, fix non-manifold edges, recalculate normals, and decimate or retopo to budget. Then check that the UVs survive the low-poly pass, which Meshy and Tripo sell separately as UV Unwrap and Retopology.
- Baked lighting: ask the generator for evenly lit, front-facing reference images (or generate them with the service's own text-to-image or multiview step). Use services that output separate albedo, or delight textures manually. Otherwise characters look wrong under Kenshi's day/night lighting.
- Reference-image IP: for Three Kingdoms characters, use original or AI-generated concept images, public-domain historical art, or your own drawings. Do not feed in art from Koei Tecmo's Dynasty Warriors or Romance of the Three Kingdoms, or film stills. Their character designs and actor likenesses are protected even though the historical figures are not. The service's output licence does not cleanse infringing input.
- Redistribution in a free Kenshi mod is compatible with Meshy paid-plan terms and with CC BY 4.0 if credited. For Tripo and Rodin, confirm the paid-plan ToS before release.

### Gaps
- No primary source fetched on how Tripo, Rodin or Meshy treat uploaded reference images (training use, IP warranties, indemnity).
- No measured data on non-manifold rates or polycounts of default outputs per service.
- No sources on Kenshi/Lo-Fi Games' rules on AI-generated assets in Steam Workshop or Nexus mods.
