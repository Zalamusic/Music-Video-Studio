#!/bin/sh
# Optional CPU-only support. Run in the app Python virtualenv or during image build.
# No generation provider calls and no model weights shipped in this release.
set -eu
PYTHON=${CUTLOOPZ_PYTHON:-python3}
"$PYTHON" -c 'import sys; assert sys.prefix != sys.base_prefix, "Use an isolated Python virtualenv"'
"$PYTHON" -m pip install --no-cache-dir 'torch==2.6.0' 'torchaudio==2.6.0' --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple
"$PYTHON" -m pip install --no-cache-dir 'demucs==4.0.1' 'soundfile==0.13.1'
"$PYTHON" -m pip check
"$PYTHON" -c 'import torch, torchaudio; assert torch.version.cuda is None; assert "soundfile" in torchaudio.list_audio_backends()'
