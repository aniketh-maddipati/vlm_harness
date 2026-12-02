"""lifteval labels: how much brighter the owner's own edit is than the camera's JPEG, in stops.

For each photo with an edit (the Lightroom CC catalog's own render, or an exported JPEG): both pictures at 512 px
in sRGB (sips converts the edit's Display P3), and the difference of their median luminance in stops from
mid-grey (the same reading as LookSignals' `exposure`), plus the difference of their log-mean. Also the edit's
Exposure2012 / Shadows2012 / Highlights2012 when known (the catalog's settings, or the export's embedded XMP).

    python3 -I Tools/lifteval/labels.py <evidence dir>     reads lr.json, mehendi.json, img/; writes labels.json, ref/
Measures only: photos and renders stay in the evidence folder.
"""
import json, math, os, re, subprocess, sys

import numpy as np
from PIL import Image

def stops(v):
    c = min(1.0, max(0.0, float(v)))
    lin = c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return max(-10.0, math.log2(max(lin, 1e-9) / 0.18))

def read(path):
    a = np.asarray(Image.open(path).convert("RGB"), dtype=np.float64) / 255.0
    y = 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]
    lin = np.where(y <= 0.04045, y / 12.92, ((y + 0.055) / 1.055) ** 2.4)
    return {"median": stops(float(np.median(y))), "logmean": float(np.mean(np.log2(np.maximum(lin, 1e-4) / 0.18)))}

XMP = re.compile(rb'crs:(Exposure2012|Shadows2012|Highlights2012|Whites2012|Blacks2012)="([^"]+)"')

def xmp(path):
    with open(path, "rb") as f:
        head = f.read(512 * 1024)
    return {k.decode(): v.decode() for k, v in XMP.findall(head)}

def main(d):
    os.makedirs(os.path.join(d, "ref"), exist_ok=True)
    out = {}
    for name in ("lr", "mehendi"):
        for e in json.load(open(os.path.join(d, name + ".json"))):
            cam = os.path.join(d, "img", e["id"] + ".jpg")
            if not os.path.exists(cam) or not os.path.exists(e["ref"]):
                continue                                    # not measured, or the catalog dropped its render
            ref = os.path.join(d, "ref", e["id"] + ".jpg")
            if not os.path.exists(ref):
                subprocess.run(["sips", "-s", "format", "jpeg", "-Z", "512", "-m", "/System/Library/ColorSync/Profiles/sRGB Profile.icc", e["ref"], "--out", ref],
                               check=True, capture_output=True)
            crs = e.get("crs") or xmp(e["ref"])
            c, r = read(cam), read(ref)
            out[e["id"]] = {"set": name, "cam": c, "edit": r,
                            "lift": round(r["median"] - c["median"], 3), "liftLog": round(r["logmean"] - c["logmean"], 3),
                            "crs": {k: crs.get(k) for k in ("Exposure2012", "Shadows2012", "Highlights2012", "Whites2012", "Blacks2012")}}
    json.dump(out, open(os.path.join(d, "labels.json"), "w"), indent=1)
    print(len(out), "labelled")

if __name__ == "__main__":
    main(sys.argv[1])
