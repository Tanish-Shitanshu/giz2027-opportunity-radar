# Hosted demo of the Global Business Opportunity Radar (Render free tier or any Docker host).
# Stage 1 builds the React front end; stage 2 serves it and the API from FastAPI on $PORT.
# No secrets, no network calls at build time beyond package installs, no embedding model at runtime
# (the AI witness values ship precomputed in data/semantic_scores.json).

FROM node:20-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
# Visitors get this reviewer name instead of the first-visit name dialog; they can change it in the header.
ARG VITE_DEFAULT_REVIEWER=Visitor
ENV VITE_DEFAULT_REVIEWER=${VITE_DEFAULT_REVIEWER}
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PORT=8000
WORKDIR /app
COPY pyproject.toml README.md ./
COPY src/ src/
# Editable install: the app locates config/, data/, reports/ and docs/ relative to src/.
RUN pip install -e .
COPY config/ config/
COPY data/ data/
COPY reports/ reports/
COPY docs/ docs/
COPY --from=web /web/dist web/dist
# data/radar.db (statuses and audit log) is created on first start, empty; it lives only as long as the instance.
RUN useradd --create-home --uid 1000 radar && chown -R radar:radar /app/data
USER radar
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD python -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/api/meta' % os.environ.get('PORT','8000'), timeout=4)"
CMD ["sh", "-c", "exec radar serve --host 0.0.0.0 --port ${PORT}"]
