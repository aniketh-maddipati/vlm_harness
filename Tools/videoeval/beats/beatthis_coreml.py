"""Beat This! small0 -> Core ML, the model SkimBeatModel runs (TRUST.md "Bundled models").

    python -I beatthis_coreml.py OUT     # writes OUT/BeatThisSmall0-f32.mlpackage and -f16.mlpackage (f16 ships)

Needs: the code at ~/LuminaEvidence/venv-beatthis/src/beat_this (CPJKU/beat_this b95c8ab, MIT), the checkpoint at
~/LuminaEvidence/venv-beatthis/weights/small0.ckpt (sha256 6074be2c…7d47b), and torch 2.7 + coremltools 9.0 (newer torch
fails in coremltools 9.0's converter): ~/LuminaEvidence/venv-beatthis/env-convert. One fixed shape, [1, 1500, 128]
log-mel (30 s) -> beat and downbeat logits [1, 1500]; checked against torch on each compute unit. Two changes to the
model's code for the trace, same numbers: the rotary embedding without its cache, the sum head without its autocast.
Ship: copy BeatThisSmall0-f16.mlpackage over Models/BeatThisSmall0.mlpackage in the repo (without executorch_debug_handle_mapping.json)
and update its sha256s in docs/release/TRUST.md "Bundled models".
"""
import sys, glob
sys.path.insert(0, '/Users/aniketh/LuminaEvidence/venv-beatthis/src/beat_this')
import numpy as np, torch, coremltools as ct
from beat_this.inference import load_model
out = sys.argv[1]
# rotary embedding without its cache (the cache's slicing traces to shape tensors Core ML can't take as constants)
from rotary_embedding_torch import RotaryEmbedding
_orig = RotaryEmbedding.rotate_queries_or_keys
def _rot(self, t, seq_dim=None, offset=0, scale=None, inverse=False):
    assert seq_dim in (None, -2) and offset == 0 and scale is None and not inverse and self.default_seq_dim == -2
    n = t.shape[-2]
    f = torch.arange(n, dtype=torch.float32)[:, None] * self.freqs.float()[None, :]
    f = torch.stack((f, f), -1).flatten(-2)
    x = t.unflatten(-1, (-1, 2))
    rh = torch.stack((-x[..., 1], x[..., 0]), -1).flatten(-2)
    return t * f.cos() + rh * f.sin()
_re = RotaryEmbedding(32); _t = torch.randn(3, 4, 21, 32)
print('rotary same:', float((_orig(_re, _t) - _rot(_re, _t)).abs().max()), flush=True)
RotaryEmbedding.rotate_queries_or_keys = _rot
from beat_this.model.beat_tracker import SumHead
def _sum(self, x):
    y = self.beat_downbeat_lin(x)
    return {'beat': y[..., 0] + y[..., 1], 'downbeat': y[..., 1]}
SumHead.forward = _sum
m = load_model('/Users/aniketh/LuminaEvidence/venv-beatthis/weights/small0.ckpt', 'cpu').eval()
class W(torch.nn.Module):
    def __init__(s, m): super().__init__(); s.m = m
    def forward(s, x):
        y = s.m(x); return y['beat'], y['downbeat']
w = W(m).eval()
rng = np.random.default_rng(0)
x = torch.tensor(np.log1p(1000 * np.abs(rng.normal(0, 0.05, (1, 1500, 128)))), dtype=torch.float32)
with torch.no_grad():
    tr = torch.export.export(w, (x,)).run_decompositions({}); ref = [t.numpy() for t in w(x)]
for prec, name in [(ct.precision.FLOAT32, 'f32'), (ct.precision.FLOAT16, 'f16')]:
    ml = ct.convert(tr, inputs=[ct.TensorType(name='spect', shape=(1, 1500, 128))], outputs=[ct.TensorType(name='beat'), ct.TensorType(name='downbeat')],
                    convert_to='mlprogram', compute_precision=prec, minimum_deployment_target=ct.target.macOS15)
    ml.short_description = 'Beat This! small0 (CPJKU, MIT): beat and downbeat logits for 1500 frames (30 s) of 128-band log-mel at 50 fps'
    ml.save(f'{out}/BeatThisSmall0-{name}.mlpackage')
    for cu in [ct.ComputeUnit.CPU_ONLY, ct.ComputeUnit.ALL]:
        mm = ct.models.MLModel(f'{out}/BeatThisSmall0-{name}.mlpackage', compute_units=cu)
        o = mm.predict({'spect': x.numpy()})
        d = max(np.abs(o['beat'] - ref[0]).max(), np.abs(o['downbeat'] - ref[1]).max())
        print(name, cu, 'max |Δlogit|', float(d), flush=True)
