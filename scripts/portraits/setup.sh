#!/usr/bin/env bash
# Portrait studio: the Python environment and the models (CPU only, ~1.5 GB of weights).
#   bash scripts/portraits/setup.sh [DIR]      (default DIR: ~/.cache/versus-portraits)
# Then:  PORTRAIT_MODELS=DIR DIR/bin/python scripts/portraits/build.py
# Every model is an ONNX graph or plain weights read weights-only: nothing downloaded runs as code.
set -euo pipefail
DIR="${1:-$HOME/.cache/versus-portraits}"
HERE="$(cd "$(dirname "$0")" && pwd)"
python3 -m venv "$DIR"
"$DIR/bin/pip" install --quiet torch torchvision --index-url https://download.pytorch.org/whl/cpu
"$DIR/bin/pip" install --quiet -r "$HERE/requirements.txt"
mkdir -p "$DIR/models"
# Real-ESRGAN compact ×4 (BSD-3): drawn art and renders/photos
for m in realesr-animevideov3 realesr-general-x4v3; do
  [ -f "$DIR/models/$m.pth" ] || curl -fsSL -o "$DIR/models/$m.pth" "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/$m.pth"
done
# BiRefNet (matting), deepghs head + face detectors, Depth Anything V2 Base (Hugging Face)
"$DIR/bin/python" - "$DIR" <<'PY'
import sys
from huggingface_hub import hf_hub_download, snapshot_download
cache = f'{sys.argv[1]}/hf'
hf_hub_download('onnx-community/BiRefNet-ONNX', 'onnx/model.onnx', cache_dir=cache)
hf_hub_download('deepghs/anime_head_detection', 'head_detect_v2.0_l/model.onnx', cache_dir=cache)
hf_hub_download('deepghs/anime_face_detection', 'face_detect_v1.4_s/model.onnx', cache_dir=cache)
snapshot_download('depth-anything/Depth-Anything-V2-Base-hf', cache_dir=cache)
PY
echo "ready: PORTRAIT_MODELS=$DIR $DIR/bin/python scripts/portraits/build.py"
