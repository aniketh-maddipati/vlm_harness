#!/usr/bin/env python3
"""
A1 Memory Budget Benchmark Harness (M4 Pro / macOS).
Measures exact macOS phys_footprint, peak phys_footprint, RSS, cold load, ms/photo, ms/ask,
vm_stat swap-ins, and thermal state for:
  - SigLIP 2 Core ML (single production cpu+ne pair, fp16/fp16 and fp16/int8)
  - Qwen3 GGUF via llama.cpp Metal (4B, 1.7B, 0.6B Q4_K_M)
  - Both together (Cull / Ask mode)
  - Both together + Lumina Edit canvas Metal memory budget held live (450 MB interactive, 962 MB peak w/ export)
  - SigLIP + Edit budget with LLM unloaded (unload-on-Edit strategy)

Outputs JSON to ~/LuminaEvidence/vision-router/shipping/mem-budget-a1.json (never the repo).
"""
import contextlib
import ctypes
import io
import json
import os
import re
import resource
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
EVIDENCE = Path.home() / "LuminaEvidence" / "vision-router" / "shipping"
EVIDENCE.mkdir(parents=True, exist_ok=True)
TMP_DIR = Path(os.environ.get("TMPDIR", "/Volumes/T7/Lumina/tmp-argon"))
SIGLIP_BIN = TMP_DIR / "siglip_mem"

MODELS = {
    "4b": {
        "path": str(Path.home() / "LuminaEvidence/models/qwen3-4b-gguf/Qwen3-4B-Instruct-2507-Q4_K_M.gguf"),
        "no_think": False,
    },
    "1.7b": {
        "path": "/Volumes/T7/Lumina/models/qwen3-1.7b-gguf/Qwen3-1.7B-Q4_K_M.gguf",
        "no_think": True,
    },
    "0.6b": {
        "path": "/Volumes/T7/Lumina/models/qwen3-0.6b-gguf/Qwen3-0.6B-Q4_K_M.gguf",
        "no_think": True,
    },
}

# ---- macOS kernel memory inspection (exact phys_footprint + peak) ----
class TaskVMInfo(ctypes.Structure):
    _fields_ = [
        ("virtual_size", ctypes.c_uint64),
        ("region_count", ctypes.c_int32),
        ("page_size", ctypes.c_int32),
        ("resident_size", ctypes.c_uint64),
        ("resident_size_peak", ctypes.c_uint64),
        ("device", ctypes.c_uint64),
        ("device_peak", ctypes.c_uint64),
        ("internal", ctypes.c_uint64),
        ("internal_peak", ctypes.c_uint64),
        ("external", ctypes.c_uint64),
        ("external_peak", ctypes.c_uint64),
        ("reusable", ctypes.c_uint64),
        ("reusable_peak", ctypes.c_uint64),
        ("purgeable_volatile_pmap", ctypes.c_uint64),
        ("purgeable_volatile_resident", ctypes.c_uint64),
        ("purgeable_volatile_virtual", ctypes.c_uint64),
        ("compressed", ctypes.c_uint64),
        ("compressed_peak", ctypes.c_uint64),
        ("compressed_lifetime", ctypes.c_uint64),
        ("phys_footprint", ctypes.c_uint64),
        ("min_address", ctypes.c_uint64),
        ("max_address", ctypes.c_uint64),
        ("ledger_phys_footprint_peak", ctypes.c_int64),
        ("ledger_purgeable_nonvolatile", ctypes.c_int64),
        ("ledger_purgeable_novolatile_compressed", ctypes.c_int64),
        ("ledger_purgeable_volatile", ctypes.c_int64),
        ("ledger_purgeable_volatile_compressed", ctypes.c_int64),
        ("ledger_tag_network_nonvolatile", ctypes.c_int64),
        ("ledger_tag_network_nonvolatile_compressed", ctypes.c_int64),
        ("ledger_tag_network_volatile", ctypes.c_int64),
        ("ledger_tag_network_volatile_compressed", ctypes.c_int64),
        ("ledger_tag_media_footprint", ctypes.c_int64),
        ("ledger_tag_media_footprint_compressed", ctypes.c_int64),
        ("ledger_tag_media_nofootprint", ctypes.c_int64),
        ("ledger_tag_media_nofootprint_compressed", ctypes.c_int64),
        ("ledger_tag_graphics_footprint", ctypes.c_int64),
        ("ledger_tag_graphics_footprint_compressed", ctypes.c_int64),
        ("ledger_tag_graphics_nofootprint", ctypes.c_int64),
        ("ledger_tag_graphics_nofootprint_compressed", ctypes.c_int64),
        ("ledger_tag_neural_footprint", ctypes.c_int64),
        ("ledger_tag_neural_footprint_compressed", ctypes.c_int64),
        ("ledger_tag_neural_nofootprint", ctypes.c_int64),
        ("ledger_tag_neural_nofootprint_compressed", ctypes.c_int64),
        ("limit_bytes_remaining", ctypes.c_uint64),
        ("decompressions", ctypes.c_int32),
        ("ledger_swapins", ctypes.c_int64),
        ("ledger_tag_neural_nofootprint_total", ctypes.c_int64),
        ("ledger_tag_neural_nofootprint_peak", ctypes.c_int64),
    ]


def self_mem_mb():
    libc = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
    mach_task_self = libc.mach_task_self
    mach_task_self.restype = ctypes.c_uint32
    task_info = libc.task_info
    task_info.argtypes = [ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p, ctypes.POINTER(ctypes.c_uint32)]
    task_info.restype = ctypes.c_int32

    TASK_VM_INFO = 22
    info = TaskVMInfo()
    count = ctypes.c_uint32(ctypes.sizeof(info) // 4)
    kr = task_info(mach_task_self(), TASK_VM_INFO, ctypes.byref(info), ctypes.byref(count))
    ru_peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1_048_576.0
    if kr != 0:
        return {"phys_mb": -1, "peak_phys_mb": -1, "rss_mb": -1, "peak_rss_mb": round(ru_peak, 1)}
    return {
        "phys_mb": round(info.phys_footprint / 1_048_576.0, 1),
        "peak_phys_mb": round(info.ledger_phys_footprint_peak / 1_048_576.0, 1),
        "rss_mb": round(info.resident_size / 1_048_576.0, 1),
        "peak_rss_mb": round(max(info.resident_size_peak / 1_048_576.0, ru_peak), 1),
        "graphics_mb": round(info.ledger_tag_graphics_footprint / 1_048_576.0, 1),
    }


def vm_stat_counters():
    out = subprocess.check_output(["vm_stat"], text=True)
    res = {}
    for key in ["Swapins", "Swapouts", "Pageouts", "Pageins"]:
        m = re.search(rf'"{key}":\s+(\d+)\.|{key}:\s+(\d+)\.', out)
        res[key.lower()] = int(m.group(1) or m.group(2)) if m else 0
    return res


def pct(xs, p):
    if not xs:
        return 0.0
    s = sorted(xs)
    return s[min(len(s) - 1, int(len(s) * p))]


def run_llm_worker(model_path, no_think, prompt_file):
    from llama_cpp import Llama

    data = json.loads(Path(prompt_file).read_text())
    sys_prompt = data["system"]
    asks = data["asks"]

    t0 = time.perf_counter()
    with contextlib.redirect_stderr(io.StringIO()):
        llm = Llama(
            model_path=model_path,
            n_ctx=4096,
            n_gpu_layers=-1,
            n_threads=8,
            verbose=False,
            seed=0,
            flash_attn=True,
        )
    load_ms = (time.perf_counter() - t0) * 1000.0
    mem_loaded = self_mem_mb()

    def ask_one(say):
        u = (say + " /no_think") if no_think else say
        t = time.perf_counter()
        with contextlib.redirect_stderr(io.StringIO()):
            r = llm.create_chat_completion(
                messages=[{"role": "system", "content": sys_prompt}, {"role": "user", "content": u}],
                temperature=0.0,
                max_tokens=300,
            )
        dt = (time.perf_counter() - t) * 1000.0
        return dt, r.get("usage", {})

    warm_ms, _ = ask_one("hide the clips")
    times = []
    for say in asks:
        dt, _ = ask_one(say)
        times.append(dt)

    mem_after = self_mem_mb()
    out = {
        "load_ms": round(load_ms, 1),
        "first_ask_ms": round(warm_ms, 1),
        "ask_p50_ms": round(pct(times, 0.5), 1),
        "ask_p95_ms": round(pct(times, 0.95), 1),
        "mem_loaded": mem_loaded,
        "mem_after": mem_after,
    }
    print(json.dumps(out), flush=True)


def build_prompt_file():
    node_code = (
        "import {vocab, system} from './Tools/loose-phrasing/plan.mjs';"
        "import {EVAL} from './Tools/loose-phrasing/lib.mjs';"
        "const sys = system(vocab()) + '\\n\\nAnswer with only one JSON object, no other text, of the form "
        "{\"request\": \"do\"|\"question\"|\"chat\"|\"unclear\", \"steps\": [{\"content\": string, \"without\": string, "
        "\"chips\": [{\"slot\": string, \"value\": string}]}], \"cant\": [string]}.';"
        "const asks = EVAL.filter((_, i) => i % 8 === 1).slice(0, 12).map(e => e.say);"
        "console.log(JSON.stringify({system: sys, asks}));"
    )
    out = subprocess.check_output(["node", "--input-type=module", "-e", node_code], cwd=ROOT, text=True)
    p = TMP_DIR / "a1_prompts.json"
    p.write_text(out)
    return p


def compile_siglip_helper():
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    src = ROOT / "Tools/vision-router/shipping/siglip_mem.swift"
    subprocess.check_call(["swiftc", "-O", str(src), "-o", str(SIGLIP_BIN)])


def run_scenario(name, siglip_text=None, llm_key=None, edit_mb=0, prompt_file=None):
    vm0 = vm_stat_counters()
    sig_proc = None
    sig_ready = None
    sig_done = None
    llm_res = None

    try:
        if siglip_text is not None or edit_mb > 0:
            cmd = [str(SIGLIP_BIN), "--edit-mb", str(edit_mb)]
            if siglip_text is None:
                cmd.append("--no-models")
            else:
                cmd.extend(["--text", siglip_text])
            if llm_key is not None:
                cmd.append("--hold")
            sig_proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            line = sig_proc.stdout.readline()
            if not line:
                err = sig_proc.stderr.read()
                raise RuntimeError(f"siglip_mem failed ({name}): {err}")
            sig_ready = json.loads(line)

        if llm_key is not None:
            m = MODELS[llm_key]
            cmd = [
                sys.executable,
                __file__,
                "--llm-worker",
                m["path"],
                "1" if m["no_think"] else "0",
                str(prompt_file),
            ]
            out = subprocess.check_output(cmd, text=True)
            llm_res = json.loads(out.strip().splitlines()[-1])

        if sig_proc is not None and llm_key is not None:
            sig_proc.stdin.write("\n")
            sig_proc.stdin.flush()
            line2 = sig_proc.stdout.readline()
            sig_done = json.loads(line2) if line2 else None
            sig_proc.wait(timeout=30)
        elif sig_proc is not None:
            sig_proc.wait(timeout=30)
    finally:
        if sig_proc is not None and sig_proc.poll() is None:
            sig_proc.kill()

    vm1 = vm_stat_counters()
    vm_delta = {k: vm1[k] - vm0[k] for k in vm0}

    sig_final = sig_done or sig_ready or {}
    sig_phys = sig_final.get("phys_mb", 0.0)
    sig_peak = sig_final.get("peak_phys_mb", 0.0)
    sig_rss = sig_final.get("rss_mb", 0.0)

    llm_phys = llm_res["mem_after"]["phys_mb"] if llm_res else 0.0
    llm_peak = llm_res["mem_after"]["peak_phys_mb"] if llm_res else 0.0
    llm_rss = llm_res["mem_after"]["rss_mb"] if llm_res else 0.0

    rec = {
        "scenario": name,
        "siglip": siglip_text or "none",
        "llm": llm_key or "none",
        "edit_mb": edit_mb,
        "total_phys_mb": round(sig_phys + llm_phys, 1),
        "total_peak_phys_mb": round(sig_peak + llm_peak, 1),
        "total_rss_mb": round(sig_rss + llm_rss, 1),
        "siglip_phys_mb": sig_phys,
        "llm_phys_mb": llm_phys,
        "siglip_ready": sig_ready,
        "siglip_done": sig_done,
        "llm_res": llm_res,
        "vm_delta": vm_delta,
        "thermal": sig_final.get("thermal", "nominal"),
    }
    print(
        f"{name:34s} | phys={rec['total_phys_mb']:7.1f} MB | peak={rec['total_peak_phys_mb']:7.1f} MB | "
        f"rss={rec['total_rss_mb']:7.1f} MB | swapin={vm_delta['swapins']} | thermal={rec['thermal']}",
        flush=True,
    )
    return rec


def main():
    if len(sys.argv) >= 2 and sys.argv[1] == "--llm-worker":
        run_llm_worker(sys.argv[2], sys.argv[3] == "1", sys.argv[4])
        return

    compile_siglip_helper()
    prompt_file = build_prompt_file()

    scenarios = [
        ("siglip-fp16-alone", "SiglipText", None, 0),
        ("siglip-int8-alone", "SiglipText-int8", None, 0),
        ("edit-450mb-alone", None, None, 450),
        ("edit-962mb-alone", None, None, 962),
        ("llm-4b-alone", None, "4b", 0),
        ("llm-1.7b-alone", None, "1.7b", 0),
        ("llm-0.6b-alone", None, "0.6b", 0),
        ("siglip-fp16+llm-4b", "SiglipText", "4b", 0),
        ("siglip-int8+llm-4b", "SiglipText-int8", "4b", 0),
        ("siglip-fp16+llm-1.7b", "SiglipText", "1.7b", 0),
        ("siglip-fp16+llm-0.6b", "SiglipText", "0.6b", 0),
        ("siglip-fp16+llm-4b+edit-450", "SiglipText", "4b", 450),
        ("siglip-fp16+llm-4b+edit-962", "SiglipText", "4b", 962),
        ("siglip-int8+llm-4b+edit-962", "SiglipText-int8", "4b", 962),
        ("siglip-fp16+llm-1.7b+edit-962", "SiglipText", "1.7b", 962),
        ("siglip-fp16+llm-0.6b+edit-962", "SiglipText", "0.6b", 962),
        ("siglip-fp16+edit-962-no-llm", "SiglipText", None, 962),
        ("siglip-int8+edit-962-no-llm", "SiglipText-int8", None, 962),
    ]

    results = []
    for name, st, lk, emb in scenarios:
        results.append(run_scenario(name, st, lk, emb, prompt_file))

    out_path = EVIDENCE / "mem-budget-a1.json"
    out_path.write_text(json.dumps({"when": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "results": results}, indent=2) + "\n")
    print(f"\nWrote {out_path}")


if __name__ == "__main__":
    main()
