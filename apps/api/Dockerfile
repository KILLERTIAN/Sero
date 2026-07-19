# Build context is the REPO ROOT (Coolify is configured with base directory /),
# so paths here are repo-relative even though the app lives in apps/api.
FROM python:3.12-slim AS base

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Requirements first, so a source change reuses the installed layer instead of
# resolving and downloading the whole dependency tree again.
COPY apps/api/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY apps/api/app ./app
COPY apps/api/scripts ./scripts

# The speech cache is written at runtime. Declared as a volume mount point so a
# redeploy does not throw away every rendered line; if nothing is mounted it is
# still a writable directory and the cache simply starts cold.
RUN mkdir -p /app/.speech-cache

RUN useradd -u 10001 -m -s /usr/sbin/nologin appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health',timeout=4).status==200 else 1)"

# A single worker on purpose: the /live WebSocket keeps per-call state in
# process memory, so a second worker would answer half the turns of a call it
# has no transcript for. Scale by replicas behind sticky routing, not workers.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
