import CoreImage
import Foundation

/// The stage kernels, as Metal source compiled at first use with `CIKernel.kernels(withMetalString:)`
/// (macOS 14+; it takes `[[ stitchable ]]` kernels only). Source strings, not a `.ci.metal` file,
/// so the app target, the `lumina-render` SwiftPM tool and the probe all build the same kernels
/// with no compiler flags. Each function repeats a `LookMath` formula; `LookPipelineTests`
/// checks the two agree on flat patches.
///
/// Colour kernels only (one output pixel from the same pixel of each input); the blurs that feed
/// `lookTone`, `lookClarity` and `lookSharpen` are Core Image's own `CIGaussianBlur`.
nonisolated final class LookKernels: @unchecked Sendable {
    static let source = """
    #include <CoreImage/CoreImage.h>
    using namespace metal;

    static float lk_perc(float x, float invGamma) { return pow(max(0.0f, x), invGamma); }
    static float lk_lin(float p, float gamma) { return pow(max(0.0f, p), gamma); }
    static float lk_smooth(float e0, float e1, float x) {
        if (e1 <= e0) return x >= e1 ? 1.0f : 0.0f;
        float t = clamp((x - e0) / (e1 - e0), 0.0f, 1.0f);
        return t * t * (3.0f - 2.0f * t);
    }
    static float lk_exposure(float x, float g, float w) {
        if (x <= 0.0f) return x * g;
        if (x >= w) return w + (x - w) / g;
        float t = x / w;
        return w * g * t / (1.0f + (g - 1.0f) * t);
    }
    static float lk_cbrt(float x) { return x < 0.0f ? -pow(-x, 1.0f / 3.0f) : pow(x, 1.0f / 3.0f); }
    static float lk_curve(float p, float m, float a) {
        if (p <= 0.0f) return 0.0f;
        if (p >= 1.0f) return p;
        return p < m ? m * pow(p / m, a) : 1.0f - (1.0f - m) * pow((1.0f - p) / (1.0f - m), a);
    }

    // blacks (LookMath.blacks, LightCraft's form, MIT): F(v) = max(0, v + a·D(v)) on linear ProPhoto through the
    // sRGB curve, per channel and on luminance. d0, d1, d2 = D at the 12 knots; k = (a, perChannel, 0, 0)
    static float lk_srgbEnc(float l) { return l <= 0.0031308f ? 12.92f * max(0.0f, l) : 1.055f * pow(l, 1.0f / 2.4f) - 0.055f; }
    static float lk_srgbDec(float e) { return e <= 0.04045f ? e / 12.92f : pow((e + 0.055f) / 1.055f, 2.4f); }
    static float lk_blacksF(float v, float4 d0, float4 d1, float4 d2, float a) {
        float x[12] = {0.0f, 0.02f, 0.05f, 0.09f, 0.14f, 0.2f, 0.28f, 0.38f, 0.5f, 0.65f, 0.82f, 1.0f};
        float d[12] = {d0.x, d0.y, d0.z, d0.w, d1.x, d1.y, d1.z, d1.w, d2.x, d2.y, d2.z, d2.w};
        float dv = d[0];
        if (v >= 1.0f) { dv = 0.0f; } else if (v > 0.0f) {
            int i = 1;
            while (i < 11 && v > x[i]) i++;
            float f = (v - x[i - 1]) / (x[i] - x[i - 1]);
            dv = d[i - 1] + (d[i] - d[i - 1]) * f;
        }
        return max(0.0f, v + a * dv);
    }
    static float lk_blacksChannel(float l, float4 d0, float4 d1, float4 d2, float a) {
        return l < 0.0f ? l + lk_srgbDec(lk_blacksF(0.0f, d0, d1, d2, a)) : lk_srgbDec(lk_blacksF(lk_srgbEnc(l), d0, d1, d2, a));
    }
    // luma (linear), or perceptual luma when invGamma > 0: the images the blurs work on
    [[ stitchable ]] float4 lookLuma(coreimage::sample_t s, float4 lum, float invGamma) {
        float y = dot(s.rgb, lum.rgb);
        if (invGamma > 0.0f) y = lk_perc(y, invGamma);
        return float4(y, y, y, 1.0f);
    }

    // rawDevelop's base match (LookMath.baseMatch): a midtone curve on luma, then a colour mix.
    // r0, r1, r2 = the mix's rows; k = (lift, s, invGamma, gamma); d = (hiDesat, hiFrom, loDesat, loBelow)
    [[ stitchable ]] float4 lookBase(coreimage::sample_t s, float4 r0, float4 r1, float4 r2, float4 k, float4 lum, float4 d) {
        float y = dot(s.rgb, lum.rgb);
        float g = 1.0f;
        if (y > 1e-6f) {
            float p = lk_perc(y, k.z);
            float pc = clamp(p, 0.0f, 1.0f);
            g = lk_lin(p + k.x * p * (1.0f - pc) + k.y * p * (1.0f - pc) * (pc - 0.5f), k.w) / y;
        }
        float3 t = s.rgb * g;
        float3 m = float3(dot(t, r0.rgb), dot(t, r1.rgb), dot(t, r2.rgb));
        if (d.x != 0.0f || d.z != 0.0f) {
            float ym = dot(m, lum.rgb);
            float pc = clamp(lk_perc(ym, k.z), 0.0f, 1.0f);
            float hi = clamp((pc - d.y) / max(1e-3f, 1.0f - d.y), 0.0f, 1.0f);
            float lo = clamp((d.w - pc) / max(1e-3f, d.w), 0.0f, 1.0f);
            float keep = clamp(1.0f - d.x * hi * hi - d.z * lo * lo, 0.0f, 1.0f);
            m = float3(ym) + (m - float3(ym)) * keep;
        }
        return float4(m, s.a);
    }

    // profile: the camera profile (LookMath.profile). hsm = the hue/sat table as an image hue px wide,
    // sat × val px high (row = v * sat + s), rgb = (hueShift degrees, satScale, valScale); curve = nodes × 1 px,
    // r = the curve; read at texel centres and mixed here. r0..r2 = the mix's rows; k = (2^exposure, invGamma,
    // gamma, nodes − 1); d = (hue, sat, val, 0).
    [[ stitchable ]] float4 lookProfile(coreimage::sampler src, coreimage::sampler hsm, coreimage::sampler curve,
                                        float4 r0, float4 r1, float4 r2, float4 k, float4 d, float4 lf, float4 lum) {
        float4 s0 = src.sample(src.coord());
        // d.w: LookMath.Profile.offset (Exposure's black level, below 0); lf = (lift, centre, width, 0): the
        // shadow lift above 0, a bump in log2 of the pixel's linear luma (LookMath.Profile.lift)
        float ly = log2(max(dot(s0.rgb, lum.rgb), 6.103515625e-05f));
        float bz = (ly - lf.y) / max(lf.z, 1e-3f);
        float3 t = s0.rgb * k.x + d.w + lf.x * exp(-bz * bz);
        float3 x = float3(dot(t, r0.rgb), dot(t, r1.rgb), dot(t, r2.rgb));
        const float3x3 toPP = float3x3(float3(0.5293458759317613f, 0.0983743638449671f, 0.01688317839798025f),
                                       float3(0.330072797941936f, 0.8734610679819278f, 0.1176724654297775f),
                                       float3(0.14058131638228086f, 0.0281646251213536f, 0.8654443236645497f));
        const float3x3 toSRGB = float3x3(float3(2.0340761471876716f, -0.2288133847303624f, -0.008569742917820058f),
                                         float3(-0.7273342302651498f, 1.2317301146832054f, -0.15328658603088974f),
                                         float3(-0.30674186565349915f, -0.0029168024220968514f, 1.1618563753638784f));
        float3 pp = max(toPP * x, float3(0.0f));
        float v = max(pp.r, max(pp.g, pp.b));
        float mn = min(pp.r, min(pp.g, pp.b));
        float dd = v - mn;
        float sat = v > 0.0f ? dd / max(v, 1e-12f) : 0.0f;
        float h = 0.0f;
        if (dd > 0.0f) {
            if (v == pp.r) h = (pp.g - pp.b) / dd;
            else if (v == pp.g) h = 2.0f + (pp.b - pp.r) / dd;
            else h = 4.0f + (pp.r - pp.g) / dd;
            if (h < 0.0f) h += 6.0f;
        }
        // the table: trilinear, hue wrapping, sat and value clamped
        float nh = d.x, ns = d.y, nv = d.z;
        float hf = (h - 6.0f * floor(h / 6.0f)) * nh / 6.0f;
        float h0 = floor(hf);
        float hw = hf - h0;
        h0 = fmod(h0 + nh, nh);
        float h1 = fmod(h0 + 1.0f, nh);
        float s0i = 0.0f, s1i = 0.0f, sw = 0.0f;
        if (ns > 1.0f) {
            float sf = clamp(sat, 0.0f, 1.0f) * (ns - 1.0f);
            s0i = min(floor(sf), ns - 2.0f); sw = sf - s0i; s1i = min(s0i + 1.0f, ns - 1.0f);
        }
        float vEnc = pow(clamp(v, 0.0f, 1.0f), k.y);
        float v0i = 0.0f, v1i = 0.0f, vw = 0.0f;
        if (nv > 1.0f) {
            float vf = clamp(vEnc, 0.0f, 1.0f) * (nv - 1.0f);
            v0i = min(floor(vf), nv - 2.0f); vw = vf - v0i; v1i = v0i + 1.0f;
        }
        float3 c00 = mix(hsm.sample(hsm.transform(float2(h0 + 0.5f, v0i * ns + s0i + 0.5f))).rgb, hsm.sample(hsm.transform(float2(h1 + 0.5f, v0i * ns + s0i + 0.5f))).rgb, hw);
        float3 c01 = mix(hsm.sample(hsm.transform(float2(h0 + 0.5f, v0i * ns + s1i + 0.5f))).rgb, hsm.sample(hsm.transform(float2(h1 + 0.5f, v0i * ns + s1i + 0.5f))).rgb, hw);
        float3 e = mix(c00, c01, sw);
        if (nv > 1.0f) {
            float3 c10 = mix(hsm.sample(hsm.transform(float2(h0 + 0.5f, v1i * ns + s0i + 0.5f))).rgb, hsm.sample(hsm.transform(float2(h1 + 0.5f, v1i * ns + s0i + 0.5f))).rgb, hw);
            float3 c11 = mix(hsm.sample(hsm.transform(float2(h0 + 0.5f, v1i * ns + s1i + 0.5f))).rgb, hsm.sample(hsm.transform(float2(h1 + 0.5f, v1i * ns + s1i + 0.5f))).rgb, hw);
            e = mix(e, mix(c10, c11, sw), vw);
        }
        float h2 = h + e.r * (6.0f / 360.0f);
        float s2 = min(sat * e.g, 1.0f);
        float v2 = v * e.b;
        float hh = h2 - 6.0f * floor(h2 / 6.0f);
        if (hh < 0.0f) hh += 6.0f;
        float fi = floor(hh);
        float f = hh - fi;
        int i = int(fi) % 6;
        float pq = v2 * (1.0f - s2), q = v2 * (1.0f - s2 * f), tt = v2 * (1.0f - s2 * (1.0f - f));
        float3 o;
        if (i == 0) o = float3(v2, tt, pq); else if (i == 1) o = float3(q, v2, pq); else if (i == 2) o = float3(pq, v2, tt);
        else if (i == 3) o = float3(pq, q, v2); else if (i == 4) o = float3(tt, pq, v2); else o = float3(v2, pq, q);
        x = toSRGB * o;
        // the tone curve, RGBTone, in perceptual space (signed)
        float3 per = sign(x) * pow(abs(x), float3(k.y));
        float mx = max(per.r, max(per.g, per.b));
        float lo = min(per.r, min(per.g, per.b));
        float span = mx - lo;
        float n1 = k.w;
        float xm = clamp(mx, 0.0f, 1.0f) * n1, xl = clamp(lo, 0.0f, 1.0f) * n1;
        float im = min(floor(xm), n1 - 1.0f), il = min(floor(xl), n1 - 1.0f);
        float tmx = mix(curve.sample(curve.transform(float2(im + 0.5f, 0.5f))).r, curve.sample(curve.transform(float2(im + 1.5f, 0.5f))).r, xm - im) + max(0.0f, mx - 1.0f) + min(0.0f, mx);
        float tlo = mix(curve.sample(curve.transform(float2(il + 0.5f, 0.5f))).r, curve.sample(curve.transform(float2(il + 1.5f, 0.5f))).r, xl - il) + max(0.0f, lo - 1.0f) + min(0.0f, lo);
        float3 out = span > 1e-9f ? tlo + (tmx - tlo) * ((per - lo) / span) : float3(tmx);
        return float4(sign(out) * pow(abs(out), float3(k.z)), s0.a);
    }

    // exposure: a scene gain seen through a sigmoid tone curve (LookMath.exposure). k = (gain G, white w)
    [[ stitchable ]] float4 lookExposure(coreimage::sample_t s, float2 k) {
        return float4(lk_exposure(s.r, k.x, k.y), lk_exposure(s.g, k.x, k.y), lk_exposure(s.b, k.x, k.y), s.a);
    }

    // whiteBalance: per-channel scene gains through the tone curve. g = the gains, k = (white, 0)
    [[ stitchable ]] float4 lookWhiteBalance(coreimage::sample_t s, float4 g, float2 k) {
        return float4(lk_exposure(s.r, g.r, k.x), lk_exposure(s.g, g.g, k.x), lk_exposure(s.b, g.b, k.x), s.a);
    }

    // whitesBlacks (wb = ones). wb = per-channel gains;
    // wbk = (whitesAmt, blacksAmt, whitesPower, blacksPower); gam = (invGamma, gamma)
    [[ stitchable ]] float4 lookPre(coreimage::sample_t s, float4 wb, float4 wbk, float2 gam) {
        float3 c = s.rgb * wb.rgb;
        if (wbk.x != 0.0f || wbk.y != 0.0f) {
            float3 p = pow(max(float3(0.0f), c), float3(gam.x));
            float3 pc = clamp(p, 0.0f, 1.0f);
            float3 q = p - wbk.y * pow(1.0f - pc, float3(wbk.w)) + wbk.x * pow(pc, float3(wbk.z));
            c = pow(max(float3(0.0f), q), float3(gam.y));
        }
        return float4(c, s.a);
    }

    [[ stitchable ]] float4 lookBlacks(coreimage::sample_t s, float4 d0, float4 d1, float4 d2, float4 k) {
        float3x3 toPro = float3x3(float3(0.529345908f, 0.098374379f, 0.016883188f),
                                  float3(0.330072837f, 0.873460924f, 0.117672476f),
                                  float3(0.140581255f, 0.028164697f, 0.865444335f));
        float3x3 fromPro = float3x3(float3(2.034076081f, -0.22881345f, -0.008569752f),
                                    float3(-0.727334443f, 1.231730369f, -0.153286622f),
                                    float3(-0.306741639f, -0.002916919f, 1.161856374f));
        float3 p = toPro * s.rgb;
        float y = dot(p, float3(0.2880402f, 0.7118741f, 0.0000857f));
        float ratio = (y > 1e-6f && y <= 1.0f) ? lk_blacksChannel(y, d0, d1, d2, k.x) / y : 1.0f;
        float3 per = float3(lk_blacksChannel(p.x, d0, d1, d2, k.x), lk_blacksChannel(p.y, d0, d1, d2, k.x),
                            lk_blacksChannel(p.z, d0, d1, d2, k.x));
        float3 o = k.y * per + (1.0f - k.y) * p * ratio;
        return float4(fromPro * o, s.a);
    }

    // tone: a local exposure through the tone curve (LookMath.toneGain + exposure). base = blurred
    // linear luma. sh = (shadowsStops, tau, shadows normaliser, highlights normaliser) with the
    // normalisers from the photo's anchor; hl = (highlightsStops, knee, white, detailGain);
    // hc = (log2 chroma at full mask, lo, hi, satMax), LookMath.toneChroma (x 0 = off)
    [[ stitchable ]] float4 lookTone(coreimage::sample_t s, coreimage::sample_t base, float4 sh, float4 hl, float2 gam, float4 lum, float4 hc) {
        float ps = lk_perc(base.r * sh.z, gam.x);
        float ph = lk_perc(base.r * sh.w, gam.x);
        float g = exp2(sh.x * exp(-ps / max(0.01f, sh.y)) + hl.x * min(1.0f, ph / max(0.01f, hl.y)));
        float d = 1.0f;
        if (fabs(hl.w - 1.0f) > 1e-9f) {
            float y = dot(s.rgb, lum.rgb);
            d = pow(max(1e-6f, y) / max(1e-6f, base.r), hl.w - 1.0f);
        }
        float3 o = float3(lk_exposure(s.r * d, g, hl.z), lk_exposure(s.g * d, g, hl.z), lk_exposure(s.b * d, g, hl.z));
        if (hc.x != 0.0f) {
            float c = exp2(hc.x * lk_smooth(hc.y, hc.z, lk_perc(base.r, gam.x)));
            float y = dot(o, lum.rgb), spread = y - min(o.r, min(o.g, o.b));
            if (spread > 1e-9f) c = min(c, max(1.0f, hc.w * max(0.0f, y) / spread));
            o = y + (o - y) * c;
        }
        return float4(o, s.a);
    }

    // contrast: k = (midpoint, slope a, lumaMix, 0)
    [[ stitchable ]] float4 lookContrast(coreimage::sample_t s, float4 k, float2 gam, float4 lum) {
        float3 per = float3(lk_lin(lk_curve(lk_perc(s.r, gam.x), k.x, k.y), gam.y),
                            lk_lin(lk_curve(lk_perc(s.g, gam.x), k.x, k.y), gam.y),
                            lk_lin(lk_curve(lk_perc(s.b, gam.x), k.x, k.y), gam.y));
        float y = dot(s.rgb, lum.rgb);
        float ratio = y > 1e-9f ? lk_lin(lk_curve(lk_perc(y, gam.x), k.x, k.y), gam.y) / y : 1.0f;
        float3 byLuma = s.rgb * ratio;
        return float4(mix(per, byLuma, k.z), s.a);
    }

    // colour: k1 = (satFactor, vibranceAmt, chromaMax, taper = 1 - vibranceFloor), k2 = (skinHue, skinWidth, skinProtect (0 below 0), bw)
    [[ stitchable ]] float4 lookColour(coreimage::sample_t s, float4 k1, float4 k2) {
        float3 c = s.rgb;
        float l = lk_cbrt(0.4122214708f * c.r + 0.5363325363f * c.g + 0.0514459929f * c.b);
        float m = lk_cbrt(0.2119034982f * c.r + 0.6806995451f * c.g + 0.1073969566f * c.b);
        float sc = lk_cbrt(0.0883024619f * c.r + 0.2817188376f * c.g + 0.6299787005f * c.b);
        float L = 0.2104542553f * l + 0.7936177850f * m - 0.0040720468f * sc;
        float A = 1.9779984951f * l - 2.4285922050f * m + 0.4505937099f * sc;
        float B = 0.0259040371f * l + 0.7827717662f * m - 0.8086757660f * sc;
        float C = length(float2(A, B));
        if (C <= 1e-9f) return s;
        float f;
        if (k2.w > 0.5f) { f = 0.0f; }
        else {
            float h = atan2(B, A) * 57.29577951308232f;
            if (h < 0.0f) h += 360.0f;
            float dh = fmod(fabs(h - k2.x), 360.0f);
            if (dh > 180.0f) dh = 360.0f - dh;
            float skin = exp(-pow(dh / max(1e-6f, k2.y), 2.0f));
            float protect = 1.0f - k2.z * skin;
            float vib = max(0.0f, 1.0f + k1.y * (1.0f - k1.w * min(1.0f, C / k1.z)) * protect);
            f = k1.x * vib;
        }
        A *= f; B *= f;
        float l_ = L + 0.3963377774f * A + 0.2158037573f * B;
        float m_ = L - 0.1055613458f * A - 0.0638541728f * B;
        float s_ = L - 0.0894841775f * A - 1.2914855480f * B;
        float l3 = l_ * l_ * l_, m3 = m_ * m_ * m_, s3 = s_ * s_ * s_;
        float3 o = float3(4.0767416621f * l3 - 3.3077115913f * m3 + 0.2309699292f * s3,
                          -1.2684380046f * l3 + 2.6097574011f * m3 - 0.3413193965f * s3,
                          -0.0041960863f * l3 - 0.7034186147f * m3 + 1.7076147010f * s3);
        return float4(max(float3(0.0f), o), s.a);
    }

    // clarity: base = blurred perceptual luma. k = (amount, midtonePower, 0, 0)
    [[ stitchable ]] float4 lookClarity(coreimage::sample_t s, coreimage::sample_t base, float4 k, float2 gam, float4 lum) {
        float y = dot(s.rgb, lum.rgb);
        float q = lk_perc(y, gam.x);
        float mid = 1.0f - pow(fabs(2.0f * clamp(q, 0.0f, 1.0f) - 1.0f), k.y);
        float q2 = max(0.0f, q + k.x * (q - base.r) * mid);
        float ratio = y > 1e-9f ? lk_lin(q2, gam.y) / y : 1.0f;
        return float4(s.rgb * ratio, s.a);
    }

    // sharpen: blur = blurred perceptual luma. k = (amount, threshold, 0, 0)
    [[ stitchable ]] float4 lookSharpen(coreimage::sample_t s, coreimage::sample_t blur, float4 k, float2 gam, float4 lum) {
        float y = dot(s.rgb, lum.rgb);
        float q = lk_perc(y, gam.x);
        float hp = q - blur.r;
        float mask = lk_smooth(k.y, 2.0f * k.y, fabs(hp));
        float q2 = max(0.0f, q + k.x * hp * mask);
        float ratio = y > 1e-9f ? lk_lin(q2, gam.y) / y : 1.0f;
        return float4(s.rgb * ratio, s.a);
    }

    // outputTransform's sigmoid mapper (LookMath.DisplayMapper): inset, the shoulder per channel in log2
    // around mid grey, the hue put back, outset, 0…1. r0…r2 = the inset's rows, o0…o2 = the outset's;
    // k = (kneeEV, maxEV, stops from the knee to white, hueKeep)
    [[ stitchable ]] float4 lookDisplay(coreimage::sample_t s, float4 r0, float4 r1, float4 r2, float4 o0, float4 o1, float4 o2, float4 k) {
        float top = 0.18f * exp2(k.y), knee = 0.18f * exp2(k.x);
        float3 x = min(float3(dot(s.rgb, r0.rgb), dot(s.rgb, r1.rgb), dot(s.rgb, r2.rgb)), float3(top));
        float3 p = x;
        for (int i = 0; i < 3; i++) {
            if (x[i] > knee) {
                float u = (log2(x[i] / 0.18f) - k.x) / (k.y - k.x);
                p[i] = 0.18f * exp2(k.x + k.z * (1.0f - pow(max(0.0f, 1.0f - u), (k.y - k.x) / k.z)));
            }
        }
        float xmax = max(x.r, max(x.g, x.b)), xmin = min(x.r, min(x.g, x.b));
        float pmax = max(p.r, max(p.g, p.b)), pmin = min(p.r, min(p.g, p.b));
        float span = xmax - xmin;
        if (span > 1e-6f) p = mix(p, float3(pmin) + (x - float3(xmin)) * ((pmax - pmin) / span), k.w);
        float3 o = float3(dot(p, o0.rgb), dot(p, o1.rgb), dot(p, o2.rgb));
        return float4(clamp(o, 0.0f, 1.0f), s.a);
    }

    // outputTransform's hueClamp mapper (LookMath.hueClamp): the clamp inside white; past it, in perceptual
    // space, the largest channel to 1, the smallest to min(itself, 1), the middle kept between them.
    // k.x = 1 / perceptualGamma
    [[ stitchable ]] float4 lookHueClamp(coreimage::sample_t s, float2 k) {
        float3 x = max(s.rgb, float3(0.0f));
        float mx = max(x.r, max(x.g, x.b));
        if (mx <= 1.0f) return float4(x, s.a);
        float3 p = pow(x, float3(k.x));
        float pmx = max(p.r, max(p.g, p.b)), pmn = min(p.r, min(p.g, p.b)), lo = min(pmn, 1.0f), span = pmx - pmn;
        float3 q = span > 1e-9f ? float3(lo) + (1.0f - lo) * ((p - float3(pmn)) / span) : float3(1.0f);
        return float4(pow(q, float3(1.0f / k.x)), s.a);
    }

    // Argument echo (tests only): what each parameter slot receives, in the layouts the stages use.
    [[ stitchable ]] float4 lookEcho442(coreimage::sample_t s, float4 a, float4 b, float2 c) {
        return float4(s.r + 1000.0f * a.x + 1000000.0f * b.x, a.y + 1000.0f * b.y + 1000000.0f * c.x, a.z + 1000.0f * b.z + 1000000.0f * c.y, a.w + 1000.0f * b.w);
    }
    [[ stitchable ]] float4 lookEcho44(coreimage::sample_t s, float4 a, float4 b) {
        return float4(s.r + 1000.0f * a.x + 1000000.0f * b.x, a.y + 1000.0f * b.y, a.z + 1000.0f * b.z, a.w + 1000.0f * b.w);
    }
    [[ stitchable ]] float4 lookEcho424(coreimage::sample_t s, float4 a, float2 b, float4 c) {
        return float4(s.r + 1000.0f * a.x + 1000000.0f * c.x, a.y + 1000.0f * b.x + 1000000.0f * c.y, a.z + 1000.0f * b.y + 1000000.0f * c.z, a.w + 1000.0f * c.w);
    }
    """

    /// The kernels of the stages added or re-formed after the first twelve sliders (the vignette
    /// with its shape, the tone curve, the colour mixer, colour grading). A source of their own, compiled with
    /// `source`'s helpers plus the ones here: the kernels in `source` stay what they were, so a
    /// look that uses none of the new keys (and no `vig`, whose form changed on 2026-10-05)
    /// compiles and runs exactly the programs it did before.
    static let moreSource = """

    // video bases (LookMath.videoBase): a clip's code values into the working space. The base's curve to scene
    // light, the gamut matrix (rows m0, m1, m2), the gains (white balance × 2^ev, per channel, g), the shared
    // tone map (Skim's SL3T at the S-Log3 code of scene light, sRGB-decoded); Rec.709: the OETF undone, the
    // gain, the OETF again, sRGB-decoded.
    // k = (mode 0 slog3 · 1 hlg · 2 rec709 · 3 appleLog · 4 fLog · 5 fLog2 · 6 vLog, 0, narrow range 0/1, HLG grey scale)
    // One function, no helpers of its own (moreSource's kernels add nothing to the shared header).
    [[ stitchable ]] float4 lookVideoBase(coreimage::sample_t s, float4 m0, float4 m1, float4 m2, float4 k, float4 g) {
        const float t[33] = {0.0000f, 0.0225f, 0.0459f, 0.0709f, 0.0984f, 0.1292f, 0.1631f, 0.1996f, 0.2387f, 0.2810f, 0.3268f,
                             0.3766f, 0.4301f, 0.4876f, 0.5500f, 0.6167f, 0.6851f, 0.7530f, 0.8170f, 0.8740f, 0.9223f, 0.9604f,
                             0.9866f, 1.0000f, 1.0000f, 1.0000f, 1.0000f, 1.0000f, 1.0000f, 1.0000f, 1.0000f, 1.0000f, 1.0000f};
        float3 v = s.rgb;
        if (k.z > 0.5f) v = (v * 1023.0f - 64.0f) / 876.0f;
        float3 o;
        if (k.x > 1.5f && k.x < 2.5f) {
            // Rec.709: the OETF undone, the gain, the OETF again, the sRGB decode
            for (int i = 0; i < 3; i++) {
                float e = v[i], l = e < 0.081f ? e / 4.5f : pow((e + 0.099f) / 1.099f, 1.0f / 0.45f);
                l *= g[i];
                o[i] = lk_srgbDec(l < 0.018f ? 4.5f * l : 1.099f * pow(l, 0.45f) - 0.099f);
            }
            return float4(o, s.a);
        }
        float3 x;
        for (int i = 0; i < 3; i++) {
            float e = v[i], r;
            if (k.x < 0.5f) {                     // S-Log3
                float c = e * 1023.0f;
                r = c >= 171.2102946929f ? pow(10.0f, (c - 420.0f) / 261.5f) * 0.19f - 0.01f : (c - 95.0f) * 0.01125f / (171.2102946929f - 95.0f);
            } else if (k.x < 1.5f) {              // HLG
                r = (e <= 0.5f ? max(0.0f, e) * max(0.0f, e) / 3.0f : (exp((e - 0.55991073f) / 0.17883277f) + 0.28466892f) / 12.0f) * k.w;
            } else if (k.x < 3.5f) {              // Apple Log
                r = e < 0.2085553f ? sqrt(max(0.0f, e) / 47.28711236f) - 0.05641088f : pow(2.0f, (e - 0.69336945f) / 0.08550479f) - 0.00964052f;
            } else if (k.x < 5.5f) {              // F-Log (4), F-Log2 (5)
                bool two = k.x > 4.5f;
                float a = two ? 5.555556f : 0.555556f, b = two ? 0.064829f : 0.009468f, c = two ? 0.245281f : 0.344676f, d = two ? 0.384316f : 0.790453f;
                float ee = two ? 8.799461f : 8.735631f, f = 0.092864f, cut1 = two ? 0.000889f : 0.00089f;
                r = e >= ee * cut1 + f ? (pow(10.0f, (e - d) / c) - b) / a : (e - f) / ee;
            } else {                              // V-Log
                r = e < 0.181f ? (e - 0.125f) / 5.6f : pow(10.0f, (e - 0.598206f) / 0.241514f) - 0.00873f;
            }
            x[i] = r;
        }
        float3 y = float3(dot(x, m0.rgb), dot(x, m1.rgb), dot(x, m2.rgb)) * g.rgb;
        for (int i = 0; i < 3; i++) {
            // the shared tone map: Skim's SL3T at the S-Log3 code of scene light, sRGB-decoded
            float sx = y[i];
            float code = sx >= 0.01125f ? (420.0f + log10((sx + 0.01f) / 0.19f) * 261.5f) / 1023.0f : (sx * (171.2102946929f - 95.0f) / 0.01125f + 95.0f) / 1023.0f;
            float p = clamp(code, 0.0f, 1.0f) * 32.0f;
            int j = min(31, int(floor(p)));
            float f = p - float(j);
            o[i] = lk_srgbDec(t[j] + (t[j + 1] - t[j]) * f);
        }
        return float4(o, s.a);
    }

    // sky blue (LookMath.skyBlue, the `blu` key inside a mask; LookSky). In Oklab, L held: the hue turned
    // toward the target, then chroma raised toward a cap along the target hue.
    // k1 = (amount 0…1, target hue in degrees, capShare, 0), k2 = (cuspL, cuspC, turnFull, turnNone), k3 = (greyFull, greyNone, 0, 0)
    [[ stitchable ]] float4 lookSkyBlue(coreimage::sample_t s, float4 k1, float4 k2, float4 k3) {
        float3 c = s.rgb;
        float l = lk_cbrt(0.4122214708f * c.r + 0.5363325363f * c.g + 0.0514459929f * c.b);
        float m = lk_cbrt(0.2119034982f * c.r + 0.6806995451f * c.g + 0.1073969566f * c.b);
        float sc = lk_cbrt(0.0883024619f * c.r + 0.2817188376f * c.g + 0.6299787005f * c.b);
        float L = 0.2104542553f * l + 0.7936177850f * m - 0.0040720468f * sc;
        float A = 1.9779984951f * l - 2.4285922050f * m + 0.4505937099f * sc;
        float B = 0.0259040371f * l + 0.7827717662f * m - 0.8086757660f * sc;
        float C = length(float2(A, B));
        float turn = 0.0f;
        if (C > 1e-9f) {
            float dh = fmod(k1.y - atan2(B, A) * 57.29577951308232f, 360.0f);
            if (dh > 180.0f) dh -= 360.0f; else if (dh <= -180.0f) dh += 360.0f;
            turn = 1.0f - lk_smooth(k2.z, k2.w, fabs(dh));
            float r = k1.x * turn * dh * 0.017453292519943295f;
            float cr = cos(r), sr = sin(r);
            float A2 = A * cr - B * sr; B = A * sr + B * cr; A = A2;
        }
        float lc = clamp(L, 0.0f, 1.0f);
        float cap = k1.z * (lc <= k2.x ? k2.y * lc / k2.x : k2.y * (1.0f - lc) / (1.0f - k2.x));
        float add = k1.x * max(turn, 1.0f - lk_smooth(k3.x, k3.y, C)) * max(0.0f, cap - length(float2(A, B)));
        float ht = k1.y * 0.017453292519943295f;
        A += add * cos(ht); B += add * sin(ht);
        float l_ = L + 0.3963377774f * A + 0.2158037573f * B;
        float m_ = L - 0.1055613458f * A - 0.0638541728f * B;
        float s_ = L - 0.0894841775f * A - 1.2914855480f * B;
        l = l_ * l_ * l_; m = m_ * m_ * m_; sc = s_ * s_ * s_;
        float3 o = float3(4.0767416621f * l - 3.3077115913f * m + 0.2309699292f * sc,
                          -1.2684380046f * l + 2.6097574011f * m - 0.3413193965f * sc,
                          -0.0041960863f * l - 0.7034186147f * m + 1.7076147010f * sc);
        return float4(max(o, float3(0.0f)), s.a);
    }

    // vignette (LookMath.vignette: the amount and its four shape sliders). k = (amountStops, edge0, edge1, highlights kept 0…1),
    // sh = (sx·2/width, sy·2/height, power, 1/corner distance), hl = (highlightsPower, invGamma, 0, 0), c = centre in pixels
    [[ stitchable ]] float4 lookVignette(coreimage::sample_t s, float4 k, float4 sh, float4 hl, float4 lum, float2 c, coreimage::destination dest) {
        float2 uv = fabs(dest.coord() - c) * sh.xy;
        float d = pow(pow(uv.x, sh.z) + pow(uv.y, sh.z), 1.0f / sh.z) * sh.w;
        float e = k.x * lk_smooth(k.y, k.z, d);
        if (k.w > 0.0f) {
            float p = clamp(lk_perc(dot(s.rgb, lum.rgb), hl.y), 0.0f, 1.0f);
            e *= 1.0f - k.w * pow(p, hl.x);
        }
        return float4(s.rgb * exp2(e), s.a);
    }

    // curve: the tone curve as a lookup per channel (LookMath.curve). lut = nodes × 1 px, its r, g, b the three
    // tables at p = i / (nodes − 1); read at texel centres and mixed here, so the sampler's own filter does
    // not matter. k = (invGamma, gamma, nodes − 1, 0). Above white the curve goes on at slope 1.
    [[ stitchable ]] float4 lookCurve(coreimage::sampler src, coreimage::sampler lut, float4 k) {
        float4 s = src.sample(src.coord());
        float3 p = pow(max(float3(0.0f), s.rgb), float3(k.x));
        float3 x = clamp(p, 0.0f, 1.0f) * k.z;
        float3 i = min(floor(x), float3(k.z - 1.0f));
        float3 f = x - i;
        float3 lo = float3(lut.sample(lut.transform(float2(i.r + 0.5f, 0.5f))).r, lut.sample(lut.transform(float2(i.g + 0.5f, 0.5f))).g, lut.sample(lut.transform(float2(i.b + 0.5f, 0.5f))).b);
        float3 hi = float3(lut.sample(lut.transform(float2(i.r + 1.5f, 0.5f))).r, lut.sample(lut.transform(float2(i.g + 1.5f, 0.5f))).g, lut.sample(lut.transform(float2(i.b + 1.5f, 0.5f))).b);
        float3 q = mix(lo, hi, f) + max(float3(0.0f), p - 1.0f);
        return float4(pow(max(float3(0.0f), q), float3(k.y)), s.a);
    }

    // mixer: hue, saturation, luminance per colour band, in Oklab (LookMath.mixer). cA, cB = the eight band
    // centres (degrees, ascending); hA, hB = the bands' hue turns in degrees; sA, sB = their chroma changes
    // (factor − 1); lA, lB = their lightness changes (factor − 1 at full chroma); k = (luminanceChromaKnee, 0, 0, 0)
    [[ stitchable ]] float4 lookMixer(coreimage::sample_t s, float4 cA, float4 cB, float4 hA, float4 hB, float4 sA, float4 sB, float4 lA, float4 lB, float4 k) {
        float3 c = s.rgb;
        float l = lk_cbrt(0.4122214708f * c.r + 0.5363325363f * c.g + 0.0514459929f * c.b);
        float m = lk_cbrt(0.2119034982f * c.r + 0.6806995451f * c.g + 0.1073969566f * c.b);
        float sc = lk_cbrt(0.0883024619f * c.r + 0.2817188376f * c.g + 0.6299787005f * c.b);
        float L = 0.2104542553f * l + 0.7936177850f * m - 0.0040720468f * sc;
        float A = 1.9779984951f * l - 2.4285922050f * m + 0.4505937099f * sc;
        float B = 0.0259040371f * l + 0.7827717662f * m - 0.8086757660f * sc;
        float C = length(float2(A, B));
        if (C <= max(1e-9f, 1e-6f * fabs(L))) return s;
        float h = atan2(B, A) * 57.29577951308232f;
        if (h < 0.0f) h += 360.0f;
        float cen[8] = { cA.x, cA.y, cA.z, cA.w, cB.x, cB.y, cB.z, cB.w };
        float dh[8] = { hA.x, hA.y, hA.z, hA.w, hB.x, hB.y, hB.z, hB.w };
        float ds[8] = { sA.x, sA.y, sA.z, sA.w, sB.x, sB.y, sB.z, sB.w };
        float dl[8] = { lA.x, lA.y, lA.z, lA.w, lB.x, lB.y, lB.z, lB.w };
        int i = 7;
        for (int n = 0; n < 8; n++) { if (h >= cen[n]) i = n; }
        int j = i == 7 ? 0 : i + 1;
        float hi = cen[j], hh = h;
        if (j == 0) { hi += 360.0f; if (h < cen[i]) hh += 360.0f; }
        float t = clamp((hh - cen[i]) / max(1e-3f, hi - cen[i]), 0.0f, 1.0f);
        float w = t * t * (3.0f - 2.0f * t);
        float turn = mix(dh[i], dh[j], w) * 0.017453292519943295f;
        float sat = max(0.0f, 1.0f + mix(ds[i], ds[j], w));
        float L2 = max(0.0f, L * (1.0f + mix(dl[i], dl[j], w) * C / (C + k.x)));
        float cs = cos(turn), sn = sin(turn);
        float A2 = (A * cs - B * sn) * sat, B2 = (A * sn + B * cs) * sat;
        float l_ = L2 + 0.3963377774f * A2 + 0.2158037573f * B2;
        float m_ = L2 - 0.1055613458f * A2 - 0.0638541728f * B2;
        float s_ = L2 - 0.0894841775f * A2 - 1.2914855480f * B2;
        float l3 = l_ * l_ * l_, m3 = m_ * m_ * m_, s3 = s_ * s_ * s_;
        float3 o = float3(4.0767416621f * l3 - 3.3077115913f * m3 + 0.2309699292f * s3,
                          -1.2684380046f * l3 + 2.6097574011f * m3 - 0.3413193965f * s3,
                          -0.0041960863f * l3 - 0.7034186147f * m3 + 1.7076147010f * s3);
        return float4(max(float3(0.0f), o), s.a);
    }

    // grade: colour grading in Oklab (LookMath.grade): a colour offset and a lightness move per tone region.
    // k0 = (edge1, 1/width1, edge2, 1/width2), k1 = (balanceGamma, envelopeGamma, lift, liftPower),
    // k2 = (shadows' offset a, b, midtones' a, b), k3 = (highlights' a, b, global a, b),
    // k4 = (the luminance curve's x1, x2, x3, curve on 0/1), k5 = (its y1, y2, y3, tangent m0), k6 = (m1, m2, m3, m4),
    // k7 = (the skin line's cos, sin, skinHue in degrees, 1/skinWidth), k8 = (skinProtect, skinChromaLo, skinChromaHi, gamutKnee)
    [[ stitchable ]] float4 lookGrade(coreimage::sample_t s, float4 k0, float4 k1, float4 k2, float4 k3, float4 k4, float4 k5, float4 k6, float4 k7, float4 k8) {
        float3 c = s.rgb;
        float l = lk_cbrt(0.4122214708f * c.r + 0.5363325363f * c.g + 0.0514459929f * c.b);
        float m = lk_cbrt(0.2119034982f * c.r + 0.6806995451f * c.g + 0.1073969566f * c.b);
        float sc = lk_cbrt(0.0883024619f * c.r + 0.2817188376f * c.g + 0.6299787005f * c.b);
        float L = 0.2104542553f * l + 0.7936177850f * m - 0.0040720468f * sc;
        float A = 1.9779984951f * l - 2.4285922050f * m + 0.4505937099f * sc;
        float B = 0.0259040371f * l + 0.7827717662f * m - 0.8086757660f * sc;
        // the regions' weights: two raised-cosine steps on the tone, never negative, summing to 1
        float t = pow(clamp(L, 0.0f, 1.0f), k1.x);
        float s1 = 0.5f - 0.5f * cos(3.141592653589793f * clamp((t - k0.x) * k0.y + 0.5f, 0.0f, 1.0f));
        float s2 = 0.5f - 0.5f * cos(3.141592653589793f * clamp((t - k0.z) * k0.w + 0.5f, 0.0f, 1.0f));
        float wS = 1.0f - s1, wM = s1 * (1.0f - s2), wH = s1 * s2;
        // lightness: the luminance curve (a monotone cubic through five points), a and b following it, then the lift
        float L1 = L;
        if (k4.w > 0.5f && L > 0.0f && L < 1.0f) {
            float xs[5] = { 0.0f, k4.x, k4.y, k4.z, 1.0f };
            float ys[5] = { 0.0f, k5.x, k5.y, k5.z, 1.0f };
            float ms[5] = { k5.w, k6.x, k6.y, k6.z, k6.w };
            int i = 0;
            if (L > xs[1]) i = 1;
            if (L > xs[2]) i = 2;
            if (L > xs[3]) i = 3;
            float h = xs[i + 1] - xs[i], u = (L - xs[i]) / h, u2 = u * u, u3 = u2 * u;
            L1 = clamp((2.0f * u3 - 3.0f * u2 + 1.0f) * ys[i] + (u3 - 2.0f * u2 + u) * h * ms[i] + (-2.0f * u3 + 3.0f * u2) * ys[i + 1] + (u3 - u2) * h * ms[i + 1], 0.0f, 1.0f);
        }
        float ratio = L > 1e-6f ? L1 / L : 1.0f;
        A *= ratio; B *= ratio;
        float L2 = k1.z > 0.0f ? L1 + k1.z * pow(1.0f - clamp(L1, 0.0f, 1.0f), k1.w) : L1;
        // colour: the wheels' offsets by their regions' weights; on the skin line, what leaves or drains it taken out
        float2 d = k3.zw + wS * k2.xy + wM * k2.zw + wH * k3.xy;
        float C0 = length(float2(A, B));
        if (k8.x > 0.0f && C0 > 1e-9f) {
            float dh = fmod(fabs(atan2(B, A) * 57.29577951308232f - k7.z), 360.0f);
            if (dh > 180.0f) dh = 360.0f - dh;
            float q = dh * k7.w;
            float mk = k8.x * exp(-q * q) * lk_smooth(k8.y, k8.z, C0);
            d = (1.0f - mk) * d + mk * max(0.0f, dot(d, k7.xy)) * k7.xy;
        }
        float Lc = clamp(L2, 0.0f, 1.0f);
        d *= pow(max(0.0f, 4.0f * Lc * (1.0f - Lc)), k1.y);
        if (d.x == 0.0f && d.y == 0.0f && L2 == L) return s;
        float2 ab = float2(A, B) + d;
        // gamut: a colour the shift carries toward the boundary (no channel below 0) rolls off before it,
        // hue and L kept; never left past it, and never losing colour the pixel came with
        float C1 = length(ab);
        if (C1 > 1e-9f) {
            float lo = 0.0f, hi = 1.0f / k8.w;
            bool outside = false;
            for (int n = 0; n <= 12; n++) {
                float q = n == 0 ? hi : 0.5f * (lo + hi);
                float l_ = L2 + (0.3963377774f * ab.x + 0.2158037573f * ab.y) * q;
                float m_ = L2 - (0.1055613458f * ab.x + 0.0638541728f * ab.y) * q;
                float s_ = L2 - (0.0894841775f * ab.x + 1.2914855480f * ab.y) * q;
                float l3 = l_ * l_ * l_, m3 = m_ * m_ * m_, s3 = s_ * s_ * s_;
                float mn = min(4.0767416621f * l3 - 3.3077115913f * m3 + 0.2309699292f * s3,
                               min(-1.2684380046f * l3 + 2.6097574011f * m3 - 0.3413193965f * s3, -0.0041960863f * l3 - 0.7034186147f * m3 + 1.7076147010f * s3));
                if (n == 0) { if (mn >= 0.0f) break; outside = true; }
                else if (mn >= 0.0f) lo = q; else hi = q;
            }
            if (outside) {
                float u = 1.0f / max(1e-6f, lo);
                float soft = k8.w + (1.0f - k8.w) * (1.0f - exp(-(u - k8.w) / (1.0f - k8.w)));
                ab *= min(lo, max(lo * soft, min(1.0f, C0 / C1)));
            }
        }
        float l_ = L2 + 0.3963377774f * ab.x + 0.2158037573f * ab.y;
        float m_ = L2 - 0.1055613458f * ab.x - 0.0638541728f * ab.y;
        float s_ = L2 - 0.0894841775f * ab.x - 1.2914855480f * ab.y;
        float l3 = l_ * l_ * l_, m3 = m_ * m_ * m_, s3 = s_ * s_ * s_;
        float3 o = float3(4.0767416621f * l3 - 3.3077115913f * m3 + 0.2309699292f * s3,
                          -1.2684380046f * l3 + 2.6097574011f * m3 - 0.3413193965f * s3,
                          -0.0041960863f * l3 - 0.7034186147f * m3 + 1.7076147010f * s3);
        return float4(max(float3(0.0f), o), s.a);
    }

    // dehaze's dark channel: min(r, g, b), the image its blur works on
    [[ stitchable ]] float4 lookDark(coreimage::sample_t s) {
        float d = min(s.r, min(s.g, s.b));
        return float4(d, d, d, 1.0f);
    }

    // dehaze (LookMath.dehaze): base = the blurred dark channel; k = (omega, airlight A, minTransmission, hazePower)
    [[ stitchable ]] float4 lookDehaze(coreimage::sample_t s, coreimage::sample_t base, float4 k) {
        float w = pow(clamp(base.r / k.y, 0.0f, 1.0f), k.w);
        float t = max(k.z, 1.0f - k.x * w);
        return float4((s.rgb - k.y) / t + k.y, s.a);
    }
    """

    struct CompileError: Error, CustomStringConvertible { let description: String }

    /// The stage kernels, compiled when the pipeline is made. `lookDisplay` (the sigmoid mapper) is
    /// not one of them: it compiles on first use, so with the default mapper nothing new is built.
    static let stageNames = ["lookLuma", "lookBase", "lookExposure", "lookWhiteBalance", "lookPre", "lookBlacks", "lookTone", "lookContrast", "lookColour", "lookClarity", "lookSharpen",
                             "lookVignette", "lookCurve", "lookMixer", "lookGrade", "lookProfile", "lookHueClamp"]

    private let header: String
    /// The helpers a `moreSource` kernel compiles with: `header` plus that source's own.
    private let moreHeader: String
    private let moreNames: Set<String>
    private let blocks: [String: String]             // function name → its source block
    private let lock = NSLock()
    private var compiled: [String: CIKernel] = [:]
    var byName: [String: CIKernel] { lock.withLock { compiled } }

    /// One compile per kernel: the helpers plus a single `[[ stitchable ]]` function. Compiling
    /// the whole source at once (macOS 15.x) hands back kernels whose names and code are mixed up
    /// between functions with the same parameter list (`LookPipelineTests.
    /// testKernelArgumentsArriveInOrder` caught `lookPre` running the echo kernel's code), so each
    /// `kernels(withMetalString:)` call here can only ever return the one function it was given.
    /// The stage kernels compile here; the echo kernels (tests) compile on first use.
    init() throws {
        let marker = "[[ stitchable ]]"
        /// A source → what comes before its first kernel, and its kernels by name.
        func split(_ source: String) throws -> (head: String, named: [String: String]) {
            guard let first = source.range(of: marker) else { throw CompileError(description: "no kernels in the source") }
            var rest = String(source[first.lowerBound...])
            var list: [String] = []
            while let next = rest.range(of: marker, options: [], range: rest.index(after: rest.startIndex)..<rest.endIndex) {
                list.append(String(rest[..<next.lowerBound]))
                rest = String(rest[next.lowerBound...])
            }
            list.append(rest)
            var named: [String: String] = [:]
            for block in list {
                guard let open = block.range(of: "("), let space = block[..<open.lowerBound].lastIndex(of: " ") else { throw CompileError(description: "unreadable kernel block") }
                named[String(block[block.index(after: space)..<open.lowerBound])] = block
            }
            return (String(source[..<first.lowerBound]), named)
        }
        let base = try split(Self.source), more = try split(Self.moreSource)
        header = base.head
        moreHeader = base.head + more.head
        moreNames = Set(more.named.keys)
        blocks = base.named.merging(more.named) { a, _ in a }
        for name in Self.stageNames { _ = try kernel(name) }
    }

    /// `LUMINA_KERNEL_SALT` (the probe's cold run, never set in the app): every kernel function is
    /// compiled under a salted name, so neither Core Image's nor Metal's on-disk cache has seen its
    /// programs, as on the first launch after an update that changed a kernel. The maths is unchanged.
    /// Read in Debug builds and in the tools (the probe, lumina-render: `LUMINA_TOOLS` in their
    /// Package.swift); the app's Release build has no salt and no read (S4).
    #if DEBUG || LUMINA_TOOLS
    static let salt: String? = {
        let s = (ProcessInfo.processInfo.environment["LUMINA_KERNEL_SALT"] ?? "").filter { $0.isASCII && ($0.isLetter || $0.isNumber) }
        return s.isEmpty ? nil : s
    }()
    #else
    static let salt: String? = nil
    #endif

    /// The compiled kernel, compiling its block on first use.
    func kernel(_ name: String) throws -> CIKernel {
        if let k = lock.withLock({ compiled[name] }) { return k }
        guard var block = blocks[name] else { throw CompileError(description: "no kernel named \(name); have \(blocks.keys.sorted())") }
        var function = name
        if let salt = Self.salt {
            function = "\(name)_\(salt)"
            block = block.replacingOccurrences(of: " \(name)(", with: " \(function)(")
        }
        let list = try CIKernel.kernels(withMetalString: (moreNames.contains(name) ? moreHeader : header) + block)
        guard list.count == 1, let k = list.first, k.name == function else { throw CompileError(description: "\(name): expected one kernel, got \(list.map(\.name))") }
        lock.withLock { compiled[name] = k }
        return k
    }

    /// One shared set per process.
    nonisolated(unsafe) private static var _shared: LookKernels?
    private static let sharedLock = NSLock()
    static func shared() throws -> LookKernels {
        sharedLock.lock(); defer { sharedLock.unlock() }
        if let k = _shared { return k }
        let k = try LookKernels()
        _shared = k
        return k
    }

    /// Runs a colour kernel over `extent`. Inputs map 1:1, so the region of interest is the output rect.
    func apply(_ name: String, extent: CGRect, _ args: [Any]) -> CIImage? {
        (try? kernel(name))?.apply(extent: extent, roiCallback: { _, r in r }, arguments: args)
    }

    /// Runs a kernel whose second image is a lookup table (`lookCurve`): the picture maps 1:1,
    /// the table is needed whole for every output rect.
    func apply(_ name: String, extent: CGRect, table: CIImage, _ args: [Any]) -> CIImage? {
        let whole = table.extent
        return (try? kernel(name))?.apply(extent: extent, roiCallback: { index, r in index == 1 ? whole : r }, arguments: args)
    }

    /// The same with several tables (`lookProfile`: the hue/sat table, then the curve), in the
    /// order they follow the picture in the argument list.
    func apply(_ name: String, extent: CGRect, tables: [CIImage], _ args: [Any]) -> CIImage? {
        let wholes = tables.map(\.extent)
        return (try? kernel(name))?.apply(extent: extent, roiCallback: { index, r in index >= 1 && Int(index) <= wholes.count ? wholes[Int(index) - 1] : r }, arguments: args)
    }
}
