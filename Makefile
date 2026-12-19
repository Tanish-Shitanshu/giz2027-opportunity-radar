PY ?= .venv/bin/python

.PHONY: install test lint

install:
	python3 -m venv .venv
	$(PY) -m pip install -e ".[dev]"

test:
	$(PY) -m pytest --junitxml=reports/tests/unit.xml --html=reports/tests/unit.html --self-contained-html

lint:
	$(PY) -m ruff check src tests

.PHONY: e2e web docs package
web:
	cd web && npm ci && npm run build

e2e:
	$(PY) -m pytest -m e2e tests/e2e --junitxml=reports/tests/e2e.xml --html=reports/tests/e2e.html --self-contained-html

docs:
	$(PY) -m opportunity_radar.cli docs

package: test
	$(PY) -m opportunity_radar.cli package
