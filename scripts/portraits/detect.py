"""Head detection (deepghs/anime_head_detection, YOLOv8 ONNX): one box per head, in image pixels."""
import os
import numpy as np
import onnxruntime as ort
from PIL import Image


class HeadDetector:
    def __init__(self, path: str, threshold: float = 0.3, size: int = 640):
        so = ort.SessionOptions()
        so.intra_op_num_threads = int(os.environ.get('PORTRAIT_THREADS', '4'))
        self.sess = ort.InferenceSession(path, so, providers=['CPUExecutionProvider'])
        self.threshold = threshold
        self.size = size

    def __call__(self, img: Image.Image) -> list[tuple[float, float, float, float, float]]:
        """[(x0, y0, x1, y1, score)], best first. `img` RGB (transparent areas should already sit on a backdrop)."""
        w, h = img.size
        s = self.size / max(w, h)
        nw, nh = max(32, int(round(w * s / 32)) * 32), max(32, int(round(h * s / 32)) * 32)
        x = np.asarray(img.convert('RGB').resize((nw, nh), Image.BILINEAR), dtype=np.float32) / 255.0
        out = self.sess.run(None, {'images': x.transpose(2, 0, 1)[None]})[0][0]  # (4+nc, N)
        if out.shape[0] > out.shape[1]:
            out = out.T
        boxes, scores = out[:4].T, out[4:].max(0)
        keep = scores >= self.threshold
        boxes, scores = boxes[keep], scores[keep]
        sx, sy = w / nw, h / nh
        xyxy = np.stack([(boxes[:, 0] - boxes[:, 2] / 2) * sx, (boxes[:, 1] - boxes[:, 3] / 2) * sy,
                         (boxes[:, 0] + boxes[:, 2] / 2) * sx, (boxes[:, 1] + boxes[:, 3] / 2) * sy], 1)
        order = np.argsort(-scores)
        picked = []
        for i in order:
            if all(iou(xyxy[i], xyxy[j]) < 0.5 for j in picked):
                picked.append(i)
        return [(*map(float, xyxy[i]), float(scores[i])) for i in picked]


def iou(a, b) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter + 1e-9)
