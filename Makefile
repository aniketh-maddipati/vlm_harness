# Lumina: the parity harness (Tools/parity/README.md). Everything else stays in Scripts/ and Tests/.
#
#   make render            build lumina-render (release)
#   make parity            Lightroom references vs Lumina renders → report (needs the Mac)
#   make parity STAGE=tone | SLIDER=Highlights | LIMIT=5 | RULES=path | LABEL=name | KINDS=base,single | DECODER=9
#   make parity-combos     the three-slider combinations only
#   make parity-check      Metal ≡ Swift ≡ numpy on flat patches (lumina-render ramp + lookmath.py --check)
#   make parity-test       the Python tests (Linux too)
#   make parity-loop       Tools/parity/loop.sh (every unlocked stage)
#
# The culling eval (Tools/culleval/README.md):
#   make culleval          grouping + auto keeps vs what was shot and kept → ~/LuminaEvidence/culleval/report
#   make culleval-test     its scoring tests (Linux too)
#   make culleval-app      the same keeps question through the app: DUMPS="<run>/dump-decisions/decisions.json …" EXPORTS=exports.csv [OUT=report.md]
#
# The mask lab (Tools/masklab/README.md):
#   make masklab-test      its scoring tests (synthetic data, Linux too)
#
# The exposure eval (Tools/exposeval/README.md): Skim's ⇧E against the adaCG annotator
#   make exposeval-test    its tests (synthetic data, Linux too)
# The look eval (Tools/lookeval/README.md): Skim's look sliders against graded frames
#   make lookeval-test     its tests (synthetic data; the numpy port against the page in node)
# The grade model loop (Tools/grademodel/README.md): one frozen evaluator for Skim's balance + look
#   make grademodel-test   its tests (synthetic data, Linux too)
# The video slider eval (Tools/videoeval/sliders/README.md): per-camera bases, slider evenness, calibration.json
#   make videoeval-test    its tests (synthetic data, Linux too)

PARITY   := Tools/parity
RENDER   := $(PARITY)/lumina-render/.build/release/lumina-render
PY       ?= python3
REFS     ?= ~/LuminaEvidence/parity/refs.json
EVIDENCE ?= ~/LuminaEvidence/parity
STAGE    ?=
SLIDER   ?=
LIMIT    ?=
RULES    ?=
LABEL    ?=
DECODER  ?=
RAWS     ?=
KINDS    ?= base,single,combo
PX       ?= 2048

PARITY_ARGS := --refs $(REFS) --render-dir $(EVIDENCE)/render --evidence $(EVIDENCE)/report --render-bin $(RENDER) --px $(PX) --kinds $(KINDS)
ifneq ($(STAGE),)
PARITY_ARGS += --stage $(STAGE)
endif
ifneq ($(SLIDER),)
PARITY_ARGS += --slider $(SLIDER)
endif
ifneq ($(LIMIT),)
PARITY_ARGS += --limit $(LIMIT)
endif
ifneq ($(RULES),)
PARITY_ARGS += --rules $(RULES)
endif
ifneq ($(LABEL),)
PARITY_ARGS += --label $(LABEL)
endif
ifneq ($(DECODER),)
PARITY_ARGS += --decoder $(DECODER)
endif
ifneq ($(RAWS),)
PARITY_ARGS += --raws $(RAWS)
endif

.PHONY: render parity parity-combos parity-check parity-personal parity-test parity-loop

render:
	swift build -c release --package-path $(PARITY)/lumina-render

parity: render
	$(PY) $(PARITY)/parity.py $(PARITY_ARGS)

parity-combos: render
	$(PY) $(PARITY)/parity.py $(PARITY_ARGS) --kinds combo --label combos

parity-check: render
	$(RENDER) ramp --out $(EVIDENCE)/render/ramp.json $(if $(RULES),--rules $(RULES),)
	$(PY) $(PARITY)/lookmath.py --check $(EVIDENCE)/render/ramp.json

# Lumina vs your own Lightroom exports (JPEGs with "All metadata" + their RAWs). Measures only.
#   make parity-personal EXPORTS=~/edits RAWS=~/raws [SET=~/LuminaEvidence/parity-personal] [ABLATE=1] [RULES=path] [LABEL=name]
parity-personal:
	swift build -c release --package-path $(PARITY)/lumina-render
	$(PY) $(PARITY)/parity_personal.py $(if $(SET),--root $(SET)) $(if $(EXPORTS),--exports $(EXPORTS)) $(if $(RAWS),--raws $(RAWS)) $(if $(ABLATE),--ablate) $(if $(RULES),--rules $(RULES)) $(if $(LABEL),--label $(LABEL))

parity-test:
	$(PY) $(PARITY)/delta_e.py --selftest
	$(PY) -m unittest discover -s $(PARITY)/tests

parity-loop: render
	bash $(PARITY)/loop.sh $(STAGE)

.PHONY: culleval culleval-test culleval-app

culleval:
	node Tools/culleval/culleval.mjs $(if $(CONFIG),--config $(CONFIG)) $(if $(ALLOW_MISSING),--allow-missing)

culleval-test:
	node --test Tools/culleval/tests/culleval.test.mjs
	python3 -m unittest discover -s Tools/culleval/signals

culleval-app:
	node Tools/culleval/culleval-app.mjs --exports $(EXPORTS) $(if $(OUT),--out $(OUT)) $(DUMPS)

# The mask lab (Tools/masklab/README.md). The run itself: bash Tools/masklab/run-tracker-test.sh (Mac).
.PHONY: masklab-test
masklab-test:
	$(PY) -m unittest discover -s Tools/masklab/tests

.PHONY: videoeval-test
videoeval-test:
	$(PY) -m unittest discover -s Tools/videoeval/sliders -p 'test_*.py'

.PHONY: exposeval-test
exposeval-test:
	$(PY) -m unittest discover -s Tools/exposeval/tests

# The look eval (Tools/lookeval/README.md). The run itself: Tools/lookeval/pst50.py (Mac, the T7).
.PHONY: lookeval-test
lookeval-test:
	$(PY) -m unittest discover -s Tools/lookeval -p 'test_*.py'

# The grade model loop (Tools/grademodel/README.md). The run itself: Tools/grademodel/evaluate.py (Mac, the T7 cache).
.PHONY: grademodel-test
grademodel-test:
	$(PY) -m unittest discover -s Tools/grademodel -p 'test_*.py'
