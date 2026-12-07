#!/usr/bin/env python3
"""EdgeTAM as four Core ML packages and one small table, shaped so a Swift tracker needs no PyTorch.

`edgetam_coreml.py` runs EdgeTAM's heavy parts on Core ML and leaves the prompt encoder, the memory bank and the
object pointers to the reference PyTorch. This exports the same checkpoint again with those parts folded into the
packages or reduced to a table, for `masklab-track --tracker edgetam-coreml` (Tools/masklab/track, EdgeTAM.swift):

  edgetam_swift_image_encoder   image (1024 × 1024, RGB) → vision_features, high_res_feat_0, high_res_feat_1
                                (the mean / std normalisation and the decoder's conv_s0 / conv_s1 inside)
  edgetam_swift_mask_decoder    image_embeddings, sparse_prompt_embeddings [1, N, 256] (N = 2 … 5), high_res_feat_0/1,
                                mask_input [1, 1, 256, 256], has_mask [1]
                                → masks [1, 4, 256, 256], ious [1, 4], obj_ptrs [1, 4, 256], object_score_logits
                                (all four candidates; the dense position code is a constant inside; the dense
                                prompt is "no mask" (has_mask 0) or the mask prompt's embedding (has_mask 1: a start
                                from a mask, which reads only candidate 0's pointer); each candidate's object
                                pointer is already projected and mixed with the "no object" pointer; masks are
                                −1024 when the object is judged absent)
  edgetam_swift_memory_encoder  pix_feat, low_res_mask [1, 1, 256, 256] logits, hard [1] → maskmem_features
                                [1, 512, 64] (the mask is brought to 1024 inside; hard = 1 is the prompt frame's
                                binarised mask, 0 the tracked frames' sigmoid; the spatial perceiver inside)
  edgetam_swift_memory_attention vision_features, memory [1, 3648, 64], memory_mask [1, 3648] (0 = there,
                                −10000 = empty) → pix_feat_with_mem
                                (a bank of fixed slots: 7 frames × 512 tokens, slot 0 the prompt frame, slot k the
                                frame 7 − k before this one, then 16 pointers × 4 tokens; every position code,
                                the temporal one included, is a constant of the slot; an empty slot is masked out
                                of the cross attention, so a bank that is not full yet is exact, not padded)
  edgetam_swift_tables.json     the prompt encoder (a 2 × 128 Fourier matrix, four point embeddings, "not a
                                point"), "no memory", which Swift adds to the prompt frame's features, and the
                                4 × 4 convolution that brings a start mask to the mask prompt's 256 × 256

The rotary position code is written with real numbers here (cos / sin tables) instead of complex ones. Every package
is checked against the reference modules before it is saved; the numbers are printed and written to export.json.

    source /Volumes/LuminaFactory/env.sh   # or set EDGETAM_REPO; nothing is downloaded
    venv-edgetam/bin/python Tools/masklab/edgetam_export_swift.py --out MODELS   # a folder under ~/LuminaEvidence
    for m in MODELS/*.mlpackage; do xcrun coremlcompiler compile "$m" MODELS; done   # optional: loads faster
"""
import argparse, json, math, os, sys

os.environ["HF_HUB_OFFLINE"] = "1"
import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

EDGETAM = os.environ.get("EDGETAM_REPO", "/Volumes/LuminaFactory/ref/EdgeTAM")
SLOTS, TOKENS, PTRS, PTR_TOKENS, MEM = 7, 512, 16, 4, 64
BANK = SLOTS * TOKENS + PTRS * PTR_TOKENS
EMPTY = -10000.0


def build():
    os.chdir(EDGETAM)
    sys.path.insert(0, EDGETAM)
    from sam2.build_sam import build_sam2_video_predictor
    import sam2.modeling.backbones.timm as _tb
    _create = _tb.create_model
    _tb.create_model = lambda *a, **k: _create(*a, **{**k, "pretrained": False})  # the checkpoint replaces them
    return build_sam2_video_predictor("configs/edgetam.yaml", "checkpoints/edgetam.pt", device=torch.device("cpu")).eval()


class ImageEncoder(nn.Module):
    def __init__(s, m):
        super().__init__()
        s.m = m
        s.register_buffer("mean", torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1))
        s.register_buffer("std", torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1))

    def forward(s, image):  # RGB, 0 … 1
        o = s.m.forward_image((image - s.mean) / s.std)
        f = o["backbone_fpn"]
        return f[2], f[0], f[1]


class Decoder(nn.Module):
    def __init__(s, m):
        super().__init__()
        s.d, s.proj, s.embed = m.sam_mask_decoder, m.obj_ptr_proj, m.sam_prompt_encoder.mask_downscaling
        s.register_buffer("pe", m.sam_prompt_encoder.get_dense_pe().detach().clone())
        s.register_buffer("dense", m.sam_prompt_encoder.no_mask_embed.weight.detach().reshape(1, -1, 1, 1).expand(1, -1, 64, 64).clone())
        s.register_buffer("no_obj_ptr", m.no_obj_ptr.detach().clone())

    def forward(s, image_embeddings, sparse_prompt_embeddings, high_res_feat_0, high_res_feat_1, mask_input, has_mask):
        h = has_mask.view(1, 1, 1, 1)
        dense = h * s.embed(mask_input) + (1 - h) * s.dense
        masks, ious, tokens, score = s.d.predict_masks(
            image_embeddings=image_embeddings, image_pe=s.pe, sparse_prompt_embeddings=sparse_prompt_embeddings,
            dense_prompt_embeddings=dense, repeat_image=False, high_res_features=[high_res_feat_0, high_res_feat_1])
        there = (score > 0).float()  # [1, 1]
        ptrs = s.proj(tokens)
        ptrs = there[:, :, None] * ptrs + (1 - there[:, :, None]) * s.no_obj_ptr[:, None, :]
        masks = there[:, :, None, None] * masks + (1 - there[:, :, None, None]) * -1024.0
        return masks, ious, ptrs, score


class MemoryEncoder(nn.Module):
    def __init__(s, m):
        super().__init__()
        s.m = m

    def forward(s, pix_feat, low_res_mask, hard):
        hi = F.interpolate(low_res_mask, size=(1024, 1024), mode="bilinear", align_corners=False)
        h = hard.view(1, 1, 1, 1)
        mask = h * (hi > 0).float() + (1 - h) * torch.sigmoid(hi)
        mask = mask * s.m.sigmoid_scale_for_mem_enc + s.m.sigmoid_bias_for_mem_enc
        o = s.m.memory_encoder(pix_feat, mask, skip_mask_sigmoid=True)
        feats, _ = s.m.spatial_perceiver(o["vision_features"], o["vision_pos_enc"][0])
        return feats


def cis_tables(c):
    """A complex rotation table as cos, sin, each [N, 128]."""
    return c.real.float().contiguous(), c.imag.float().contiguous()


def rotate(x, cos, sin):
    """x [1, N, 256] as 128 pairs, each turned by its angle: the rotary code without complex numbers."""
    n = x.shape[1]
    p = x.reshape(1, n, 128, 2)
    a, b = p[..., 0], p[..., 1]
    return torch.stack([a * cos - b * sin, a * sin + b * cos], dim=-1).reshape(1, n, 256)


class MemoryAttention(nn.Module):
    def __init__(s, m):
        super().__init__()
        ma = m.memory_attention
        assert ma.batch_first and ma.pos_enc_at_input and len(ma.layers) == 2
        s.layers, s.norm = ma.layers, ma.norm
        for l in ma.layers:
            assert not l.pos_enc_at_attn and l.pos_enc_at_cross_attn_keys and not l.pos_enc_at_cross_attn_queries
            assert l.self_attn.num_heads == 1 and l.cross_attn_image.num_heads == 1
        pe = m.image_encoder.neck.position_encoding
        s.register_buffer("curr_pos", pe(torch.zeros(1, 256, 64, 64)).flatten(2).permute(0, 2, 1).contiguous())
        # a remembered frame's tokens: 256 global ones (no position), then a 16 × 16 grid (its sine code)
        grid = m.spatial_perceiver.position_encoding(torch.zeros(1, MEM, 16, 16)).permute(0, 2, 3, 1).flatten(1, 2)
        frame = torch.cat([torch.zeros(1, 256, MEM), grid], dim=1)
        tpos = m.maskmem_tpos_enc.detach()  # [7, 1, 1, 64]; t_pos t reads entry 7 − t − 1
        slots = [frame + tpos[SLOTS - t - 1].view(1, 1, MEM) for t in range(SLOTS)]
        s.register_buffer("mem_pos", torch.cat(slots + [torch.zeros(1, PTRS * PTR_TOKENS, MEM)], dim=1).contiguous())
        sa, ca = ma.layers[0].self_attn, ma.layers[0].cross_attn_image
        qc, qs = cis_tables(sa.compute_cis(end_x=64, end_y=64))
        assert torch.allclose(ca.freqs_cis_q, sa.compute_cis(end_x=64, end_y=64))
        kc, ks = cis_tables(ca.freqs_cis_k)  # [256, 128]: the 16 × 16 grid
        one, zero = torch.ones(256, 128), torch.zeros(256, 128)
        s.register_buffer("q_cos", qc); s.register_buffer("q_sin", qs)
        s.register_buffer("k_cos", torch.cat([one, kc] * SLOTS + [torch.ones(PTRS * PTR_TOKENS, 128)]))
        s.register_buffer("k_sin", torch.cat([zero, ks] * SLOTS + [torch.zeros(PTRS * PTR_TOKENS, 128)]))

    @staticmethod
    def attend(a, q, k, v, bias=None):
        w = torch.matmul(q, k.transpose(1, 2)) * (1.0 / math.sqrt(q.shape[-1]))
        if bias is not None:
            w = w + bias
        return a.out_proj(torch.matmul(torch.softmax(w, dim=-1), v))

    def forward(s, vision_features, memory, memory_mask):
        x = vision_features.flatten(2).permute(0, 2, 1)
        x = x + 0.1 * s.curr_pos
        bias = memory_mask.view(1, 1, BANK)
        for l in s.layers:
            t = l.norm1(x)
            a = l.self_attn
            q = rotate(a.q_proj(t), s.q_cos, s.q_sin)
            k = rotate(a.k_proj(t), s.q_cos, s.q_sin)
            x = x + s.attend(a, q, k, a.v_proj(t))
            t = l.norm2(x)
            a = l.cross_attn_image
            q = rotate(a.q_proj(t), s.q_cos, s.q_sin)
            k = rotate(a.k_proj(memory + s.mem_pos), s.k_cos, s.k_sin)
            x = x + s.attend(a, q, k, a.v_proj(memory), bias)
            t = l.norm3(x)
            x = x + l.linear2(l.activation(l.linear1(t)))
        return s.norm(x).permute(0, 2, 1).reshape(1, 256, 64, 64)


def check_torch(m, report):
    """The rewritten modules against the reference ones, in PyTorch (before any conversion)."""
    torch.manual_seed(0)
    g = lambda *s: torch.randn(*s)
    with torch.no_grad():
        # attention: a full bank, and a bank of 2 frames + 3 pointers against the reference's shorter memory
        att, pe = MemoryAttention(m), m.image_encoder.neck.position_encoding
        feats = g(1, 256, 64, 64)
        curr, curr_pos = feats.flatten(2).permute(2, 0, 1), pe(feats).flatten(2).permute(2, 0, 1)
        for name, (ns, np_) in {"attention_full": (SLOTS, PTRS), "attention_part": (2, 3)}.items():
            frames = [g(TOKENS, 1, MEM) for _ in range(ns)]
            ptrs = [g(PTR_TOKENS, 1, MEM) for _ in range(np_)]
            # the reference's order: the prompt frame (t_pos 0), then the frames before this one, oldest first
            t_pos = [0] + list(range(SLOTS - (ns - 1), SLOTS))
            fpos = att.mem_pos[0, :TOKENS] - m.maskmem_tpos_enc[SLOTS - 1].view(1, MEM)  # a frame's own code
            ref_pos = [(fpos + m.maskmem_tpos_enc[SLOTS - t - 1].view(1, MEM)).unsqueeze(1) for t in t_pos]
            ref = m.memory_attention(curr=[curr], curr_pos=[curr_pos], memory=torch.cat(frames + ptrs),
                                     memory_pos=torch.cat(ref_pos + [torch.zeros(np_ * PTR_TOKENS, 1, MEM)]),
                                     num_obj_ptr_tokens=np_ * PTR_TOKENS, num_spatial_mem=ns)
            ref = ref.permute(1, 2, 0).reshape(1, 256, 64, 64)
            bank, mask = g(1, BANK, MEM), torch.full((1, BANK), EMPTY)  # noise where a slot is empty
            for f, t in zip(frames, t_pos):
                bank[0, t * TOKENS:(t + 1) * TOKENS] = f[:, 0]
                mask[0, t * TOKENS:(t + 1) * TOKENS] = 0
            for i, p in enumerate(ptrs):
                o = SLOTS * TOKENS + i * PTR_TOKENS
                bank[0, o:o + PTR_TOKENS] = p[:, 0]
                mask[0, o:o + PTR_TOKENS] = 0
            got = att(feats, bank, mask)
            report[name] = {"max_abs_diff": float((got - ref).abs().max()), "ref_abs_mean": float(ref.abs().mean())}
        # memory encoder, both kinds of mask
        enc = MemoryEncoder(m)
        low = g(1, 1, 256, 256) * 5
        hi = F.interpolate(low, size=(1024, 1024), mode="bilinear", align_corners=False)
        for name, pts in (("memory_hard", True), ("memory_soft", False)):
            ref, _ = m._encode_new_memory([feats.flatten(2).permute(2, 0, 1)], [(64, 64)], hi, g(1, 1), pts)
            got = enc(feats, low, torch.tensor([1.0 if pts else 0.0]))
            report[name] = {"max_abs_diff": float((got - ref).abs().max()), "ref_abs_mean": float(ref.abs().mean())}
        # decoder: the tracked frame's call (two "not a point" tokens, three candidates)
        dec = Decoder(m)
        hr = [g(1, 32, 256, 256), g(1, 64, 128, 128)]
        ref = m._forward_sam_heads(backbone_features=feats, high_res_features=hr, multimask_output=True)
        nap = m.sam_prompt_encoder.not_a_point_embed.weight.detach().view(1, 1, 256).expand(1, 2, 256)
        masks, ious, ptrs, score = dec(feats, nap, hr[0], hr[1], torch.zeros(1, 1, 256, 256), torch.tensor([0.0]))
        best = int(torch.argmax(ious[0, 1:])) + 1
        report["decoder_track"] = {"mask_max_abs_diff": float((masks[:, best:best + 1] - ref[3]).abs().max()),
                                   "ptr_max_abs_diff": float((ptrs[:, best] - ref[5]).abs().max()),
                                   "score_diff": float((score - ref[6]).abs().max())}
        # a start from a mask: the pointer from the decoder reading the mask as its dense prompt, and the
        # low-resolution logits as a fixed 8-tap filter (what Swift's resampling does for a 4 × reduction)
        start = torch.zeros(1, 1, 1024, 1024)
        start[0, 0, 200:700, 0:420] = 1
        start[0, 0, 900:1024, 600:1024] = 1
        ref = m._use_mask_as_output(feats, hr, start)
        _, _, ptrs, _ = dec(feats, nap, hr[0], hr[1], m.mask_downsample(start), torch.tensor([1.0]))
        tap = torch.tensor([1., 3., 5., 7., 7., 5., 3., 1.]) / 32
        k = (tap[:, None] * tap[None, :]).view(1, 1, 8, 8)
        low = F.conv2d(start * 20 - 10, k, stride=4, padding=2) / F.conv2d(torch.ones_like(start), k, stride=4, padding=2)
        report["mask_start"] = {"ptr_max_abs_diff": float((ptrs[:, 0] - ref[5]).abs().max()),
                                "low_res_max_abs_diff": float((low - ref[3]).abs().max())}
    for k, v in report.items():
        print(k, v, flush=True)


def tables(m):
    pe = m.sam_prompt_encoder
    return {
        "image_size": 1024, "slots": SLOTS, "tokens": TOKENS, "pointers": PTRS, "pointer_tokens": PTR_TOKENS,
        "memory_dim": MEM, "empty": EMPTY,
        # a point's code: c = 2 · (xy + 0.5) / 1024 − 1; a = 2π · (c · gaussian); [sin a, cos a] (256), plus its
        # label's embedding (0 off, 1 on, 2 / 3 a box's corners); label −1 is "not a point" alone
        "gaussian": pe.pe_layer.positional_encoding_gaussian_matrix.detach().tolist(),
        "point_embeddings": [e.weight.detach().view(-1).tolist() for e in pe.point_embeddings],
        "not_a_point": pe.not_a_point_embed.weight.detach().view(-1).tolist(),
        "no_mem_embed": m.no_mem_embed.detach().view(-1).tolist(),
        # a start mask (0 / 1 at 1024 × 1024) to the mask prompt's 256 × 256: one 4 × 4 convolution, stride 4
        "mask_downsample_weight": m.mask_downsample.weight.detach().view(-1).tolist(),
        "mask_downsample_bias": float(m.mask_downsample.bias.detach().view(-1)[0]),
        "stability_delta": m.sam_mask_decoder.dynamic_multimask_stability_delta,
        "stability_thresh": m.sam_mask_decoder.dynamic_multimask_stability_thresh,
    }


def convert(m, out, report, only):
    import coremltools as ct
    import coremltools.converters.mil.frontend.torch.ops as ops
    _orig = ops._cast

    def _cast(context, node, dtype, dtype_name):  # a one-element constant cast (as edgetam_export_decoder.py)
        x = ops._get_inputs(context, node, expected=1)[0]
        if x.can_be_folded_to_const() and not isinstance(x.val, dtype) and np.size(x.val) == 1:
            context.add(ops.mb.const(val=dtype(np.asarray(x.val).reshape(-1)[0]), name=node.name), node.name)
            return
        return _orig(context, node, dtype, dtype_name)

    ops._cast = _cast
    g = lambda *s: torch.randn(*s)
    nap = m.sam_prompt_encoder.not_a_point_embed.weight.detach().view(1, 1, 256)
    bank_mask = torch.zeros(1, BANK)
    bank_mask[0, 2 * TOKENS:SLOTS * TOKENS] = EMPTY
    parts = {
        "image_encoder": (ImageEncoder(m), [("image", torch.rand(1, 3, 1024, 1024))],
                          ["vision_features", "high_res_feat_0", "high_res_feat_1"]),
        "mask_decoder": (Decoder(m), [("image_embeddings", g(1, 256, 64, 64)), ("sparse_prompt_embeddings", nap.expand(1, 3, 256).clone()),
                                      ("high_res_feat_0", g(1, 32, 256, 256)), ("high_res_feat_1", g(1, 64, 128, 128)),
                                      ("mask_input", g(1, 1, 256, 256)), ("has_mask", torch.tensor([1.0]))],
                         ["masks", "ious", "obj_ptrs", "object_score_logits"]),
        "memory_encoder": (MemoryEncoder(m), [("pix_feat", g(1, 256, 64, 64)), ("low_res_mask", g(1, 1, 256, 256) * 5), ("hard", torch.tensor([0.0]))],
                           ["maskmem_features"]),
        "memory_attention": (MemoryAttention(m), [("vision_features", g(1, 256, 64, 64)), ("memory", g(1, BANK, MEM)), ("memory_mask", bank_mask)],
                             ["pix_feat_with_mem"]),
    }
    for name, (mod, ins, outs) in parts.items():
        if only and name not in only:
            continue
        mod = mod.eval()
        ex = tuple(v for _, v in ins)
        with torch.no_grad():
            traced = torch.jit.trace(mod, ex)
            ref = mod(*ex)
        ref = ref if isinstance(ref, tuple) else (ref,)
        types = []
        for n, v in ins:
            if name == "image_encoder":  # an image in, so Swift hands over a pixel buffer; scale → 0 … 1
                types.append(ct.ImageType(name=n, shape=v.shape, scale=1 / 255.0, color_layout=ct.colorlayout.RGB))
            elif n == "sparse_prompt_embeddings":  # 2 tokens tracking or one click, 3 a box, up to a box + 2 clicks
                types.append(ct.TensorType(name=n, shape=ct.EnumeratedShapes(shapes=[[1, k, 256] for k in (3, 2, 4, 5)], default=[1, 3, 256])))
            else:
                types.append(ct.TensorType(name=n, shape=v.shape))
        ml = ct.convert(traced, inputs=types, outputs=[ct.TensorType(name=n) for n in outs],
                        minimum_deployment_target=ct.target.macOS14, compute_precision=ct.precision.FLOAT16)
        ml.author = "EdgeTAM (facebookresearch/EdgeTAM, Apache-2.0), exported by Tools/masklab/edgetam_export_swift.py"
        path = os.path.join(out, f"edgetam_swift_{name}.mlpackage")
        ml.save(path)
        ml = ct.models.MLModel(path, compute_units=ct.ComputeUnit.CPU_AND_GPU)
        if name == "image_encoder":
            from PIL import Image
            rgb = (ex[0][0].permute(1, 2, 0).numpy() * 255).round().astype(np.uint8)
            with torch.no_grad():
                ref = mod(torch.from_numpy(rgb.astype(np.float32) / 255).permute(2, 0, 1)[None])
            got = ml.predict({"image": Image.fromarray(rgb)})
        else:
            got = ml.predict({n: v.numpy() for n, v in ins})
        report[f"coreml_{name}"] = {n: {"max_abs_diff": float(np.abs(got[n] - r.numpy()).max()), "ref_abs_mean": float(r.abs().mean())}
                                    for n, r in zip(outs, ref)}
        size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(path) for f in fs)
        report[f"coreml_{name}"]["bytes"] = size
        print(name, report[f"coreml_{name}"], flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", default="", help="comma-separated parts to convert (default: all four)")
    ap.add_argument("--check-only", action="store_true", help="only the PyTorch checks of the rewritten modules")
    a = ap.parse_args()
    out = os.path.abspath(os.path.expanduser(a.out))
    os.makedirs(out, exist_ok=True)
    m = build()
    report = {}
    check_torch(m, report)
    if not a.check_only:
        json.dump(tables(m), open(os.path.join(out, "edgetam_swift_tables.json"), "w"))
        convert(m, out, report, [s for s in a.only.split(",") if s])
    json.dump(report, open(os.path.join(out, "export.json" if not a.only else f"export-{a.only.replace(',', '-')}.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
