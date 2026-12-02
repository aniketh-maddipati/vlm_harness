# SigLIP 2 image index: one embedding per preview, for Immich-style search (any wording → vector search).
#   ~/LuminaEvidence/venv-siglip/bin/python siglip_embed.py <hf model id> <thumbs dir> <out prefix> [batch=16]
# Writes <out>.npy (N × D, float16, L2-normalised) + <out>.json ({model, files, ms_per_photo, peak_mb, wall_s}).
# Runs on the Mac (PyTorch MPS); the model comes from the local Hugging Face cache, nothing is sent anywhere.
import json, os, sys, time, resource
import numpy as np, torch
from PIL import Image
from transformers import AutoModel, AutoProcessor

os.environ.setdefault('HF_HUB_OFFLINE', '1')
mid, thumbs, out = sys.argv[1:4]
bs = int(sys.argv[4]) if len(sys.argv) > 4 else 16
dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
t0 = time.time()
model = AutoModel.from_pretrained(mid, torch_dtype=torch.float16).to(dev).eval()
proc = AutoProcessor.from_pretrained(mid)
load_s = time.time() - t0
files = sorted(f for f in os.listdir(thumbs) if f.endswith('.jpg'))
embs, t1 = [], time.time()
with torch.no_grad():
    for i in range(0, len(files), bs):
        ims = [Image.open(os.path.join(thumbs, f)).convert('RGB') for f in files[i:i + bs]]
        x = proc(images=ims, return_tensors='pt').to(dev)
        e = model.get_image_features(pixel_values=x['pixel_values'].to(torch.float16))
        e = e.pooler_output if hasattr(e, 'pooler_output') else e
        embs.append(torch.nn.functional.normalize(e.float(), dim=-1).cpu().numpy().astype(np.float16))
        if i % (bs * 10) == 0: print(i, len(files), round(time.time() - t1, 1), 's', flush=True)
wall = time.time() - t1
E = np.concatenate(embs)
np.save(out + '.npy', E)
peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e6  # bytes on macOS → MB
mps = torch.mps.driver_allocated_memory() / 1e6 if dev == 'mps' else 0
json.dump({'model': mid, 'files': files, 'dim': int(E.shape[1]), 'ms_per_photo': round(wall * 1000 / len(files), 1), 'wall_s': round(wall, 1),
           'load_s': round(load_s, 1), 'peak_rss_mb': round(peak), 'mps_mb': round(mps), 'index_bytes': int(E.nbytes)}, open(out + '.json', 'w'), indent=1)
print(json.dumps({k: v for k, v in json.load(open(out + '.json')).items() if k != 'files'}))
