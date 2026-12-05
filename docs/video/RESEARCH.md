# Borrow the permissive stack, measure the rest

Lumina can build almost every part of a calm, offline trip-film editor from shippable parts, meaning Apache, MIT or BSD code, or Apple's own frameworks. Most of those parts already run on Apple silicon:

- **Log to Rec.709:** colour-science curves plus an ACES 2.0 display transform.
- **Whole-clip masks:** EdgeTAM / SAM 2.1.
- **Object removal:** optical-flow warping plus LaMa.
- **Sound:** Beat This!, libebur128, SpeechAnalyzer and FluidAudio.
- **Search:** SigLIP 2 / PE-Core embeddings plus a Qwen3-VL or Qwen3.5 verifier.
- **Quality and stabilisation:** Apple Vision.
- **Planner:** a Qwen3.5-4B LoRA trained on Tinker.

The main risk is licensing. In several areas the best-measured model is non-commercial and cannot ship: ProPainter, DOVER, madmom, MatAnyone, MobileCLIP, xLAM-2, SkyAR. The second gap is data. No public dataset matches the product: there is no log-to-graded video set with a licence, no blown-sky video set, and no trip-film editing-decision set. The owner's T7 clips and finished `.fcpxml` timelines therefore have to serve as ground truth, with public benchmarks used only for comparison.

On agents, the evidence favours an assistive design. The planner emits intent, and native code executes and validates it: Cassette-Editor passed 92/93 trials against 48/93 for a plain-tools baseline. Autonomous cut agents resolve only 26.8 % of real tasks and claim success on 95.5 % of the ones they fail. One deadline matters now: **Tinker retires Qwen3-8B, GPT-OSS-20B and the Qwen3.5 Base models on 14 Dec 2026, ten days from today.**

> **Time-critical: Tinker retirements on 14 Dec 2026.** These Tinker models retire on that date:
> - Qwen3-8B
> - GPT-OSS-20B
> - every Qwen3.5-*-Base model
>
> All Llama models and Qwen3-4B-Instruct-2507 already retired on 12 Jun 2026. The smallest trainable model left is **Qwen3.5-4B**, at $0.737 per million training tokens, $1.005 per million sampling tokens, with 64K context. Qwen3.5-9B costs $1.463 per million to train ([Tinker models & pricing](https://tinker-docs.thinkingmachines.ai/tinker/models/models_and_pricing/index.md)). Do three things before 14 Dec:
> 1. Download any adapter trained on a retiring base with `weights.download(tinker://…/sampler_weights/final)`, then turn it into a PEFT adapter with `build_lora_adapter` ([Tinker PEFT export](https://tinker-docs.thinkingmachines.ai/cookbook/deployment/lora-adapter/index.md)).
> 2. Point every new planner run at Qwen3.5-4B.
> 3. Confirm Qwen3.5-4B's official LICENSE. Only third parties state Apache-2.0 so far ([Modal](https://modal.com/library/qwen/qwen3-5-4b)).
>
> Tinker documents export to PEFT, vLLM and SGLang, but **not to MLX or llama.cpp** ([merge guide](https://tinker-docs.thinkingmachines.ai/cookbook/deployment/export-hf/index.md)). Test merge → `mlx_lm.convert` → LM Studio on a Qwen3.5 checkpoint, which has a vision-language architecture, before relying on it.

Licence key used below. **SHIP** means permissive code and weights. **SHIP?** means custom terms or unverified weights, so read them before shipping. **NC** means non-commercial or research-only. **GPL** means copyleft. **NONE** means no licence file, so all rights are reserved. "Apple-silicon" names the route that exists today: an Apple framework, an official or community Core ML package, an MLX port, or a native port of a formula.

## 1. Log → Rec.709: every curve except D-Log M is published, and Apple gives no converter

The colour work needs maths more than models. Most curves are published by the vendor:

- **Apple Log:** Apple's white paper defines it, and colour-science implements it (a quadratic toe and log highlights, R₀ = −0.05641088 … δ = 0.69336945) ([colour Apple Log](https://colour.readthedocs.io/en/latest/_modules/colour/models/rgb/transfer_functions/apple_log_profile.html)).
- **Panasonic V-Log / V-Gamut:** published with primaries and an 18 % grey at ≈ 0.4233 ([Panasonic V-Log PDF](https://resource.holdan.co.uk/Panasonic/specs/Panasonic_VARICAM_V-Log_V-Gamut.pdf)).
- **Fujifilm F-Log2 C:** equations and CLF IDTs, with the IDTs dated 2026-04 ([Fujifilm technical data](https://www.fujifilm-x.com/en-gb/support/download/technical-data/)).
- **Sony S-Log3 / S-Gamut3.Cine:** documented, with an official s709 LUT as the "camera look" reference ([Sony s709 white paper](https://www.sony.jp/ls-camera/knowledge/pdf/S709-white-paper-180524.pdf)).
- **DJI D-Log M:** the one gap. DJI publishes D-Log but no D-Log M curve or matrix ([Zhihu review](https://www.zhihu.com/tardis/jm/art/2051749242562142740)).

Apple confirmed that no public API converts Apple Log. `kCVImageBufferLogTransferFunctionKey` only tags a buffer as "Apple Log or Apple Log 2", so Lumina must build the transform from the white paper ([Apple forums 853370](https://developer.apple.com/forums/thread/853370)). The Apple Log 2 curve itself was not found.

For display rendering, the only well-engineered transform that is also permissively licensed is **ACES 2.0's output transform**. OCIO 2.4.2 finalised it as fixed-function ops, and OCIO 2.5 ships built-in ACES 2.0 configs that need no LUT files ([OCIO 2.5](https://opencolorio.readthedocs.io/en/latest/releases/ocio_2_5.html)). OpenDRT is GPL-3.0 ([repo](https://github.com/jedypod/open-display-transform)).

For shot matching, the best result is Filmlight's SMPTE 2026 study. It gives **one RGB balance plus one black offset per shot**, chosen from face, object and mood cues, and reaches about 70 % of colorist quality about 20 % faster. No code was released ([SMPTE MIJ](https://journal.smpte.org/periodicals/SMPTE%20Motion%20Imaging%20Journal/135/1/10/)). That output is a set of slider positions, which fits Lumina's discreet-AI rule.

Learned grading is mostly research code. **No commercially usable log-to-graded video dataset exists.** LumiGrade (100+ multi-camera log clips with expert grades) has no download or licence posted ([LumiVideo](https://arxiv.org/html/2604.02409v1)). Samsung's adaCG has 1,564 frames annotated with explicit grading parameters, but no licence ([repo](https://github.com/SamsungLabs/adaptive-color-grading)).

| Item | What it gives | Numbers | Licence | Apple-silicon |
|---|---|---|---|---|
| colour-science | Reference curves and gamuts for S-Log3, Apple Log, V-Log, F-Log/F-Log2 | Closed-form constants | SHIP (BSD-3, not re-verified) | Port to LookMath / LookKernels; Python oracle |
| OCIO 2.5 + ACES 2.0 | One shared DRT, gamut compression | Fixed-function ops; GPU gamut compression slower than LUT | SHIP (ACES Apache-2.0 [repo](https://github.com/aces-aswf/aces); OCIO BSD-3, unverified) | Bake IDT + DRT into a 33³/65³ Metal 3D texture per body |
| Vendor 709 LUTs (Sony s709, Apple, DJI) | "Looks like the camera" targets | n/a | No redistribution licence: fit to them, don't bundle | n/a |
| Filmlight perceptual shot match | Per-shot WB/RGB balance + black offset | ~70 % colorist quality, ~20 % faster | Paper only | Re-implement |
| colour-checker-detection | Chart detection for cross-body calibration | ColorChecker Classic 24 only | Package BSD-3; **YOLO script AGPL**; weights CC-BY-4.0 ([docs](https://colour-checker-detection.readthedocs.io/)) | Use the OpenCV segmentation path or a Vision rectangle detector |
| AdaInt (CVPR 2022) | Small CNN predicting weights over basis LUTs | <1 M params (inferred) | SHIP (Apache-2.0, [repo](https://github.com/imcharlesy/AdaInt)) | Trivial Core ML |
| Video Color Grading via LUT generation (ICCV 2025) | Reference frame → diffusion → LUT, flicker-free | 8-GPU training; no speed figures | Unreadable LICENSE ([repo](https://github.com/jsshin98/VideoColorGrading)) | None; idea only |
| adaCG (Samsung, 2026) | Grading parameters as labels | 1,564 frames / 782 shots | No licence: eval only | HF subset |

**Sliders worker.** Use colour-science as the oracle for every curve and port the closed forms into the three copies (Swift, Metal, numpy), holding them to 1e-6 on ramps. Read `kCVImageBufferLogTransferFunctionKey` to tell Apple Log from Apple Log 2. Then:

- **Shared display transform:** use ACES 2.0 or the existing `hueClamp` curve as one display transform for all bodies. Fit each body's base to that vendor's 709 LUT on synthetic cubes, the way the Stills profile was fitted to Lightroom.
- **D-Log M:** measure it from a chart or ramp, or by inverting DJI's 709 LUT, and label it provisional.
- **Later learned per-shot balance:** use Filmlight's target (WB + black offset + exposure), with Reinhard/MKL baselines, and possibly an AdaInt-style Core ML net that predicts slider values rather than free LUTs.
- **LumiGrade:** ask its authors for a release and licence.

## 2. Blown skies: most "clipped" log skies are clipped by the LUT, not the file

The most useful sky finding needs no model. In S-Log3, middle grey sits at code 420 and 90 % white at 598 ([Sony S-Log3 summary](https://wikis.utexas.edu/download/attachments/148027475/Sony_Gamut_S-Log3.pdf?api=v2)). The camera's output tops out around 94 IRE ([wolfcrow](https://wolfcrow.com/how-to-expose-s-log3/)). Anything below that ceiling still holds real sky colour that a Rec.709 LUT throws away. **A scene-linear highlight roll-off before the display transform recovers that blue without inventing anything, so it needs no "fill" label.**

Below that, the method depends on how much of the pixel is clipped:

- **One or two channels clipped:** darktable's "inpaint opposed" and "segmentation based" modes rebuild colour from the ratios of neighbouring unclipped pixels and keep the surviving channel's brightness ([darktable manual](https://docs.darktable.org/usermanual/development/en/module-reference/processing-modules/highlight-reconstruction/)). darktable is GPL-3.0, so use the ideas only.
- **All three channels clipped:** fill with a smooth fitted sky model (a positional gradient or an analytic sky) whose parameters are smoothed over the shot. This invents no texture and is labelled "fill". No paper doing this for video was found, so this is an open niche.

Diffusion HDR methods such as LEDiff (CVPR 2025) explicitly "hallucinate details in clipped regions" ([LEDiff](https://openaccess.thecvf.com/content/CVPR2025/papers/Wang_LEDiff_Latent_Exposure_Diffusion_for_HDR_Generation_CVPR_2025_paper.pdf)), and per-frame methods flicker ([arXiv 2605.14703](https://arxiv.org/abs/2605.14703)). The product rule forbids that.

Sky masks have to come from propagation. **No public video sky-segmentation benchmark exists**, and Apple Vision has no semantic sky mask. Vision has classification labels, person, foreground and saliency masks, and WWDC26's per-image `GenerateIterativeSegmentationRequest` ([WWDC26 237](https://developer.apple.com/videos/play/wwdc2026/237)).

For haze, the dark-channel prior fails on sky by construction and is patented (US 8,340,461) ([USPTO](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8340461)). Lumina's own fitted `dhz` stage is the stronger prior. Mask it down inside the sky alpha, which also addresses the haze leak the owner saw.

| Item | What it gives | Numbers | Licence | Apple-silicon |
|---|---|---|---|---|
| Sky Optimization (Google, CVPRW 2020) | Low-res sky segmentation + weighted guided-filter upsampling; soft mattes | ~10k ADE20K-derived mattes; <0.5 s/image on mobile | SHIP (Apache-2.0; images under ADE20K terms) ([repo](https://github.com/google/sky-optimization)) | Recipe; guided filter in Metal |
| SAM 2 / Cutie / XMem | Propagate a keyframe sky seed through the shot | See §3 | SHIP (Apache-2.0 / MIT) | See §3 |
| Video Depth Anything; Depth Anything 3; Depth Pro | Far-depth prior for sky | "Consistent depth for super-long videos" | SHIP (Apache-2.0; Apple sample licence) ([VDA](https://github.com/DepthAnything/Video-Depth-Anything), [Depth Pro](https://github.com/apple/ml-depth-pro)) | Conversion unmeasured |
| BiRefNet | High-resolution soft edges per image (trees against sky) | n/a | SHIP (MIT, [repo](https://github.com/ZhengPeng7/BiRefNet)) | Conversion unmeasured |
| HDRCNN / ExpandNet | Luminance-only extrapolation for SDR sources inside the true-clip mask | n/a | SHIP (BSD-3 / BSD-3-Clear, no patent grant) ([hdrcnn](https://github.com/gabrieleilertsen/hdrcnn), [ExpandNet](https://github.com/dmarnerides/hdr-expandnet)) | Small CNNs; Core ML unverified |
| HDRTVNet | SDR → HDR10 global mapping | n/a | SHIP (MIT, [repo](https://github.com/chxy95/HDRTVNet)) | Not a sky tool |
| DehazeFormer; MAP-Net (video); DVD | Learned dehaze candidates | Trained on synthetic or driving haze | SHIP (MIT / MIT / Apache-2.0) ([DehazeFormer](https://github.com/IDKiro/DehazeFormer), [MAP-Net](https://github.com/jiaqixuac/MAP-Net), [DVD](https://github.com/fanjunkai1/DVD)) | LiteRT port of DehazeFormer exists ([HF](https://huggingface.co/litert-community/DehazeFormer-MCT-LiteRT)) |
| SAM 3 text prompt "sky" | Concept segmentation | See §3 | SHIP? (custom SAM License) | MLX / Core ML ports, heavy |

**Sky worker.** Order the work by how real the pixels are:

1. Roll off the log or HLG headroom before the display LUT.
2. Apply `dhz` on the unclipped scene only.
3. Run an independent reimplementation of opposed-channel reconstruction in partly clipped areas, on a per-channel clip mask dilated by 1–2 chroma samples.
4. Fill the fully clipped core with a labelled smooth sky model, parameters smoothed over 1–2 s.

For the mask, seed keyframes with the existing Vision classifier gate, the classical finder and optionally Video Depth Anything. Propagate with EdgeTAM / SAM 2 / Cutie, then refine edges with a guided filter as in Sky Optimization. Measure clip levels for Apple Log, F-Log, D-Log M and HLG on the T7 fixtures, because none was found published.

## 3. Whole-clip masks: EdgeTAM on every Mac, SAM 2.1 to refine, SAM 3 only after a licence read

The SAM 2 family is the accuracy reference, and its small members are the only shippable trackers with Apple-silicon ports.

**EdgeTAM (Apache-2.0)** is the on-device model:

- J&F 87.7 on DAVIS17 and 71.7 on SA-V test.
- **16 FPS on an iPhone 15 Pro Max, 22× faster than SAM 2.**
- An official Core ML export script and an MLX port ([EdgeTAM](https://github.com/facebookresearch/EdgeTAM); [mlx-community/EdgeTAM-fp16](https://huggingface.co/mlx-community/EdgeTAM-fp16)).
- A community four-package video conversion manages the memory bank in Swift and recommends `.cpuAndGPU` over the Neural Engine ([EdgeTAM-CoreML-Video](https://huggingface.co/AhmadYarAI/EdgeTAM-CoreML-Video)).

**Trap:** Apple's official `coreml-sam2.1` packages hold only the image encoder, prompt encoder and mask decoder. **They have no memory model, so on their own they are per-frame click-to-mask, not a tracker** ([apple/coreml-sam2.1-large](https://huggingface.co/apple/coreml-sam2.1-large/tree/main)).

**SAM 3** gains +6 J&F on SA-V test and +9 on LVOSv2 over SAM 2.1-L. The costs:

- 848 M parameters.
- About 2 s per frame for the backbone on a 16 GB Mac; Neural Engine compilation fails ([sdkv2/sam3.1-coreml](https://huggingface.co/sdkv2/sam3.1-coreml)).
- A custom licence that Meta can terminate or modify, and that has to ship with the app ([SAM 3 LICENSE](https://huggingface.co/facebook/sam3/blob/main/LICENSE)).

Correction is the same mechanism in all of them. SAM 2 keeps prompted frames in a memory set separate from the rolling queue of 6 recent frames. A click on a later frame becomes a permanent conditioning memory and propagates from there. This reaches better accuracy with **about 3× fewer interactions** than prior approaches ([SAM 2 paper](https://arxiv.org/html/2408.00714v1)).

| Model | Params | J&F (DAVIS17 / SA-V test / other) | Speed | Licence | Apple-silicon |
|---|---|---|---|---|---|
| EdgeTAM | n/a | 87.7 / 71.7 / MOSE 70.0 (poster lists lower: 86.2 / 67.1) | 16 FPS iPhone 15 Pro Max | SHIP (Apache-2.0) | Official Core ML export; MLX fp16 |
| SAM 2.1 tiny / small / base+ / large | 38.9 / 46 / 80.8 / 224.4 M | SA-V test 76.5 / 76.6 / 78.2 / 79.5 ([README](https://github.com/facebookresearch/sam2)) | 91 / 85 / 64 / 40 FPS on A100; ~1 FPS iPhone (tiny) | SHIP (Apache-2.0; SA-V CC BY 4.0) | Apple Core ML is image-only; `mlx-sam` does video ([PyPI](https://pypi.org/project/mlx-sam/0.2.0/)) |
| EfficientTAM | n/a | SA-V test 74.5 vs SAM 2's 74.7 | ~2× SAM 2; iPhone claims conflict (10–28 FPS) | SHIP (Apache-2.0, [repo](https://github.com/yformer/EfficientTAM)) | No port found; last pushed Jan 2025 |
| SAM 3 / 3.1 | 848 M | DAVIS17 92.2, SA-V test 84.4, LVOSv2 88.5, MOSEv2 60.3 ([paper](https://arxiv.org/html/2511.16719v2)) | ~0.8–2.4 s/frame backbone on Mac | SHIP? (custom, terminable) | `mlx-community/sam3-8bit` 1.04 GB ([HF](https://huggingface.co/mlx-community/sam3-8bit/blob/main/README.md)); Core ML community port |
| Cutie-base+ / XMem | n/a | SA-V test 62.8 / 62.3 ([EdgeTAM table](https://github.com/facebookresearch/EdgeTAM)) | 57 / 61 FPS on A100 | SHIP (MIT) | Conversion needed |
| Vision `GenerateIterativeSegmentationRequest` | Downloaded on demand | No numbers published | Per image only | Apple framework | Built in (OS 27 cycle, macOS availability unconfirmed) |

**Masks-heal worker.**

- **Default mask:** use EdgeTAM as the one-click whole-clip mask on every Mac, M1 8 GB included. Use the four-package Core ML split with a Swift memory bank (1 conditioning memory, 6 recent frames, 16 object pointers).
- **Refine tier:** use SAM 2.1-small or base+ on 16 GB+ Macs. Export `memory_attention` + `memory_encoder` yourself, or prototype with `mlx-sam`.
- **First and corrective masks:** make them with Vision's iterative request when available, and feed the result to the tracker as a mask prompt.
- **What to persist:** clicks per object, not memories, in line with the "look string is the only state" rule.
- **Corrections:** re-propagate both ways from the corrected frame, and show the frame with the lowest predicted IoU as "next to fix".
- **Gate:** J&F on DAVIS17 val + SA-V val, plus ms per frame on M1 8 GB and M4 Max, in `Tools/masklab`.

## 4. Object removal: the best removers are non-commercial; flow + LaMa is the clean route

Licensing decides this area. **ProPainter** is the best-measured classic method: DAVIS PSNR 34.47, 0.083 s/frame on a V100 ([paper](https://arxiv.org/html/2309.03897v1)). It is under the S-Lab non-commercial licence ([repo](https://github.com/sczhou/ProPainter)). **DiffuEraser** has Apache-2.0 code but needs ProPainter as its prior ([repo](https://github.com/lixiaowen-xw/DiffuEraser)). The rest are also blocked:

- **E2FGVI:** CC BY-NC.
- **MiniMax-Remover:** weights CC BY-NC 4.0.
- **VideoPainter:** academic only.

Recoverable pixels matter more than the model. An independent study found diffusion removers' advantage shrinks on pixels that nearby frames can supply ([arXiv 2611.01578](https://arxiv.org/pdf/2611.01578)). That is where flow propagation already works. The clean pipeline is:

1. Mask from EdgeTAM.
2. Dilate the mask.
3. Get background flow from Vision `VNGenerateOpticalFlowRequest`, or a homography.
4. Warp real pixels in from other frames.
5. LaMa-fill only what no frame ever shows, on one keyframe, then carry that fill along the flow.

For shadows and reflections, which flow leaves behind, **ROSE** (Apache-2.0, on Wan2.1) leads on ROSE-Bench at PSNR 31.12 ([SVOR comparison](https://arxiv.org/html/2603.09283v2)). It is a 1.3 B+ video diffusion model that has not been measured on Apple silicon.

| Method | DAVIS bgPSNR / ROSE-Bench PSNR / RORD-50 PSNR ([SVOR](https://arxiv.org/html/2603.09283v2)) | Cost | Licence | Apple-silicon |
|---|---|---|---|---|
| ProPainter | 36.12 / 25.14 / 29.54 | 0.083 s/frame V100; 7 GB fp16 at 720×480, 50 frames | **NC** (S-Lab; commercial contact in README) | None |
| DiffuEraser | 33.76 / 26.83 / 29.84 | 20 GB / 175 s for 250 frames at 960×540 on L20 | NC as shipped (ProPainter prior) | None |
| MiniMax-Remover | 30.00 / 26.30 / 28.85; best whole-hole LPIPS | 1.12 B, 6 steps | **NC** weights ([HF](https://huggingface.co/zibojia/minimax-remover)) | None |
| ROSE | 28.11 / 31.12 / 30.93 | Wan2.1 DiT | SHIP (Apache-2.0, [repo](https://github.com/Kunbyte-AI/ROSE); check weight terms) | Unmeasured; M3/M4 Max only |
| VACE (Wan2.1) | 27.06 / 22.71 / 19.21 | 1.3 B+ | SHIP (Apache-2.0, [repo](https://github.com/ali-vilab/VACE)) | Unmeasured |
| FGVC / FGT | YouTube-VOS PSNR 29.67 / 32.17 | 1.8 s/frame | SHIP (MIT) | Ideas; reimplement |
| LaMa (big-lama) | Single-image fill | ~187 MB Core ML at 800×800 | SHIP (Apache-2.0 code; Places365 data terms unresolved) ([repo](https://github.com/advimman/lama)) | Core ML ([LaMa-CoreML](https://huggingface.co/mlboydaisuke/LaMa-CoreML)); MLX ([LaMa-bf16](https://huggingface.co/mlx-community/LaMa-bf16)) |

**Masks-heal worker.** Ship the flow + LaMa pipeline as the default remover. Keep ROSE as an opt-in "remove with shadow" tier on M3/M4 Max once its memory and time are measured. If the owner wants the best classic remover, ask Dr. Shangchen Zhou for a ProPainter commercial licence. It is lighter than any diffusion remover and has the best DAVIS background preservation. Regress on YouTube-VOS + DAVIS with synthetic masks (PSNR / SSIM / E_warp) and on ROSE-Bench.

## 5. Sound: every stage has a permissive or Apple-native part, with two licence traps

**Sync.** The reference design is coarse landmark fingerprints, then fine GCC-PHAT, then a drift fit:

- Bryan, Smaragdis and Mysore group and align multi-camera recordings by landmark cross-correlation ([ICASSP 2012](https://ccrma.stanford.edu/~njb/research/icassp2012-multicamera.pdf)).
- Fingerprint offsets are limited by hop size, so a fine stage is needed ([EUSIPCO 2015](https://new.eurasip.org/Proceedings/Eusipco/Eusipco2015/papers/1570096423.pdf)).
- Drift estimation follows DXCP-PhaT / DWACD ([arXiv 2110.12820](https://arxiv.org/pdf/2110.12820)).
- audfprint and dejavu are MIT ([dejavu](https://github.com/worldveil/dejavu)). Panako is AGPL ([JOSS](https://joss.theoj.org/papers/10.21105/joss.04554)).
- At 30 ppm, a 10-minute take drifts 18 ms, so only long takes need drift correction.

**Beats.** **Beat This! (MIT code and weights)** is state of the art with no DBN step: GTZAN beat F1 89.1 and downbeat F1 78.3, Ballroom 97.5 / 95.3, Harmonix 95.8 / 90.7. The **2 M-parameter, 8 MB "small" model loses only 0.3 beat F1** ([paper](https://arxiv.org/html/2407.21658v1); [README](https://raw.githubusercontent.com/CPJKU/beat_this/main/README.md)). madmom's models are CC BY-NC-SA ([repo](https://github.com/CPJKU/madmom)).

**Music fitting.**
- `allin1` returns beats, downbeats and labelled sections in one pass. Its licence is reported as MIT through an Apple-silicon MPS fork, but is unconfirmed upstream ([all-in-one-mps](https://pypi.org/project/all-in-one-mps/)).
- Fitting music to a cut length is Wenner et al.'s length-constrained dynamic programming over segments ([Scalable Music 2013](https://la.disneyresearch.com/wp-content/uploads/Scalable-Music-Automatic-Music-Retargeting-and-Synthesis-Paper.pdf)).
- Cuts restricted to segment boundaries were most often imperceptible to listeners ([Plachouras & Miron](https://pdf.arxiv.org/pdf/2305.07347)).
- Watch three patents: Google's beat-snapped editing ([US8319086](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8319086)), a music-lengthening patent ([US9502017](https://patentimages.storage.googleapis.com/2b/a1/6d/1856defa4f4105/US9502017.pdf)) and Sony's remix sections ([US8492637](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8492637)).

**Transcription.** Apple **SpeechAnalyzer beat WhisperKit's Whisper Small on LibriSpeech** (2.12 / 4.56 % WER against 3.74 / 7.95 %) ([Gigazine](https://www.gigazine.net/gsc_news/en/20260714-apple-speech-analyzer-benchmark/)). **Parakeet TDT 0.6B v3 via FluidAudio** (Apache-2.0) runs about 110–150× real time on the Neural Engine ([FluidAudio](https://github.com/FluidInference/FluidAudio); [HF v3](https://huggingface.co/FluidInference/parakeet-tdt-0.6b-v3-coreml)).

**Separation.** HTDemucs code is MIT and reaches 9.00 dB SDR ([demucs](https://github.com/facebookresearch/demucs)). Its weights are unclear because the training set, MUSDB, is research-only ([HF card](https://huggingface.co/god-of-the-void/HTDemucs-afinado)).

| Stage | Pick | Numbers | Licence | Apple-silicon |
|---|---|---|---|---|
| Sync | Landmark fingerprint (audfprint/dejavu idea) + GCC-PHAT + two-window drift fit | No published accuracy for PluralEyes, Resolve or FCP | SHIP (MIT ideas; reimplement) | vDSP FFT, AVAudioConverter |
| Beats / downbeats | Beat This! small | GTZAN 88.8 / 77.2 | SHIP (MIT; README flags training-data rights) | Transformer, no recurrence; Core ML/MLX port needed (none found) |
| Structure | `allin1` or a vDSP self-similarity novelty curve | Harmonix-trained, 8 folds | SHIP? (MIT reported) | MPS fork |
| Retarget to length | Wenner DP over bar/phrase cuts | Imperceptible cuts (Plachouras) | Paper; patents to check | Native |
| Loudness | libebur128 (BS.1770-4: integrated, short-term, LRA, true peak) | n/a | SHIP (MIT, [repo](https://github.com/jiixyj/libebur128)) | Vendor the C or port onto vDSP biquads |
| Separation | HTDemucs | 9.00 dB SDR; MLX 34× real time on M4 Max ([blog](https://medium.com/@andradeolivier/i-ported-demucs-to-apple-silicon-it-separates-a-7-minute-song-in-12-seconds-6c4e5cffb5c3)) | SHIP? (code MIT, weights unclear) | MLX ([demucs-mlx](https://huggingface.co/mlx-community/demucs-mlx)); Core ML ([htdemucs-coreml](https://huggingface.co/jenila-ai/htdemucs-coreml)) |
| Speech-to-text | SpeechAnalyzer → Parakeet v3 → Whisper | WER above; Parakeet ~110–150× RT | Apple / SHIP (Apache-2.0; v2 CC-BY-4.0; Sortformer under NVIDIA Open Model License) / SHIP (MIT) | Built in ([WWDC25 277](https://developer.apple.com/videos/play/wwdc2025/277/)) / Core ML on Neural Engine / WhisperKit |
| Sound tags | SoundAnalysis `version1` | 300+ classes | Apple | Built in ([docs](https://developer.apple.com/documentation/soundanalysis/snclassifieridentifier.md)) |
| Sound search | LAION-CLAP / MS-CLAP | AudioCaps text→audio R@1 35.1 / 35.6 ([TP-CLAP](https://arxiv.org/html/2607.25085)); MS-CLAP ESC-50 93.9 % | SHIP? (repo CC0 / MIT; checkpoint tags conflict; training data mixed) ([LAION-CLAP](https://github.com/LAION-AI/CLAP), [MS-CLAP](https://github.com/microsoft/CLAP)) | Core ML conversion needed (~150 M params) |

**Sound-sync worker.** Build in this order: metadata-gated candidate pairs, vDSP landmarks, offset vote, GCC-PHAT ±50 ms refine, drift from windows at 10 % and 90 % of the overlap, and a confidence score. Leave low-confidence pairs unsynced. Validate on the Jiku Mobile Video Dataset's sample-accurate sync ground truth ([MMM 2015](https://unpaywall.org/10.1007%2F978-3-319-14442-9_8)) and on the owner's phone + Sony clips.

The same worker owns these pieces:
- Beat This! small, converted to Core ML.
- libebur128 at export: −14 LUFS / −1 dBTP by default, with an R128 −23 option. Check each platform's target in its own documentation first.
- SpeechAnalyzer first for word timings, with Parakeet v3 as the fast multilingual fallback and Whisper for Hindi and Telugu.
- Speech-timed ducking.
- SoundAnalysis tags at import.

Defer stem separation until the HTDemucs weights are cleared.

**Timeline worker.** Consume the beat grid. Snap cuts to downbeats or phrase starts within a few frames of their narrative position, never on every beat. Retarget music with the Wenner-style DP.

## 6. Auto-editing and search: Apple Vision plus Apache embeddings and VLMs; benchmark checkpoints are tainted

**Search embeddings.** A per-frame image-text encoder with query-weighted pooling comes within 2–3 R@1 of dedicated video encoders. **PE-Core L/14 reaches 50.3 MSR-VTT text→video, against VideoPrism-LvT-L's 50.1** ([PE-Core](https://huggingface.co/facebook/PE-Core-L14-336); [VideoPrism](https://github.com/google-deepmind/videoprism)). A query-scored weighted mean of frame vectors beats mean pooling on long video ([Hitchhiker's Guide](https://arxiv.org/pdf/2205.08508.pdf)). So Lumina's per-frame index also yields the moment's timestamp for free. **SigLIP 2 (Apache-2.0)** stays the shipped index ([arXiv 2502.14786](https://arxiv.org/abs/2502.14786)). PE-Core B/16 is the challenger: Apache-2.0, a 0.09 B vision tower, 47.6 MSR-VTT, but only 32 text tokens. MobileCLIP2 and FastVLM carry Apple's research-only `apple-amlr` licence ([MobileCLIP2-B](https://huggingface.co/apple/MobileCLIP2-B/blob/main/README.md); [FastVLM](https://huggingface.co/apple/FastVLM-0.5B)).

**Verifiers.** **Qwen3-VL-4B** is Apache-2.0 and grounds video with explicit text timestamps ([arXiv 2511.21631](https://arxiv.org/abs/2511.21631)). On a base M4 16 GB it runs **411 tok/s prefill and 37 tok/s generation at 3.6 GB peak** ([oMLX](https://omlx.ai/benchmarks/wzpmndv0)). At those rates verification costs about 0.5–2.5 s per candidate, so it can only re-rank after first paint. Challengers:

- **Qwen3.5 small:** 0.8–9 B, natively multimodal; the 9B is Apache-2.0 ([HF](https://huggingface.co/Qwen/Qwen3.5-9B)).
- **Gemma 4 E2B/E4B:** Apache-2.0 since 2026-04-02; video up to 60 s at 1 fps, audio up to 30 s ([HF](https://huggingface.co/google/gemma-4-E4B)).
- **SmolVLM2-2.2B:** Video-MME 52.1, 5.2 GB ([HF](https://huggingface.co/HuggingFaceTB/SmolVLM2-2.2B-Instruct)).

Apple Foundation Models gained image input at WWDC26, but it has no video input and no embedding API ([WWDC26 237](https://developer.apple.com/videos/play/wwdc2026/237/)).

**Moment retrieval.** DETR grounding heads have MIT code and reach 62–74 R1@0.5 on QVHighlights ([SG-DETR](https://arxiv.org/html/2410.01615)). **QVHighlights annotations are CC BY-NC-SA**, though ([moment_detr](https://github.com/jayleicn/moment_detr)), so the published checkpoints are not shippable. Zero-shot VLM grounding is weaker but clean:

- VideoMind-2B: 51.1 R1@0.5 on Charades-STA (BSD-3 code) ([VideoMind](https://arxiv.org/html/2503.13444)).
- Qwen2.5-VL-7B: 43.6 mIoU ([tech report](https://arxiv.org/html/2502.13923)).
- Ego4D-NLQ zero-shot sits at 3.7 R1@0.5, so **grounding in hours of continuous first-person footage is unsolved**. Search within clips the user shot.

**Quality, cuts and stabilisation.**
- **Quality:** the compact leaders DOVER (0.888 SRCC on LSVQ) and FAST-VQA, and Q-Align, are all S-Lab NC ([DOVER](https://github.com/VQAssessment/DOVER)). The shippable stack is Apple's `CalculateImageAestheticsScoresRequest` (macOS 15+, `overallScore` plus an `isUtility` flag for boring shots) ([Apple docs](https://developer.apple.com/documentation/vision/calculateimageaestheticsscoresrequest.md)), the Apache-2.0 LAION aesthetic MLP ([repo](https://github.com/christophschuhmann/improved-aesthetic-predictor)) and hand-built sharpness and shake signals.
- **Cut learning:** the best model on MovieCuts' 10 cut types reaches only 47.7 % mAP ([MovieCuts](https://arxiv.org/html/2109.05569v3)), so cut grammar should be rules.
- **Stabilisation:** on the NUS benchmark, online NNDVS (26 ms per 640×360 frame) matches offline DUT ([NNDVS](https://arxiv.org/html/2212.02073)). Neither is licensed for shipping, and Gyroflow is GPL-3.0 ([repo](https://github.com/gyroflow/gyroflow)).

| Item | What it gives | Numbers | Licence | Apple-silicon |
|---|---|---|---|---|
| SigLIP 2 base | Frame index (text→frame) | Lumina measured 4.5 ms image / 1.6 ms text on the Neural Engine (`Tools/vision-router/SHIPPING.md`) | SHIP (Apache-2.0) | Core ML fp16, Lumina's own conversion |
| PE-Core B/16 · L/14 | Challenger frame encoder | MSR-VTT T2V 47.6 · 50.3 | SHIP (Apache-2.0) | No Core ML port found |
| VideoPrism-LvT · InternVideo2-CLIP-1B | True video-text encoders | LvT-B t2v 50.1 | SHIP? (Apache code, CC-BY "other materials") · SHIP? (gated Apache tag) | JAX only · none |
| Qwen3-VL-4B / Qwen3.5-4B / Gemma 4 E4B / SmolVLM2 | Verify, describe, "when in this clip" | 411 / 37 tok/s on M4 (Qwen3-VL-4B) | SHIP (Apache-2.0; Qwen3.5 2B/4B to verify) | MLX via mlx-vlm (MIT, [repo](https://github.com/Blaizzy/mlx-vlm)) |
| VideoMind-2B | Zero-shot temporal grounding | Charades R1@0.5 51.1; QVH 75.4 fine-tuned | SHIP? (BSD-3 code on Qwen2-VL; check training data) | MLX-able base |
| Apple aesthetics request | Per-frame appeal + `isUtility` | No published correlation with VQA sets | Apple | Built in |
| Vision registration (`VNTranslational`/`VNHomographicImageRegistrationRequest`) | Camera path → stabilisation + shake score | Report NUS crop / distortion / stability | Apple | Built in ([docs](https://developer.apple.com/documentation/vision/vnhomographicimageregistrationrequest)) |
| MovieCuts taxonomy | Cut vocabulary (cut on action, J/L cuts, cutaway) | Best model 47.7 mAP | Code MIT; movie clips' rights unclear | Rules only |

**Engine worker.**

- **Shared analysis pass:** one pass per clip at import, at `.utility` QoS, cached like `SetsMasks`. It produces SigLIP embeddings at 1 fps, aesthetics at 1 fps, translational motion at 10–15 fps, Laplacian variance at 2–5 fps and audio RMS.
- **Stabilisation:** Vision registration → cumulative path → L1 or Gaussian smoothing under a ≤10 % crop budget → Core Image warp. A probe reports the NUS trio (cropping, distortion, stability).
- **Shake score:** RMS of the path minus the path smoothed with σ ≈ 0.5 s.

**Film-now worker.**

- **Shot scoring:** a weighted sum of Apple aesthetics (median and max, `isUtility` demoted), shake, sharpness, Vision faces and saliency, audio peaks and the prompt-similarity curve.
- **Trimming:** cut each shot to its steady window plus its peak, 2–6 s.
- **Cut grammar:** hard-coded rules. Hard cuts on downbeats or motion peaks, J-cuts at scene or day changes, an occasional cross-dissolve for time passing.
- **Oracle:** keep DOVER-Mobile (9.86 M parameters, 1.4 s per video on CPU) as an NC offline yardstick only.
- **Pacing:** learn it later from the owner's own `.fcpxml` timelines, the only clean source of real editing decisions.

**Ask-eval worker.**

- **Stage 1:** SigLIP 2 frame vectors, scored with query-weighted max/softmax per shot. Text 1.6 ms + dot products keeps ⏎→results within 150 ms.
- **Stage 2:** progressive Qwen3-VL-4B re-ranking of the top 10–20 shots after first paint. Benchmark Qwen3.5-4B and Gemma 4 E4B as drop-ins. Use a 2B model, or turn verification off, on M1 8 GB.
- **Audio:** a separate CLAP index for sound asks.
- **Foundation Models:** an optional describer only, pinned on-device.

## 7. Agentic editing: the planner emits intent, code executes, a validator repairs

Systems with measured wins are assistive. **Cassette-Editor** shares one timeline, one action language and one undo history between human and agent edits. A deterministic state executor works out ripple consequences, and a validation rulebook returns localised diagnostics for one repair turn. Results:

- **92/93 trials passed, against 48/93 for a plain-tools baseline.**
- Removing the executor dropped dependent edits from 230/232 to 199/232.
- **Removing validation and repair dropped near-boundary cases from 46/48 to 10/48** ([arXiv 2610.37690](https://arxiv.org/abs/2610.37690)).

DirectGPT turned selections into prompt context and was **~50 % faster, with 50 % fewer and 72 % shorter prompts** ([arXiv 2310.03691](https://arxiv.org/html/2310.03691v2)). ExpressEdit split requests into when / where / what references and collected 176 edit commands from 10 editors as its taxonomy seed ([arXiv 2403.17693](https://arxiv.org/abs/2403.17693)).

Autonomous cut agents are weak and over-confident:

- **Timeline-Bench:** the best agent resolved 15 of 56 real tasks (26.8 %). **93 % of runs claimed success, including 95.5 % of failing edits** ([arXiv 2609.35143](https://arxiv.org/abs/2609.35143v1)).
- **AVCodeEdit:** top models follow about 83 % of instructions but preserve only about 58 % of what they were told to keep ([arXiv 2611.41298](https://arxiv.org/html/2611.41298)).

**Constrain only the final program.** Grammar masking is cheap: XGrammar masks cost under 40 µs per token ([arXiv 2411.15100](https://arxiv.org/html/2411.15100v3)), and throughput drops only 1.05–1.27× ([arXiv 2611.10845](https://arxiv.org/pdf/2611.10845)). Format constraints imposed in the prompt are what cost accuracy ([arXiv 2610.35328](https://arxiv.org/pdf/2610.35328)). On Qwen3-4B, xgrammar cut exact match about 4 points ([STAGE](https://arxiv.org/pdf/2606.20072)). LM Studio applies JSON schemas through Outlines on MLX ([LM Studio docs](https://lmstudio.ai/docs/advanced/structured-output)).

**Small models are enough.** TinyAgent-1.1B scored 80.06 % against GPT-4-turbo's 79.08 % on its own narrow tool set ([arXiv 2409.00608](https://arxiv.org/html/2409.00608v3)). FunctionGemma 270M went from 58 % to 85 % after fine-tuning, under Gemma terms ([Google](https://blog.google/technology/developers/functiongemma/)). Semantic parsers bootstrap from fewer than 50 examples and match GPT-3 in-context learning at 200 ([arXiv 2204.14243](https://arxiv.org/pdf/2204.14243)). LoRA roughly equals a full fine-tune at this data scale, with the best learning rate about 10× the full-fine-tune rate ([Thinking Machines](https://thinkingmachines.ai/blog/lora/)).

| Item | What it gives | Numbers | Licence | Apple-silicon |
|---|---|---|---|---|
| Cassette-Editor pattern | Executor + rulebook validator + shared history | 92/93 vs 48/93; validation ablation 46/48 → 10/48 | Paper; no code found | Native Swift executor |
| DirectGPT pattern | Selection, playhead and range as implicit arguments | ~50 % faster, 50 % fewer prompts | Code on GitHub ([repo](https://github.com/m-damien/DirectGPT)) | n/a |
| Qwen3.5-4B + Tinker LoRA | Phrase → typed op program | Qwen3-4B (prompted) BFCL 62.04 % before tuning ([arXiv 2511.22138](https://arxiv.org/html/2511.22138v1)) | SHIP? (Apache-2.0 per third parties) | Merge → `mlx_lm` 4-bit → LM Studio (untested on Qwen3.5) |
| FunctionGemma 270M | Tiny baseline planner | 58 → 85 % after fine-tune | SHIP? (Gemma terms) | MLX, llama.cpp, LM Studio |
| LM Studio JSON schema (Outlines / llama.cpp grammar) | Valid-by-construction programs | <40 µs mask; −4 pt exact match on 4B | SHIP (mlx-engine MIT) | Built into the existing route |
| Timeline-Bench; AVCodeEdit | Execution-based agent benchmarks | 56 tasks; 1,026 tasks / 38 ops | Data licence not stated | n/a |

**Timeline worker.** The planner emits intent ops only. Native code executes them with ripple semantics, and a rulebook validator returns localised diagnostics for one repair turn. Each applied program is logged in the same history as key edits, as one ⌘Z step. Selection, playhead and range are implicit arguments, and the parsed program shows as visible chips.

**Ask-eval worker.** The headline metric is **execution match on fixture timelines**. Add:

- canonical exact-program match as the fast regression check;
- a fidelity check that nothing outside the asked scope changed, per AVCodeEdit;
- a "claims success but wrong" rate.

Grow the eval set from the owner's own phrasing, split into when / where / what. Owner-written phrases stay held out; synthetic paraphrases are for training. Report a learning curve at 50 / 200 / 500 examples. Measure grammar-constrained decoding against validate-and-repair once. For prompts vs keys, use DirectGPT's protocol: time to a correct result, number of asks, ask length and undos.

## Never ship: non-commercial, copyleft or unlicensed

| Item | Area | Licence problem | Clean substitute |
|---|---|---|---|
| OpenDRT; AgX (via Blender); darktable; RawTherapee | DRT, highlight reconstruction | GPL-3.0 | ACES 2.0 via OCIO; own reimplementation of the documented ideas |
| colour-checker-detection YOLO inference script | Chart detection | AGPL-3.0 (Ultralytics) | BSD segmentation path, Vision rectangles |
| SkyAR (Castle in the Sky) | Sky matting / replacement | CC BY-NC-SA 4.0 ([repo](https://github.com/jiupinjia/SkyAR)) | Sky Optimization recipe + SAM 2 propagation |
| MatAnyone, MatAnyone2 | Video matting | S-Lab NC ([repo](https://github.com/pq-yang/MatAnyone)) | BiRefNet (MIT) per frame + tracker |
| Robust Video Matting, including its Core ML exports | Video matting | GPL-3.0 ([repo](https://github.com/PeterL1n/RobustVideoMatting)) | Same |
| DEVA; XMem++ | Video object segmentation | CC BY-NC-SA; GPL-3.0 | Cutie / XMem (MIT), EdgeTAM |
| ProPainter; DiffuEraser as shipped | Removal | S-Lab NC; ProPainter prior | Flow + LaMa; ROSE; or buy a ProPainter licence |
| E2FGVI; MiniMax-Remover weights; VideoPainter | Removal | CC BY-NC; CC BY-NC; academic only | Same |
| FuseFormer; SingleHDR; AOD-Net | Removal, ITM, dehaze | No licence file | FGVC/FGT ideas; HDRCNN; DehazeFormer |
| Panako | Audio sync | AGPL | audfprint/dejavu ideas (MIT) |
| madmom models | Beats | CC BY-NC-SA 4.0 | Beat This! (MIT) |
| Open-Unmix weights | Separation | CC BY-NC-SA 4.0 ([repo](https://github.com/sigsep/open-unmix-pytorch)) | HTDemucs once cleared |
| DOVER, DOVER-Mobile, FAST-VQA/FasterVQA, Q-Align | Video quality | S-Lab NC | Apple aesthetics + LAION MLP + hand-built signals |
| Moment-DETR / QD / CG / TR / SG-DETR published checkpoints | Moment retrieval | Code MIT, but trained on CC BY-NC-SA QVHighlights | SigLIP index + Qwen verifier |
| TimeChat; VTimeLLM; Grounded-Video-LLM | Video LLM grounding | NC research preview; CC BY-NC-ND; no licence | Qwen3-VL / VideoMind |
| AutoTransition | Transitions | No licence | Rules |
| DUT; NNDVS; FuSta; Mesh-Flow reimplementation; Gyroflow | Stabilisation | README says research only; no licence (three); GPL-3.0 | Vision registration + own path smoothing |
| MobileCLIP, MobileCLIP2, InternVideo2's MobileCLIP variant, FastVLM | Embeddings, VLM | `apple-amlr` research-only | SigLIP 2, PE-Core, Qwen3-VL |
| jina-clip-v2; ImageBind | Embeddings | CC BY-NC 4.0 ([ImageBind](https://github.com/facebookresearch/ImageBind)) | SigLIP 2; CLAP |
| xLAM-2; Hammer2.1 | Function calling | CC BY-NC-4.0; `qwen-research` ([xLAM-2](https://huggingface.co/Salesforce/xLAM-2-3b-fc-r)) | Qwen3.5-4B LoRA; FunctionGemma |
| MVAA; LEDiff-style diffusion ITM | Beat-synced generation; sky fill | Invent footage (product rule, not licence) | Snap real cuts; labelled smooth sky model |

**Read before shipping (SHIP?):**
- SAM 3 / 3.1 (terminable, modifiable, must ship the agreement)
- HTDemucs weights
- LAION-CLAP and MS-CLAP checkpoints
- VideoPrism weights
- InternVideo2-CLIP
- MiniCPM-V and Moondream
- FunctionGemma (Gemma terms)
- ROSE and Wan weights
- LaMa (Places365)
- `allin1`
- Qwen3.5-4B's official LICENSE

**Patents to clear:**
- dark-channel prior, US 8,340,461
- reference-colour propagation, [US 10679328](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10679328)
- beat-matched editing, US8319086
- music retargeting, US9502017 and US8492637

## Datasets to evaluate on this week

| Dataset | For | Size and licence | Use |
|---|---|---|---|
| Owner's T7 fixtures (`a7m3-day1` 50 clips, 2 S-Log3 re-exports, 7 a7S III 4K clips) and `.fcpxml` timelines | Everything | Local | Train and eval; the only trip-film ground truth |
| DAVIS 2017 val 480p | Mask J&F, removal visual check | 30 videos; ~794 MiB per TFDS ([TFDS](https://www.tensorflow.org/datasets/catalog/davis)); licence not checked | Eval |
| SA-V val | Long, hard masks | 155 videos; CC BY 4.0 ([SAM 2 paper](https://arxiv.org/html/2408.00714v1)) | Eval; training allowed with attribution |
| MOSE val / LVOS val | Occlusion / long clips | 311 / 50 videos ([LiVOS](https://arxiv.org/pdf/2411.02818)) | Eval |
| ROSE-Bench, RORD-50, YouTube-VOS + DAVIS synthetic masks | Removal regression | Paired ([SVOR](https://arxiv.org/html/2603.09283v2)) | Eval |
| Sky Optimization refined mattes | Sky mask quality | ~10k images; Apache repo, ADE20K image terms ([repo](https://github.com/google/sky-optimization/tree/master/sky-mask-datasets)) | Eval; check ADE20K before training |
| SkyFinder | Sky mask flicker against a fixed truth | ~90k frames, 53 static cameras ([Zenodo](https://zenodo.org/record/5884485)) | Eval |
| Synthetic clipping from correctly exposed log clips | Sky recovery ΔE in formerly clipped areas | Built from T7 clips | Eval with `Tools/parity` ΔE2000 and masklab flicker |
| HazeWorld / REVIDE | Video dehaze | Through MAP-Net ([repo](https://github.com/jiaqixuac/MAP-Net)); licence not stated | Eval |
| adaCG HF subset | Grading as parameters | 1,564 frames; no licence ([repo](https://github.com/SamsungLabs/adaptive-color-grading)) | Eval only |
| Netflix Open Content | Real camera originals + ACES masters | CC-BY-4.0 per earlier owner notes, not re-verified ([site](https://opencontent.netflix.com/)) | Eval and fitting; mostly cinema bodies |
| Vendor LUT packs (Sony s709, Fuji CLF 2.33 MB, Apple 709) | Per-body base fit | <100 MB | Fit targets |
| Jiku Mobile Video Dataset | Multi-device sync | Sample-accurate sync ground truth ([MMM 2015](https://unpaywall.org/10.1007%2F978-3-319-14442-9_8)) | Eval |
| Beat This! annotations (GTZAN, Ballroom, Harmonix …) | Beat F1 | Spectrograms and annotations on Zenodo ([Zenodo](https://zenodo.org/records/13922116)) | Eval |
| AudioCaps / Clotho | CLAP sound search R@1 | Public benchmarks ([TP-CLAP](https://arxiv.org/html/2607.25085)) | Eval |
| QVHighlights / Charades-STA | Moment retrieval yardstick | CC BY-NC-SA / unverified | Eval only, never trained into a shipped model |
| Timeline-Bench; AVCodeEdit | Agent execution and fidelity | 56 tasks ([HF](https://huggingface.co/datasets/tensortest/timelinebench)); 1,026 tasks; licences unstated | Internal eval only |

## Worker map

| Worker | Use X | For Y |
|---|---|---|
| sliders | colour-science (oracle) → LookMath/Kernels/numpy; ACES 2.0 or `hueClamp` DRT; vendor 709 LUT fits; Filmlight WB + black-offset target; AdaInt-style net later | Per-body log bases, D-Log M measured, per-shot balance as slider values |
| sky | Log roll-off before the LUT; opposed-channel reimplementation; labelled smooth sky fill; `dhz` masked by sky alpha; EdgeTAM/SAM 2/Cutie propagation + guided filter | Blue skies with no invented clouds, steady over the clip |
| masks-heal | EdgeTAM (Core ML, 4 packages) + SAM 2.1 refine + Vision iterative seeds; Vision flow + LaMa; ROSE tier | One-click masks, click correction, object removal |
| sound-sync | vDSP landmarks + GCC-PHAT + drift; Beat This! small; libebur128; SpeechAnalyzer / Parakeet v3; SoundAnalysis | Phone + Sony sync, beat grid, loudness, transcripts, tags |
| film-now | Apple aesthetics + shake + sharpness + faces + audio peaks; MovieCuts rules; DOVER-Mobile only as an offline oracle | Shot selection, trims, cut grammar |
| engine | One import analysis pass; Vision registration stabiliser with NUS metrics | Shared curves, stabilisation, shake detection |
| ask-eval | SigLIP 2 index (PE-Core challenger) + Qwen3-VL-4B re-rank; CLAP for audio; execution-match + fidelity + over-claim metrics | ≤150 ms search, 0.85 P/R, planner scoring |
| timeline | Qwen3.5-4B LoRA (Tinker) with JSON schema; Cassette executor + validator; DirectGPT implicit arguments; Wenner DP music retarget | Prompt → visible op program, one ⌘Z, music fitted to the cut |

## Conclusion

The research shifts where effort should go. Lumina needs little new model work. It needs measurement work and data work. Each area has a shippable model, and in most of them nobody has published numbers on Apple silicon or on log trip footage:

- EdgeTAM on a Mac
- Beat This! in Core ML
- PE-Core against SigLIP 2
- ROSE memory use
- clip levels for Apple Log and D-Log M

The first task for each worker is therefore a timed, licence-clean baseline in the existing probe, masklab and parity harnesses, before any modelling.

The second lesson is that labels in the form of parameters are worth more than pixels. Filmlight's per-shot balance, adaCG's grading parameters, Cassette's typed ops and the owner's `.fcpxml` decisions all treat the edit as visible, scrub-able values, which is the form Lumina's look string and op chips already take. A model that predicts slider positions or op programs is easier to license, train, validate and undo than one that paints pixels. That is also why the benchmark leaders that paint pixels are mostly the ones that cannot ship.
