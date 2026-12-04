FROM node:22

RUN apt-get update && apt-get install -y ffmpeg python3 python3-venv util-linux libc-bin && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# CPU-only intelligence dependencies; model weights are provisioned separately.
COPY intelligence/stage6-requirements.txt intelligence/stage6-genre-requirements.txt intelligence/stage6-transcription-requirements.txt /tmp/stage6/
RUN python3 -m venv /opt/cutloopz-python \
 && /opt/cutloopz-python/bin/pip install --no-cache-dir 'torch>=2.6,<3' --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple \
 && /opt/cutloopz-python/bin/pip install --no-cache-dir -r /tmp/stage6/stage6-requirements.txt -r /tmp/stage6/stage6-genre-requirements.txt -r /tmp/stage6/stage6-transcription-requirements.txt \
 && /opt/cutloopz-python/bin/pip check
ENV CUTLOOPZ_PYTHON=/opt/cutloopz-python/bin/python

RUN /opt/cutloopz-python/bin/pip install --no-cache-dir "google-genai>=1,<2" "pydantic>=2,<3"
COPY . .
# Off by default: smaller CPU footprint and no changes to working live paths.
ARG CUTLOOPZ_WITH_CPU_VOCALS=false
RUN if [ "$CUTLOOPZ_WITH_CPU_VOCALS" = "true" ]; then sh scripts/install-cpu-vocals.sh; fi
ENV PATH="/opt/cutloopz-python/bin:$PATH"

EXPOSE 3000

CMD ["node", "server.js"]

