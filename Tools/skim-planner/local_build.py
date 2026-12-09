#!/usr/bin/env python3
"""A trained Skim planner LoRA, made to run on this Mac: download the adapter from Tinker, merge it into the local base
(~/LuminaEvidence/ask-planner/tinker/hf/Qwen3.5-4B, never fetched here), convert to MLX at --bits, delete the bf16 merge.

    TINKER_API_KEY=... python Tools/skim-planner/local_build.py --name k1 --state tinker://…-state [--bits 4] [--lmstudio]

Result: ~/LuminaEvidence/skim-planner/mlx/<name>-<bits>bit. --lmstudio also links it as ~/.lmstudio/models/lumina/skim-planner-<name>
so LM Studio can serve it on the loopback; the app still asks for its own model until LUMINA_ASK_MODEL names this one.
The merge holds the 4B in bf16 on the CPU (~9 GB): refused under 35 % free memory or while a guarded test suite runs.
"""
import argparse, os, re, shutil, subprocess, sys
from pathlib import Path

EV = Path.home() / 'LuminaEvidence/skim-planner'
BASE = Path.home() / 'LuminaEvidence/ask-planner/tinker/hf/Qwen3.5-4B'
HERE = Path(__file__).resolve().parent


THINK = "    {%- if enable_thinking is defined and enable_thinking is false %}\n        {{- '<think>\\n\\n</think>\\n\\n' }}\n    {%- else %}\n        {{- '<think>\\n' }}\n    {%- endif %}\n"
PLAIN = "    {{- '<think>\\n\\n</think>\\n\\n' }}\n"


def no_think(mlx):
    """The LoRA was trained with the thinking block closed (Tinker's qwen3_5_disable_thinking); LM Studio never sets
    enable_thinking, so the template's own default would open one. This copy's template closes it always."""
    t = Path(mlx) / 'chat_template.jinja'
    if not t.is_file():
        return print('no chat_template.jinja: the thinking default was left as it is')
    s = t.read_text()
    if THINK in s:
        t.write_text(s.replace(THINK, PLAIN)); print('template: thinking closed by default')
    elif PLAIN not in s:
        print('template: the thinking lines were not found; check it by hand')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--name', required=True); ap.add_argument('--state', required=True)
    ap.add_argument('--bits', type=int, default=4); ap.add_argument('--lmstudio', action='store_true')
    a = ap.parse_args()
    if (Path.home() / 'LuminaEvidence/.tests-off').exists():
        sys.exit('~/LuminaEvidence/.tests-off is present: not starting')
    if not BASE.is_dir():
        sys.exit(f'no local base at {BASE} (this script never downloads a model)')
    free = int(re.search(r'(\d+)%', subprocess.run(['memory_pressure'], capture_output=True, text=True).stdout.splitlines()[-1]).group(1))
    busy = '[guard]' in subprocess.run(['python3', str(HERE.parent.parent / 'Scripts/test_guard.py'), 'status'], capture_output=True, text=True).stdout
    if free < 35 or busy:
        sys.exit(f'not now: memory free {free} %, test suites running: {busy}')
    from tinker_cookbook import weights
    lora, merged, mlx = EV / f'hf/lora-{a.name}', EV / f'merged/{a.name}-bf16', EV / f'mlx/{a.name}-{a.bits}bit'
    if not (lora / 'adapter_model.safetensors').exists():
        weights.download(tinker_path=a.state, output_dir=str(lora))
    if mlx.exists():
        sys.exit(f'{mlx} exists')
    weights.build_hf_model(base_model=str(BASE), adapter_path=str(lora), output_path=str(merged), dtype='bfloat16', device='cpu')
    subprocess.run([str(Path.home() / 'LuminaEvidence/venv-coreml/bin/python'), '-m', 'mlx_lm', 'convert', '--hf-path', str(merged), '--mlx-path', str(mlx), '-q', '--q-bits', str(a.bits)],
                   check=True, env=dict(os.environ, HF_HUB_OFFLINE='1'))
    shutil.rmtree(merged)
    no_think(mlx)
    if a.lmstudio:
        link = Path.home() / f'.lmstudio/models/lumina/skim-planner-{a.name}' if a.bits == 4 else Path.home() / f'.lmstudio/models/lumina/skim-planner-{a.name}-{a.bits}bit'
        link.parent.mkdir(parents=True, exist_ok=True)
        if not link.exists():
            link.symlink_to(mlx)
        print('LM Studio: ' + link.name)
    print(mlx)


if __name__ == '__main__':
    main()
