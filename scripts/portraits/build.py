#!/usr/bin/env python3
"""
Portrait pipeline, step 2: from the originals to the portraits the game ships.

Every character goes through the same studio:
  1. Matte      the source's own alpha when it is a clean cut-out, else BiRefNet (ONNX): every portrait is a
                cut-out, the slab draws the backdrop behind it.
  2. Face       deepghs anime head and face detectors (YOLOv8, ONNX): they work on anime, comics, 3D renders and
                photos. The head is the most confident, largest, highest one; the face is the face inside it, or
                estimated from the head box (helmets, masks). Mascots without a head the detector knows (Kirby,
                GLaDOS…) are framed whole. `frames.json` overrides all of it.
  3. Frame      one framing for the whole roster: face centred, at FACE_Y of the height, FACE_SIZE of it. The frame
                never shows a straight cut of the source where the subject touches it: not above the head; at the
                sides and below only a short way, faded. When the source has no room for that, the face drifts a
                little, then the frame closes in.
  4. Upscale    Real-ESRGAN compact ×4 (drawn art / renders) where the frame needs more pixels than the source
                has, nearest-neighbour for pixel art, Lanczos otherwise; never more than MAX_SCALE.
  5. Edges      foreground colours re-estimated under the matte (pymatting): no fringe of the old background.
  6. Grade      half-way levels and a gentle gamma towards a common median: the same exposure, the art's own colours.
  7. Depth      Depth Anything V2 (Base) on the framed cut-out → a height field (0 backdrop, 1 nearest) and its
                normals, packed R,G = normal.xy, B = height at half resolution.

Outputs (public/assets/portraits/):
  <id>.webp           OUT_W×OUT_H RGBA (the slab, cutscenes)
  sd/<id>.webp        640×768 RGBA (handheld devices)
  thumb/<id>.webp     256×307 RGBA (interface pictures)
  depth/<id>.webp     OUT_W/2×OUT_H/2 RGB (normal.xy, height)
and src/data/portraitFrames.json: per character the map from the old 640×768 frame (what the cutscenes were
calibrated on) to the new one, the head, the style.

Run with the studio's Python environment (scripts/portraits/README.md, setup.sh):
  python scripts/portraits/build.py [--only id1,id2] [--force] [--preview DIR]
"""
from __future__ import annotations

import argparse
import fcntl
import glob
import hashlib
import json
import math
import os
import resource
import sys
import time
from dataclasses import dataclass

import numpy as np
import onnxruntime as ort
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../..'))
sys.path.insert(0, HERE)
from detect import HeadDetector  # noqa: E402

CACHE = os.path.join(ROOT, '.cache/portraits')
#: where the cuts and the manifest go (PORTRAIT_OUT / PORTRAIT_MANIFEST: a staging copy, for a long run that
#: should not leave the working tree half-written)
OUT = os.environ.get('PORTRAIT_OUT', os.path.join(ROOT, 'public/assets/portraits'))
MANIFEST = os.environ.get('PORTRAIT_MANIFEST', os.path.join(ROOT, 'src/data/portraitFrames.json'))
MODELS = os.environ.get('PORTRAIT_MODELS', os.path.expanduser('~/.cache/versus-portraits'))

OUT_W, OUT_H = 1040, 1248
#: threads for each model (PORTRAIT_THREADS): two runs side by side on 2 each beat one on 4, the saving and the
#: numpy work being single-threaded
THREADS = int(os.environ.get('PORTRAIT_THREADS', '4'))
ASPECT = OUT_W / OUT_H
LEGACY_W, LEGACY_H = 640, 768
#: the face (√area of the face box: brows to chin) as a fraction of the frame's height, and its centre
FACE_SIZE = 0.19
FACE_Y = 0.36
#: a face estimated from a head box (hair, helmet) when the face detector finds none in it: measured on the roster
FACE_OF_HEAD = 0.68
FACE_IN_HEAD = 0.67
#: how far the face may drift from FACE_Y / the centre before the frame closes in instead
DRIFT_Y = 0.07
DRIFT_X = 0.12
WHOLE_H = 0.84
WHOLE_W = 0.88
WHOLE_Y = 0.53
MAX_SCALE = 4.0
#: how far the frame may run past a side where the subject is cut (fraction of the frame), faded
SPILL = {'bottom': 0.15, 'left': 0.1, 'right': 0.1, 'top': 0.0}
FADE = 0.1          # width of the fade where the subject is cut (fraction of the output side)
FADE_BEND = 0.9     # how far the fade line curves away from the face, in fade widths
FADE_WANDER = 0.25  # how much it wanders along its length, in fade widths
#: depth of the subject's relief, as a fraction of the portrait's width (normal map strength)
RELIEF = 0.12


def find(pattern: str) -> str:
    hits = glob.glob(os.path.join(MODELS, pattern), recursive=True)
    if not hits:
        raise SystemExit(f'model not found: {pattern} (set PORTRAIT_MODELS)')
    return hits[0]


# ── models ───────────────────────────────────────────────────────────────────────────────────────────────────

class Matter:
    """BiRefNet (general, ONNX): 1024² input, ImageNet normalisation."""

    def __init__(self):
        so = ort.SessionOptions()
        so.intra_op_num_threads = 4  # one matte at a time (see Studio.matte): it may take every core
        so.enable_cpu_mem_arena = False
        self.sess = ort.InferenceSession(find('hf/models--onnx-community--BiRefNet-ONNX/snapshots/*/onnx/model.onnx'), so,
                                         providers=['CPUExecutionProvider'])

    def __call__(self, rgb: Image.Image) -> np.ndarray:
        x = np.asarray(rgb.convert('RGB').resize((1024, 1024), Image.BICUBIC), dtype=np.float32) / 255.0
        x = (x - np.array([0.485, 0.456, 0.406], np.float32)) / np.array([0.229, 0.224, 0.225], np.float32)
        y = self.sess.run(None, {self.sess.get_inputs()[0].name: x.transpose(2, 0, 1)[None]})[-1][0, 0]
        if y.min() < 0 or y.max() > 1:
            y = 1 / (1 + np.exp(-y))
        a = Image.fromarray((y * 255).astype(np.uint8)).resize(rgb.size, Image.BICUBIC)
        return np.asarray(a, dtype=np.float32) / 255.0


class Depth:
    """Depth Anything V2 Base (transformers, native architecture): relative inverse depth, larger = nearer."""

    def __init__(self):
        import torch
        from transformers import AutoImageProcessor, AutoModelForDepthEstimation
        torch.set_num_threads(THREADS)
        path = os.path.dirname(find('hf/models--depth-anything--Depth-Anything-V2-Base-hf/snapshots/*/config.json'))
        self.torch = torch
        self.proc = AutoImageProcessor.from_pretrained(path)
        self.net = AutoModelForDepthEstimation.from_pretrained(path).eval()

    def __call__(self, rgb: Image.Image) -> np.ndarray:
        with self.torch.no_grad():
            inputs = self.proc(images=rgb, return_tensors='pt')
            d = self.net(**inputs).predicted_depth[0].numpy()
        return np.asarray(Image.fromarray(d.astype(np.float32), 'F').resize(rgb.size, Image.BICUBIC))


# ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────

@dataclass
class Box:
    x: float
    y: float
    w: float
    h: float

    @property
    def r(self) -> float:
        return self.x + self.w

    @property
    def b(self) -> float:
        return self.y + self.h

    def list(self) -> list[float]:
        return [round(self.x, 2), round(self.y, 2), round(self.w, 2), round(self.h, 2)]


def own_alpha(rgba: np.ndarray) -> bool:
    """A source that already is a clean cut-out: a good part of it transparent, its border mostly transparent."""
    a = rgba[..., 3]
    if (a < 16).mean() < 0.05:
        return False
    border = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
    return (border < 16).mean() > 0.6


def clean_matte(a: np.ndarray) -> np.ndarray:
    """Drop specks: connected parts smaller than 0.4 % of the subject."""
    lab, n = ndimage.label(a > 0.5)
    if n <= 1:
        return a
    sizes = ndimage.sum(np.ones_like(a), lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool)
    keep[1:] = sizes >= 0.004 * sizes.sum()
    grown = ndimage.binary_dilation(keep[lab], iterations=3)
    return a * grown


def touches(a: np.ndarray) -> dict[str, bool]:
    """Sides where the subject is cut by the edge of the picture."""
    m = a > 0.5
    return {
        'top': m[:2].mean() > 0.02,
        'bottom': m[-2:].mean() > 0.02,
        'left': m[:, :2].mean() > 0.02,
        'right': m[:, -2:].mean() > 0.02,
    }


def style_of(rgb: np.ndarray, a: np.ndarray) -> tuple[str, float]:
    """'pixel' (few colours), 'drawn' (large flat areas) or 'render' (photos, 3D, painted)."""
    m = a > 0.9
    if m.sum() < 64:
        return 'drawn', 0.0
    q = (rgb[m] * 255).astype(np.uint8)
    colours = len(np.unique(q[:, 0].astype(np.int32) << 16 | q[:, 1].astype(np.int32) << 8 | q[:, 2]))
    if colours <= 48:
        return 'pixel', 1.0
    y = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
    mean = ndimage.uniform_filter(y, 3)
    std = np.sqrt(np.maximum(ndimage.uniform_filter(y * y, 3) - mean * mean, 0))
    flat = float((std[m] < 0.018).mean())
    return ('drawn' if flat > 0.42 else 'render'), flat


def pick_head(heads, a: np.ndarray):
    """The character's head among the detections: confident, large, high, on the subject."""
    h, w = a.shape
    best, best_score = None, 0.0
    for (x0, y0, x1, y1, conf) in heads:
        bw, bh = x1 - x0, y1 - y0
        if bw < 8 or bh < 8:
            continue
        sub = a[max(0, int(y0)):int(y1), max(0, int(x0)):int(x1)]
        if sub.size == 0 or sub.mean() < 0.25:
            continue
        size = math.sqrt(bw * bh) / math.sqrt(w * h)
        cy = ((y0 + y1) / 2) / h
        score = conf * (1 + 0.6 * size) * (1.3 - cy)
        if score > best_score:
            best, best_score = (x0, y0, x1, y1, conf), score
    return best


def solve_frame(cx: float, cy: float, want_y: float, h: float, region: Box, cut: dict[str, bool]) -> Box:
    """
    The frame whose point (0.5, want_y) falls on (cx, cy), of height h, closed in as far as the cut sides need: the
    subject may drift DRIFT_* from its place, the frame may run SPILL past a cut side, never more.
    """
    caps = [h]
    if cut['bottom']:
        caps.append((region.b - cy) / max(1 - (want_y + DRIFT_Y) - SPILL['bottom'], 0.05))
    if cut['top']:
        caps.append((cy - region.y) / max(want_y - DRIFT_Y, 0.05))
    if cut['left']:
        caps.append((cx - region.x) / max(0.5 - DRIFT_X - SPILL['left'], 0.05) / ASPECT)
    if cut['right']:
        caps.append((region.r - cx) / max(0.5 - DRIFT_X - SPILL['right'], 0.05) / ASPECT)
    h = max(min(caps), OUT_H / MAX_SCALE)
    w = h * ASPECT

    def place(want: float, lo: float, hi: float) -> float:
        if lo > hi:
            return lo
        return min(max(want, lo), hi)

    top = place(cy - want_y * h, region.y if cut['top'] else -math.inf, region.b + SPILL['bottom'] * h - h if cut['bottom'] else math.inf)
    left = place(cx - 0.5 * w, region.x - SPILL['left'] * w if cut['left'] else -math.inf,
                 region.r + SPILL['right'] * w - w if cut['right'] else math.inf)
    return Box(float(left), float(top), float(w), float(h))


def fade_cuts(a: np.ndarray, frame: Box, region: Box, cut: dict[str, bool], scale: float, seed: str,
              face: tuple[float, float] | None) -> np.ndarray:
    """Soften the subject where the frame runs past a side it is cut by (output pixels).

    A straight fade still reads as a cut, so the line bends away from the face (a bust, rounded toward the
    corners) and wanders a little along its length; the ramp itself is a smoothstep."""
    h, w = a.shape
    rng = np.random.default_rng(int.from_bytes(seed.encode(), 'little') % (2 ** 32))
    fx, fy = face if face else (w / 2, h * FACE_Y)
    out = a.copy()

    def wander(n: int, amp: float) -> np.ndarray:
        t = np.linspace(0, 1, n, dtype=np.float32)
        f = np.zeros(n, np.float32)
        for k, weight in ((1.7, 1.0), (3.9, 0.45), (8.3, 0.2)):
            f += weight * np.sin(2 * np.pi * (k * t + rng.random())).astype(np.float32)
        return amp * f / 1.65

    def ramp(dist: np.ndarray, width: float) -> np.ndarray:
        t = np.clip(dist / width, 0, 1)
        return t * t * (3 - 2 * t)

    if cut['bottom'] and region.b < frame.b - 1:
        width = FADE * h
        edge = (region.b - frame.y) * scale
        u = (np.arange(w, dtype=np.float32) - fx) / (w / 2)
        line = edge - FADE_BEND * width * np.minimum(u * u, 1.5) + wander(w, FADE_WANDER * width)
        out *= ramp(line[None, :] - np.arange(h, dtype=np.float32)[:, None], width)
    for side in ('left', 'right'):
        if not cut[side]:
            continue
        if side == 'left' and not region.x > frame.x + 1 or side == 'right' and not region.r < frame.r - 1:
            continue
        width = FADE * w
        edge = ((region.x if side == 'left' else region.r) - frame.x) * scale
        v = (np.arange(h, dtype=np.float32) - fy) / (h / 2)
        inset = FADE_BEND * width * np.minimum(v * v, 1.5) * (v > 0) + wander(h, FADE_WANDER * width)
        xx = np.arange(w, dtype=np.float32)[None, :]
        dist = xx - (edge + inset)[:, None] if side == 'left' else (edge - inset)[:, None] - xx
        out *= ramp(dist, width)
    return out


def crop_padded(arr: np.ndarray, frame: Box) -> np.ndarray:
    """Integer-aligned crop of arr covering the frame (padded with zeros outside the picture)."""
    x0, y0 = int(math.floor(frame.x)), int(math.floor(frame.y))
    x1, y1 = int(math.ceil(frame.r)), int(math.ceil(frame.b))
    h, w = arr.shape[:2]
    out = np.zeros((y1 - y0, x1 - x0) + arr.shape[2:], arr.dtype)
    sx0, sy0, sx1, sy1 = max(0, x0), max(0, y0), min(w, x1), min(h, y1)
    if sx1 > sx0 and sy1 > sy0:
        out[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = arr[sy0:sy1, sx0:sx1]
    return out, x0, y0


def resample(img: np.ndarray, frame: Box, ox: int, oy: int, size: tuple[int, int], mode) -> np.ndarray:
    """The exact (sub-pixel) frame out of a padded crop, at `size`."""
    box = (frame.x - ox, frame.y - oy, frame.r - ox, frame.b - oy)
    if img.ndim == 2:
        pil = Image.fromarray(img.astype(np.float32), 'F')
        return np.asarray(pil.resize(size, mode, box=box), dtype=np.float32)
    chans = [np.asarray(Image.fromarray(img[..., c].astype(np.float32), 'F').resize(size, mode, box=box), dtype=np.float32)
             for c in range(img.shape[2])]
    return np.stack(chans, -1)


def grade(rgb: np.ndarray, a: np.ndarray) -> np.ndarray:
    m = a > 0.5
    if m.sum() < 100:
        return rgb
    y = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    p1, p50, p99 = np.percentile(y[m], [1, 50, 99])
    lo = p1 * 0.5
    hi = 1 - (1 - p99) * 0.5
    out = np.clip((rgb - lo) / max(hi - lo, 1e-3), 0, 1)
    mid = np.clip((p50 - lo) / max(hi - lo, 1e-3), 0.02, 0.98)
    g = math.log(0.42) / math.log(mid)
    g = min(max(1 + 0.4 * (g - 1), 0.75), 1.3)
    return np.clip(out ** g, 0, 1)


def height_field(depth: np.ndarray, a: np.ndarray) -> np.ndarray:
    """Depth → height in 0..1: the backdrop at 0, the subject from 0.22 (its outline) to 1 (its nearest point)."""
    m = a > 0.5
    if m.sum() < 100:
        return np.zeros_like(a)
    lo, hi = np.percentile(depth[m], [2, 98])
    d = np.clip((depth - lo) / max(hi - lo, 1e-6), 0, 1)
    soft = ndimage.gaussian_filter(np.clip(a, 0, 1), 2.0)
    return np.clip((0.22 + 0.78 * d) * soft, 0, 1)


def normals(height: np.ndarray, relief: float) -> np.ndarray:
    """Normals of the height field (x right, y up); `relief`: the height range as a fraction of the image width."""
    hgt = ndimage.gaussian_filter(height, 1.2)
    w = height.shape[1]
    sx = ndimage.sobel(hgt, 1) / 8.0 * w * relief
    sy = -ndimage.sobel(hgt, 0) / 8.0 * w * relief
    n = np.stack([-sx, -sy, np.ones_like(hgt)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def save_webp(arr: np.ndarray, path: str, quality: int, alpha_quality: int = 100, lossless: bool = False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    mode = 'RGBA' if arr.shape[2] == 4 else 'RGB'
    Image.fromarray(np.clip(arr * 255 + 0.5, 0, 255).astype(np.uint8), mode).save(
        path, 'WEBP', quality=quality, alpha_quality=alpha_quality, method=4, lossless=lossless, exact=False)


# ── one character ────────────────────────────────────────────────────────────────────────────────────────────

class Studio:
    def __init__(self):
        self.matter = None
        self.heads = HeadDetector(find('hf/models--deepghs--anime_head_detection/snapshots/*/head_detect_v2.0_l/model.onnx'), 0.25)
        self.faces = HeadDetector(find('hf/models--deepghs--anime_face_detection/snapshots/*/face_detect_v1.4_s/model.onnx'), 0.3)
        from upscale import Upscaler
        import torch
        torch.set_num_threads(THREADS)
        self.up = Upscaler(os.path.join(MODELS, 'models'))
        self.depth = Depth()
        from pymatting import estimate_foreground_ml
        self.fg = estimate_foreground_ml

    def matte(self, rgb_img: Image.Image, cid: str, key: str) -> np.ndarray:
        """BiRefNet's matte, kept in .cache/portraits/matte/ (it is most of the time a portrait takes): a rerun
        for a framing or a finish only pays for it again when the source or its region changes."""
        path = os.path.join(CACHE, 'matte', f'{cid}-{key}.png')
        if os.path.exists(path):
            return np.asarray(Image.open(path), dtype=np.float32) / 65535.0
        if self.matter is None:
            self.matter = Matter()
        # BiRefNet alone takes the process to ~9 GB: runs side by side take turns at it
        with open(os.path.join(CACHE, 'matte.lock'), 'w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            a = self.matter(rgb_img)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        for old in glob.glob(os.path.join(CACHE, 'matte', f'{cid}-*.png')):
            os.remove(old)
        Image.fromarray((np.clip(a, 0, 1) * 65535 + 0.5).astype(np.uint16)).save(path)
        return a

    def run(self, cid: str, medium: str, legacy: dict, ov: dict) -> dict:
        times: dict[str, float] = {}
        clock = [time.time()]

        peak: dict[str, int] = {}

        def tick(stage: str):  # seconds per stage and the process's peak memory after it (MB), in the build log
            now = time.time()
            times[stage] = round(times.get(stage, 0) + now - clock[0], 2)
            peak[stage] = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024
            clock[0] = now

        with open(os.path.join(CACHE, legacy['file']), 'rb') as f:
            source_hash = hashlib.md5(f.read()).hexdigest()[:12]
        src = np.asarray(Image.open(os.path.join(CACHE, legacy['file'])).convert('RGBA'), dtype=np.float32) / 255.0
        H, W = src.shape[:2]
        rx, ry, rw, rh = (int(round(v)) for v in legacy['region'])
        if 'region' in ov:
            rx, ry, rw, rh = (int(round(v)) for v in ov['region'])
        region = Box(rx, ry, rw, rh)
        reg = src[ry:ry + rh, rx:rx + rw]

        # 1. matte (in the region)
        matted = 'own'
        if ov.get('matte') == 'model' or not own_alpha((reg * 255).astype(np.uint8)):
            big = max(rw, rh)
            img = Image.fromarray((reg[..., :3] * 255).astype(np.uint8))
            if big > 2048:
                img = img.resize((round(rw * 2048 / big), round(rh * 2048 / big)), Image.LANCZOS)
            a = self.matte(img, cid, f'{source_hash}-{rx}_{ry}_{rw}_{rh}')
            if a.shape != (rh, rw):
                a = np.asarray(Image.fromarray(a, 'F').resize((rw, rh), Image.BICUBIC))
            a = np.clip(a, 0, 1)
            if reg[..., 3].min() < 0.99:  # a partial alpha of its own still counts
                a = np.minimum(a, reg[..., 3])
            matted = 'birefnet'
        else:
            a = reg[..., 3].copy()
        tick('matte')
        a = clean_matte(a)
        cut = touches(a)
        for side in ov.get('uncut', []):
            cut[side] = False

        rgb_reg = reg[..., :3]
        style, flat = style_of(rgb_reg, a)
        if style != 'pixel':
            # anime is drawn; elsewhere only very flat art (cartoons) is: comics, renders and photos take the
            # general upscaler, which keeps texture the anime model would paint over
            style = 'drawn' if medium == 'anime' or flat > 0.86 else 'render'
        style = ov.get('style', style)

        # 2. head (region coordinates → source coordinates)
        comp = Image.fromarray(((rgb_reg * a[..., None] + 0.5 * (1 - a[..., None])) * 255).astype(np.uint8))
        found = self.heads(comp)
        faces = self.faces(comp)
        head = face = None
        if 'face' in ov:  # source pixels
            x0, y0, x1, y1 = ov['face']
            face = (x0, y0, x1, y1, 1.0)
        elif 'head' in ov:
            x0, y0, x1, y1 = ov['head']
            head = (x0, y0, x1, y1, 1.0)
        elif ov.get('fit') != 'whole':
            head = pick_head(found, a)
            if head:
                inside = [f for f in faces if head[0] <= (f[0] + f[2]) / 2 <= head[2] and head[1] <= (f[1] + f[3]) / 2 <= head[3]]
                if inside:
                    face = max(inside, key=lambda f: f[4])
            else:
                # a face without a head around it: only a confident one (a mascot's eyes fool the detector)
                face = pick_head([f for f in faces if f[4] >= 0.6], a)
            shift = lambda b: (b[0] + rx, b[1] + ry, b[2] + rx, b[3] + ry, b[4])  # noqa: E731
            head = shift(head) if head else None
            face = shift(face) if face else None
        if head and 'face' not in ov:
            # the face as the head box tells it; with a detected face too, the size is their geometric mean: the
            # face detector (trained on anime) boxes a realistic face tighter, big hair inflates the head box
            hx0, hy0, hx1, hy1, conf = head
            hs = FACE_OF_HEAD * math.sqrt((hx1 - hx0) * (hy1 - hy0))
            if face:
                fx0, fy0, fx1, fy1, fconf = face
                fcx, fcy = (fx0 + fx1) / 2, (fy0 + fy1) / 2
                fs = math.sqrt(hs * math.sqrt((fx1 - fx0) * (fy1 - fy0)))
                face = (fcx - fs / 2, fcy - fs / 2, fcx + fs / 2, fcy + fs / 2, fconf)
            else:
                fcx, fcy = (hx0 + hx1) / 2, hy0 + FACE_IN_HEAD * (hy1 - hy0)
                face = (fcx - hs / 2, fcy - hs / 2, fcx + hs / 2, fcy + hs / 2, conf * 0.9)

        tick('detect')
        # 3. frame
        size_k = ov.get('size', 1.0)
        if face:
            fx0, fy0, fx1, fy1, _ = face
            fs = math.sqrt((fx1 - fx0) * (fy1 - fy0))
            frame = solve_frame((fx0 + fx1) / 2 + ov.get('dx', 0) * fs, (fy0 + fy1) / 2 + ov.get('dy', 0) * fs, FACE_Y,
                                fs / (FACE_SIZE * size_k), region, cut)
        else:
            ys, xs = np.nonzero(a > 0.5)
            bx0, bx1, by0, by1 = xs.min() + rx, xs.max() + rx, ys.min() + ry, ys.max() + ry
            bw, bh = bx1 - bx0, by1 - by0
            h = max(bh / WHOLE_H, bw / (WHOLE_W * ASPECT)) / size_k
            frame = solve_frame((bx0 + bx1) / 2, (by0 + by1) / 2, WHOLE_Y, h, region, cut)
        scale = OUT_H / frame.h

        # 4. upscale + resample (alpha zero outside the region)
        full_a = np.zeros((H, W), np.float32)
        full_a[ry:ry + rh, rx:rx + rw] = a
        crop_rgb, ox, oy = crop_padded(src[..., :3], frame)
        crop_a, _, _ = crop_padded(full_a, frame)
        if style == 'pixel':
            k = max(1, int(round(scale)))
            up_rgb = np.repeat(np.repeat(crop_rgb, k, 0), k, 1)
            up_a = np.repeat(np.repeat(crop_a, k, 0), k, 1)
            f = Box((frame.x - ox) * k, (frame.y - oy) * k, frame.w * k, frame.h * k)
            rgb = resample(up_rgb, f, 0, 0, (OUT_W, OUT_H), Image.NEAREST if abs(scale - k) < 0.05 else Image.BOX)
            alpha = resample(up_a, f, 0, 0, (OUT_W, OUT_H), Image.NEAREST if abs(scale - k) < 0.05 else Image.BOX)
            upscaled = f'nearest×{k}'
        elif scale > 1.15:
            up_rgb = self.up(crop_rgb.astype(np.float32), style)
            up_a = np.asarray(Image.fromarray(crop_a, 'F').resize((crop_a.shape[1] * 4, crop_a.shape[0] * 4), Image.BICUBIC))
            f = Box((frame.x - ox) * 4, (frame.y - oy) * 4, frame.w * 4, frame.h * 4)
            rgb = resample(up_rgb, f, 0, 0, (OUT_W, OUT_H), Image.LANCZOS)
            alpha = resample(up_a, f, 0, 0, (OUT_W, OUT_H), Image.LANCZOS)
            upscaled = f'esrgan-{style}'
        else:
            rgb = resample(crop_rgb, frame, ox, oy, (OUT_W, OUT_H), Image.LANCZOS)
            alpha = resample(crop_a, frame, ox, oy, (OUT_W, OUT_H), Image.LANCZOS)
            upscaled = 'lanczos'
        tick('upscale')
        rgb = np.clip(rgb, 0, 1)
        alpha = np.clip(alpha, 0, 1)
        face_out = (((face[0] + face[2]) / 2 - frame.x) * scale, ((face[1] + face[3]) / 2 - frame.y) * scale) if face else None
        alpha = fade_cuts(alpha, frame, region, cut, scale, cid, face_out)
        alpha[alpha < 2 / 255] = 0

        # 5. edges: colours under the matte without the old background
        tick('fade')
        if style != 'pixel':
            rgb = np.clip(self.fg(rgb.astype(np.float64), alpha.astype(np.float64)), 0, 1).astype(np.float32)
        tick('edges')

        # 6. grade
        if not ov.get('nograde') and style != 'pixel':
            rgb = grade(rgb, alpha)

        # 7. depth → height + normals (half resolution)
        hw, hh = OUT_W // 2, OUT_H // 2
        small_rgb = np.asarray(Image.fromarray((rgb * 255).astype(np.uint8)).resize((hw, hh), Image.LANCZOS), np.float32) / 255
        small_a = np.asarray(Image.fromarray(alpha, 'F').resize((hw, hh), Image.BILINEAR))
        comp = Image.fromarray(((small_rgb * small_a[..., None] + 0.5 * (1 - small_a[..., None])) * 255).astype(np.uint8))
        depth = self.depth(comp)
        height = height_field(depth, small_a)
        n = normals(height, RELIEF)
        packed = np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, height], -1)
        tick('depth')

        # exports
        rgba = np.concatenate([rgb, alpha[..., None]], -1)
        # transparent pixels carry the nearest colour (no dark halo once mip-mapped or filtered)
        rgba[..., :3] = bleed(rgba[..., :3], alpha)
        save_webp(rgba, os.path.join(OUT, f'{cid}.webp'), 90, 100)
        sd = np.asarray(Image.fromarray((rgba * 255).astype(np.uint8), 'RGBA').resize((LEGACY_W, LEGACY_H), Image.LANCZOS), np.float32) / 255
        save_webp(sd, os.path.join(OUT, 'sd', f'{cid}.webp'), 88, 100)
        th = np.asarray(Image.fromarray((rgba * 255).astype(np.uint8), 'RGBA').resize((256, 307), Image.LANCZOS), np.float32) / 255
        save_webp(th, os.path.join(OUT, 'thumb', f'{cid}.webp'), 86, 100)
        save_webp(packed, os.path.join(OUT, 'depth', f'{cid}.webp'), 92)
        tick('save')

        # the old frame's fractions → the new frame's: new = old·s + o, per axis
        if legacy.get('legacy'):
            L = Box(*legacy['legacy'])
            m = [L.w / frame.w, (L.x - frame.x) / frame.w, L.h / frame.h, (L.y - frame.y) / frame.h]
        else:  # a character that never had the old portrait: its cutscene is calibrated on this one
            m = [1, 0, 1, 0]
        info = {
            'm': [round(v, 5) for v in m],
            'style': style,
        }
        if face:
            fx0, fy0, fx1, fy1, conf = face
            # the face in the new frame: centre (fractions from the top-left) and size (fraction of the height)
            info['face'] = [round(((fx0 + fx1) / 2 - frame.x) / frame.w, 4), round(((fy0 + fy1) / 2 - frame.y) / frame.h, 4),
                            round(math.sqrt((fx1 - fx0) * (fy1 - fy0)) / frame.h, 4)]
        debug = {'frame': frame.list(), 'scale': round(float(scale), 3), 'matte': matted, 'cut': [k for k, v in cut.items() if v],
                 'flat': round(flat, 3), 'up': upscaled, 'heads': len(found), 'faces': len(faces), 'conf': round(face[4], 3) if face else 0, 'via': ('face' if face[4] != head[4] * 0.9 else 'head') if head and face else ('face' if face else 'whole'),
                 't': times, 'mb': peak}
        return info, debug, rgba, packed


def bleed(rgb: np.ndarray, a: np.ndarray) -> np.ndarray:
    """Push each opaque colour outwards into the transparent area (nearest opaque pixel)."""
    solid = a > 0.02
    if solid.all() or not solid.any():
        return rgb
    _, (iy, ix) = ndimage.distance_transform_edt(~solid, return_indices=True)
    out = rgb[iy, ix]
    return np.where(solid[..., None], rgb, out)


def preview(cid: str, rgba: np.ndarray, packed: np.ndarray, path: str):
    """Contact tile: the cut-out on the slab's grey, the height, the cut-out relit from the upper left."""
    h, w = 312, 260
    img = Image.fromarray((rgba * 255).astype(np.uint8), 'RGBA').resize((w, h), Image.LANCZOS)
    bg = Image.new('RGBA', (w, h), (58, 60, 66, 255))
    bg.alpha_composite(img)
    hgt = Image.fromarray((packed[..., 2] * 255).astype(np.uint8)).resize((w, h)).convert('RGB')
    n = packed[..., :2] * 2 - 1
    nz = np.sqrt(np.clip(1 - (n ** 2).sum(-1), 0, 1))
    L = np.array([-0.5, 0.6, 0.62])
    L /= np.linalg.norm(L)
    lam = np.clip(n[..., 0] * L[0] + n[..., 1] * L[1] + nz * L[2], 0, 1)
    lit = Image.fromarray((np.clip(lam * 1.25, 0, 1) * 255).astype(np.uint8)).resize((w, h)).convert('RGB')
    tile = Image.new('RGB', (w * 3, h + 18), (16, 16, 18))
    tile.paste(bg.convert('RGB'), (0, 0))
    tile.paste(hgt, (w, 0))
    tile.paste(lit, (w * 2, 0))
    from PIL import ImageDraw
    ImageDraw.Draw(tile).text((4, h + 3), cid, fill=(240, 240, 240))
    tile.save(path, quality=86)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only')
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--preview')
    args = ap.parse_args()
    legacy = json.load(open(os.path.join(CACHE, 'legacy.json')))
    roster = json.load(open(os.path.join(ROOT, 'src/data/roster.json')))
    overrides = json.load(open(os.path.join(HERE, 'frames.json'))) if os.path.exists(os.path.join(HERE, 'frames.json')) else {}
    manifest = json.load(open(MANIFEST)) if os.path.exists(MANIFEST) else {}
    log_path = os.environ.get('PORTRAIT_LOG', os.path.join(CACHE, 'build-log.json'))
    log = json.load(open(log_path)) if os.path.exists(log_path) else {}
    ids = [c['id'] for c in roster]
    media = {c['id']: c['medium'] for c in roster}
    if args.only:
        want = args.only.split(',')
        ids = [i for i in ids if i in want]
    todo = [i for i in ids if args.force or args.only or i not in manifest or not os.path.exists(os.path.join(OUT, 'depth', f'{i}.webp'))]
    studio = Studio()
    if args.preview:
        os.makedirs(args.preview, exist_ok=True)
    t0 = time.time()
    for n, cid in enumerate(todo, 1):
        t = time.time()
        try:
            info, debug, rgba, packed = studio.run(cid, media[cid], legacy[cid], {k: v for k, v in overrides.get(cid, {}).items() if not k.startswith('_')})
        except Exception as e:  # keep going: the log says who failed
            import traceback
            traceback.print_exc()
            log[cid] = {'error': str(e)}
            continue
        manifest[cid] = info
        log[cid] = debug
        if args.preview:
            preview(cid, rgba, packed, os.path.join(args.preview, f'{cid}.jpg'))
        print(f'[{n}/{len(todo)}] {cid} {time.time() - t:.1f}s {debug}', flush=True)
        if n % 10 == 0 or n == len(todo):
            write_json(MANIFEST, {k: manifest[k] for k in sorted(manifest)})
            write_json(log_path, log)
    write_json(MANIFEST, {k: manifest[k] for k in sorted(manifest)})
    write_json(log_path, log)
    print(f'done {len(todo)} in {time.time() - t0:.0f}s')


def write_json(path: str, data):
    with open(path, 'w') as f:
        if path == MANIFEST:
            f.write('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v, separators=(",", ":"))}' for k, v in data.items()) + '\n}\n')
        else:
            json.dump(data, f, indent=1)


if __name__ == '__main__':
    main()
