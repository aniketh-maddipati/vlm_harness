#!/usr/bin/env python3
"""EdgeTAM's video tracking with its heavy parts in Core ML, as a mask lab tracker.

EdgeTAM (facebookresearch/EdgeTAM, Apache-2.0) is SAM 2 with a small image encoder and its memory compressed
to 512 tokens a frame. Its four Core ML packages (image encoder, memory attention, memory encoder, video mask
decoder; `/Volumes/LuminaFactory/models/edgetam-coreml`) do all the work a frame costs; EdgeTAM's own Python keeps
the memory bank (which frames are remembered, their temporal codes, the object pointers), so this measures what a
Swift port of that bookkeeping around the same packages would track, at the speed the packages run here.

The memory attention package was traced with a full bank: 7 frames × 512 tokens and 16 object pointers × 4 tokens.
Before a clip has that many frames behind it, the bank is padded by repeating the frames and pointers it has
(`--pad repeat`) or that frame's attention runs in PyTorch (`--pad torch`, exact, for checking the padding).

    python edgetam_coreml.py davis --davis DAVIS_ROOT --out RUN [--seqs a,b] [--backend coreml|torch]
    python edgetam_coreml.py clips --frames-root DIR --prompts prompts.json --out RUN

`clips`: DIR/<clip>/000000.jpg … (the proxy frames), prompts as the mask lab's (`point` or `box`, fractions),
plus optional `fixes`: [{"frame": n, "point": [x, y], "label": 1|0}] (a correction click; the clip is tracked
again from it, both ways). Writes RUN/<tracker>/<clip>/<frame>.png + timing.json like every mask lab tracker.
Run from the factory's venv-edgetam with `source /Volumes/LuminaFactory/env.sh`.
"""
import argparse, json, os, platform, sys, time

os.environ.setdefault("TQDM_DISABLE", "1")
# Nothing leaves the Mac: no Hugging Face Hub, and the backbone is built without its ImageNet weights (the checkpoint
# replaces them; timm would otherwise fetch them).
os.environ["HF_HUB_OFFLINE"] = "1"

import numpy as np
import torch
from PIL import Image

EDGETAM = os.environ.get("EDGETAM_REPO", "/Volumes/LuminaFactory/ref/EdgeTAM")
MODELS = os.environ.get("EDGETAM_COREML", "/Volumes/LuminaFactory/models/edgetam-coreml")
MEAN = np.array([0.485, 0.456, 0.406], np.float32)[:, None, None]
STD = np.array([0.229, 0.224, 0.225], np.float32)[:, None, None]
SPATIAL, TOKENS, PTRS = 7, 512, 16


class LazyFrames:
    """The clip's frames for the predictor, read and normalised when asked for (a 1000-frame clip would not fit)."""

    def __init__(self, paths, size):
        self.paths, self.size, self.cache = paths, size, {}

    def __len__(self):
        return len(self.paths)

    def __getitem__(self, i):
        if i not in self.cache:
            if len(self.cache) > 4:
                self.cache.pop(next(iter(self.cache)))
            im = Image.open(self.paths[i]).convert("RGB").resize((self.size, self.size), Image.BILINEAR)
            x = (np.asarray(im, np.float32).transpose(2, 0, 1) / 255 - MEAN) / STD
            self.cache[i] = torch.from_numpy(x)
        return self.cache[i]


def build(backend, units, pad):
    os.chdir(EDGETAM)
    sys.path.insert(0, EDGETAM)
    import sam2.sam2_video_predictor as svp
    from sam2.build_sam import build_sam2_video_predictor
    import sam2.modeling.backbones.timm as _tb
    _create = _tb.create_model
    _tb.create_model = lambda *a, **k: _create(*a, **{**k, "pretrained": False})

    def load_frames(video_path, image_size, offload_video_to_cpu, **_):
        paths = sorted(os.path.join(video_path, f) for f in os.listdir(video_path) if f.lower().endswith(".jpg"))
        w, h = Image.open(paths[0]).size
        return LazyFrames(paths, image_size), h, w

    svp.load_video_frames = load_frames
    pred = build_sam2_video_predictor("configs/edgetam.yaml", "checkpoints/edgetam.pt", device=torch.device("cpu"))
    stats = {"ml_ms": [], "attn_torch": 0, "attn_padded": 0, "attn_full": 0}
    if backend == "torch":
        return pred, stats

    import coremltools as ct
    cu = {"gpu": ct.ComputeUnit.CPU_AND_GPU, "all": ct.ComputeUnit.ALL, "ne": ct.ComputeUnit.CPU_AND_NE,
          "cpu": ct.ComputeUnit.CPU_ONLY}[units]
    enc = ct.models.MLModel(f"{MODELS}/edgetam_image_encoder_raw.mlpackage", compute_units=cu)
    att = ct.models.MLModel(f"{MODELS}/edgetam_memory_attention.mlpackage", compute_units=cu)
    mem = ct.models.MLModel(f"{MODELS}/edgetam_memory_encoder.mlpackage", compute_units=cu)
    # the video decoder package in the folder gives IoU heads of ~0 and wrong masks; v2 is the same decoder exported
    # again from the checkpoint with its position code (Tools/masklab/edgetam_export_decoder.py)
    dec = ct.models.MLModel(f"{MODELS}/edgetam_mask_decoder_video_v2.mlpackage", compute_units=cu)
    pe = pred.image_encoder.neck.position_encoding

    def timed(model, feed):
        t = time.perf_counter()
        # Core ML reads a strided view as if it were packed: every input goes in as its own packed float32 copy
        o = model.predict({k: np.ascontiguousarray(v, dtype=np.float32) for k, v in feed.items()})
        o = {k: np.array(v, dtype=np.float32, copy=True) for k, v in o.items()}
        stats["ml_ms"].append((time.perf_counter() - t) * 1000)
        return o

    def forward_image(img_batch):
        o = timed(enc, {"image": img_batch.numpy().astype(np.float32)})
        fpn = [torch.from_numpy(np.asarray(o[k], np.float32)) for k in ("high_res_feat_0", "high_res_feat_1", "vision_features")]
        # the sine position codes depend only on each level's size
        return {"vision_features": fpn[-1], "vision_pos_enc": [pe(x) for x in fpn], "backbone_fpn": fpn}

    pred.forward_image = forward_image

    torch_attention = pred.memory_attention.forward

    def attention(curr, memory, curr_pos=None, memory_pos=None, num_obj_ptr_tokens=0, num_spatial_mem=-1):
        c = curr[0] if isinstance(curr, list) else curr
        cp = curr_pos[0] if isinstance(curr_pos, list) else curr_pos
        s, p = num_spatial_mem, num_obj_ptr_tokens // 4
        if s * TOKENS + p * 4 != memory.shape[0] or s < 1 or p < 1:
            stats["attn_torch"] += 1
            return torch_attention(curr, memory, curr_pos, memory_pos, num_obj_ptr_tokens, num_spatial_mem)
        if (s, p) != (SPATIAL, PTRS):
            if pad == "torch":
                stats["attn_torch"] += 1
                return torch_attention(curr, memory, curr_pos, memory_pos, num_obj_ptr_tokens, num_spatial_mem)
            # repeat the frames and pointers there are, in order, until the bank is full (the conditioning frame
            # is first among the frames and the nearest pointer first among the pointers)
            sp, so = memory[: s * TOKENS].reshape(s, TOKENS, 1, 64), memory_pos[: s * TOKENS].reshape(s, TOKENS, 1, 64)
            pp, po = memory[s * TOKENS:].reshape(p, 4, 1, 64), memory_pos[s * TOKENS:].reshape(p, 4, 1, 64)
            fi, pi = [i % s for i in range(SPATIAL)], [i % p for i in range(PTRS)]
            memory = torch.cat([sp[fi].reshape(-1, 1, 64), pp[pi].reshape(-1, 1, 64)])
            memory_pos = torch.cat([so[fi].reshape(-1, 1, 64), po[pi].reshape(-1, 1, 64)])
            stats["attn_padded"] += 1
        else:
            stats["attn_full"] += 1
        o = timed(att, {"curr": c.numpy(), "curr_pos": cp.numpy(), "memory": memory.numpy(), "memory_pos": memory_pos.numpy()})
        return torch.from_numpy(np.asarray(o["pix_feat_with_mem"], np.float32)).flatten(2).permute(2, 0, 1)

    pred.memory_attention.forward = attention

    def encode_new_memory(current_vision_feats, feat_sizes, pred_masks_high_res, object_score_logits, is_mask_from_pts):
        pix = current_vision_feats[-1].permute(1, 2, 0).reshape(1, 256, 64, 64)
        m = pred_masks_high_res
        if pred.binarize_mask_from_pts_for_mem_enc and is_mask_from_pts:
            m = (m > 0).float() * 40 - 20  # the package takes logits (sigmoid × 20 − 10 inside): a hard mask
        o = timed(mem, {"pix_feat": pix.numpy(), "pred_masks_high_res": m.float().numpy()})
        feats = torch.from_numpy(np.asarray(o["maskmem_features"], np.float32))
        pos = torch.from_numpy(np.asarray(o["maskmem_pos_enc"], np.float32))
        return feats, [pos]

    pred._encode_new_memory = encode_new_memory

    torch_decoder = pred.sam_mask_decoder.forward

    def decoder(image_embeddings, image_pe, sparse_prompt_embeddings, dense_prompt_embeddings, multimask_output,
                repeat_image, high_res_features=None):
        if not multimask_output or sparse_prompt_embeddings.shape[1] != 2:
            return torch_decoder(image_embeddings, image_pe, sparse_prompt_embeddings, dense_prompt_embeddings,
                                 multimask_output, repeat_image, high_res_features)
        o = timed(dec, {"image_embeddings": image_embeddings.numpy(), "sparse_prompt_embeddings": sparse_prompt_embeddings.numpy(),
                        "dense_prompt_embeddings": dense_prompt_embeddings.numpy(),
                        "high_res_feat_0": high_res_features[0].numpy(), "high_res_feat_1": high_res_features[1].numpy()})
        t = lambda k: torch.from_numpy(np.asarray(o[k], np.float32))
        return t("low_res_multimasks"), t("ious"), t("sam_output_tokens"), t("object_score_logits")

    pred.sam_mask_decoder.forward = decoder
    return pred, stats


def device_info(backend, units):
    return {"model": platform.machine(), "os": platform.mac_ver()[0], "cores": os.cpu_count(), "backend": backend,
            "units": units}


def track(pred, stats, frames_dir, prompt, fixes, out, tracker, clip, size, start=0, backend="coreml", units="gpu"):
    """prompt: ("point", [x, y] px) | ("box", [x0, y0, x1, y1] px) | ("mask", bool HxW) on frame `start`.
    fixes: [(frame, [x, y] px, label)], correction clicks: each is added on its frame and the whole clip is
    propagated again (forward from the first prompt, then back), as SAM 2's demo does."""
    os.makedirs(out, exist_ok=True)
    t0 = time.perf_counter()
    stats["ml_ms"].clear()
    for k in ("attn_torch", "attn_padded", "attn_full"):
        stats[k] = 0
    masks = {}
    with torch.inference_mode():
        state = pred.init_state(video_path=frames_dir, offload_video_to_cpu=True, offload_state_to_cpu=True)
        n = state["num_frames"]
        kind, value = prompt
        if kind == "mask":
            pred.add_new_mask(state, frame_idx=start, obj_id=1, mask=value)
        elif kind == "box":
            pred.add_new_points_or_box(state, frame_idx=start, obj_id=1, box=np.array(value, np.float32))
        else:
            pred.add_new_points_or_box(state, frame_idx=start, obj_id=1, points=np.array([value], np.float32),
                                       labels=np.array([1], np.int32))
        for f, xy, label in fixes:
            pred.add_new_points_or_box(state, frame_idx=f, obj_id=1, points=np.array([xy], np.float32),
                                       labels=np.array([label], np.int32), clear_old_points=False)
        per, last = [], time.perf_counter()
        for reverse in (False, True):
            for idx, _, logits in pred.propagate_in_video(state, start_frame_idx=start if not fixes else None, reverse=reverse):
                masks[idx] = (logits[0, 0] > 0).numpy()
                now = time.perf_counter()
                per.append(round((now - last) * 1000, 2))
                last = now
    total = (time.perf_counter() - t0) * 1000
    lost = 0
    for idx, m in masks.items():
        lost += int(not m.any())
        Image.fromarray((m * 255).astype(np.uint8)).save(os.path.join(out, f"{idx:06d}.png"))
    ml = sorted(stats["ml_ms"])
    json.dump({"tracker": tracker, "clip": clip, "start_frame": start, "frames": len(masks), "total_ms": round(total, 1),
               "per_frame_ms": per, "lost": lost, "proxy": list(size), "prompt": [kind] if kind == "mask" else [kind, [float(v) for v in value]],
               "fixes": [[f, [float(v) for v in xy], l] for f, xy, l in fixes],
               "attention": {k: stats[k] for k in ("attn_torch", "attn_padded", "attn_full")},
               "coreml_ms_total": round(sum(ml), 1), "device": device_info(backend, units)},
              open(os.path.join(out, "timing.json"), "w"))
    return len(masks) / (total / 1000)


def inner_point(m):
    """The point of the mask farthest from its edge (a click a person would make in the middle of the object)."""
    d = np.pad(m, 1).astype(bool)
    last = d
    while d.any():  # peel the mask a pixel at a time (4-neighbour erosion); the last pixels left are the deepest
        last = d
        d = d & np.roll(d, 1, 0) & np.roll(d, -1, 0) & np.roll(d, 1, 1) & np.roll(d, -1, 1)
    ys, xs = np.nonzero(last[1:-1, 1:-1])
    y, x = ys[len(ys) // 2], xs[len(xs) // 2]
    return [float(x) + 0.5, float(y) + 0.5]


def davis(a, pred, stats, tracker):
    seqs = open(os.path.join(a.davis, "ImageSets/2017/val.txt")).read().split()
    if a.seqs:
        seqs = [s for s in seqs if s in a.seqs.split(",")]
    for seq in seqs:
        jpg = os.path.join(a.davis, "JPEGImages/480p", seq)
        first = np.array(Image.open(os.path.join(a.davis, "Annotations/480p", seq, "00000.png")))
        for obj in sorted(int(v) for v in np.unique(first) if v not in (0, 255)):
            key = f"{seq}_{obj}"
            m = first == obj
            prompt = ("mask", m) if a.prompt == "mask" else ("point", inner_point(m))
            fps = track(pred, stats, jpg, prompt, [], os.path.join(a.out, tracker, key), tracker, key, first.shape[::-1],
                        backend=a.backend, units=a.units)
            print(f"{key}: {fps:.1f} fps  attention {stats['attn_full']}/{stats['attn_padded']}/{stats['attn_torch']}", flush=True)


def clips(a, pred, stats, tracker):
    prompts = {k: v for k, v in json.load(open(a.prompts)).items() if not k.startswith("_")}
    only = set(a.seqs.split(",")) if a.seqs else None
    for stem, p in sorted(prompts.items()):
        if only and stem not in only:
            continue
        frames = os.path.join(a.frames_root, stem)
        if not os.path.isdir(frames):
            print(f"{stem}: no frames in {a.frames_root}", file=sys.stderr)
            continue
        w, h = Image.open(os.path.join(frames, "000000.jpg")).size
        start = int(p.get("start", 0))
        if "box" in p:
            x, y, bw, bh = p["box"]
            prompt = ("box", [x * w, y * h, (x + bw) * w, (y + bh) * h])
        else:
            prompt = ("point", [p["point"][0] * w, p["point"][1] * h])
        fixes = [(int(f["frame"]), [f["point"][0] * w, f["point"][1] * h], int(f.get("label", 1)))
                 for f in p.get("fixes", [])] if a.fixes else []
        fps = track(pred, stats, frames, prompt, fixes, os.path.join(a.out, tracker, stem), tracker, stem, (w, h), start,
                    backend=a.backend, units=a.units)
        print(f"{stem}: {fps:.1f} fps  attention {stats['attn_full']}/{stats['attn_padded']}/{stats['attn_torch']}", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["davis", "clips"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--backend", default="coreml", choices=["coreml", "torch"])
    ap.add_argument("--units", default="gpu", choices=["gpu", "all", "ne", "cpu"])
    ap.add_argument("--pad", default="repeat", choices=["repeat", "torch"])
    ap.add_argument("--prompt", default="point", choices=["point", "mask"])
    ap.add_argument("--davis")
    ap.add_argument("--seqs", default="")
    ap.add_argument("--frames-root")
    ap.add_argument("--prompts")
    ap.add_argument("--fixes", action="store_true", help="clips: add each prompt's correction clicks")
    ap.add_argument("--name", default="")
    a = ap.parse_args()
    a.out = os.path.abspath(a.out)
    for k in ("davis", "frames_root", "prompts"):
        if getattr(a, k):
            setattr(a, k, os.path.abspath(getattr(a, k)))
    pred, stats = build(a.backend, a.units, a.pad)
    tracker = a.name or ("edgetam-coreml" if a.backend == "coreml" else "edgetam-torch") + ("-mask" if a.prompt == "mask" else "")
    (davis if a.mode == "davis" else clips)(a, pred, stats, tracker)


if __name__ == "__main__":
    main()
