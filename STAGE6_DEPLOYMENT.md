# Stage 6 deployment candidate

Docker now provisions a Python virtual environment with CPU PyTorch, Librosa, Transformers and faster-whisper. Model weights are not bundled. Set CUTLOOPZ_LIBROSA_ENABLED=true after validating audio analysis; configure CUTLOOPZ_GENRE_MODEL_PATH to a compatible local audio classification model and CUTLOOPZ_WHISPER_MODEL to a local faster-whisper model directory before enabling CUTLOOPZ_TRANSCRIPTION_ENABLED=true. Keep optional features disabled until verified.

Docker build, dependency installation, model compatibility, Render startup, push delivery and external provider retention remain unverified. No GPU tests performed. npm lockfile is absent; dependency versions are not fully reproducible. CPU inference may require additional memory and time.

Four existing Stage 6 retention/recovery test scripts passed under Node 22.16.0.
