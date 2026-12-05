import os, sys, numpy as np, torch, coremltools as ct
os.chdir('/Volumes/LuminaFactory/ref/EdgeTAM'); sys.path.insert(0,'.')
from sam2.build_sam import build_sam2_video_predictor
pred = build_sam2_video_predictor("configs/edgetam.yaml", "checkpoints/edgetam.pt", device=torch.device("cpu")).eval()
class Dec(torch.nn.Module):
    def __init__(s, m):
        super().__init__(); s.d=m.sam_mask_decoder; s.register_buffer('pe', m.sam_prompt_encoder.get_dense_pe().detach().clone())
    def forward(s, image_embeddings, sparse_prompt_embeddings, dense_prompt_embeddings, high_res_feat_0, high_res_feat_1):
        m,i,t,o = s.d(image_embeddings=image_embeddings, image_pe=s.pe, sparse_prompt_embeddings=sparse_prompt_embeddings,
                      dense_prompt_embeddings=dense_prompt_embeddings, multimask_output=True, repeat_image=False,
                      high_res_features=[high_res_feat_0, high_res_feat_1])
        return m,i,t,o
import coremltools.converters.mil.frontend.torch.ops as ops
_orig=ops._cast
def _cast(context, node, dtype, dtype_name):
    x = ops._get_inputs(context, node, expected=1)[0]
    if x.can_be_folded_to_const() and not isinstance(x.val, dtype) and np.size(x.val) == 1:
        context.add(ops.mb.const(val=dtype(np.asarray(x.val).reshape(-1)[0]), name=node.name), node.name); return
    return _orig(context, node, dtype, dtype_name)
ops._cast=_cast
d=Dec(pred).eval()
ex=(torch.randn(1,256,64,64),torch.randn(1,2,256),torch.randn(1,256,64,64),torch.randn(1,32,256,256),torch.randn(1,64,128,128))
with torch.no_grad():
    tr=torch.jit.trace(d,ex)
names=['image_embeddings','sparse_prompt_embeddings','dense_prompt_embeddings','high_res_feat_0','high_res_feat_1']
ml=ct.convert(tr,inputs=[ct.TensorType(name=n,shape=e.shape) for n,e in zip(names,ex)],
              outputs=[ct.TensorType(name=n) for n in ['low_res_multimasks','ious','sam_output_tokens','object_score_logits']],
              minimum_deployment_target=ct.target.macOS14, compute_precision=ct.precision.FLOAT16)
out='/Volumes/LuminaFactory/models/edgetam-coreml/edgetam_mask_decoder_video_v2.mlpackage'
ml.save(out)
ml2=ct.models.MLModel(out,compute_units=ct.ComputeUnit.CPU_AND_GPU)
o=ml2.predict({n:e.numpy() for n,e in zip(names,ex)})
with torch.no_grad(): t=d(*ex)
for k,v in zip(['low_res_multimasks','ious','sam_output_tokens','object_score_logits'],t):
    print(k, float(np.abs(o[k]-v.numpy()).mean()), float(v.abs().mean()))
