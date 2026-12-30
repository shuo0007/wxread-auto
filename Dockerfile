FROM node:20-bookworm-slim AS node-runtime

FROM python:3.12-slim-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libstdc++6 libatomic1 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node

WORKDIR /app
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

COPY backend /app/backend
COPY frontend /app/frontend
COPY wrpa_sidecar /app/wrpa_sidecar

ENV PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app/backend \
    WEREAD_DATA_DIR=/app/data \
    WEREAD_WRPA_URL=http://127.0.0.1:28765 \
    WEREAD_MOBILE_PORT=26880 \
    WEREAD_DESKTOP_PORT=26881

RUN mkdir -p /app/data && node /app/wrpa_sidecar/test_vm.js

VOLUME ["/app/data"]
EXPOSE 26880 26881

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"WEREAD_MOBILE_PORT\", \"26880\")}/api/health', timeout=3)" || exit 1

CMD ["python", "-m", "app.launcher"]
