"""The old frame of a character whose source was replaced.

The cinematics were calibrated on the old 640×768 portraits; `legacy.json` says where each old portrait sat in its
source, and the build turns that into `m` (old fractions → new). A replaced source never contained the old portrait,
so its `legacy` is null and `m` would be the identity: a cut-in calibrated on the old face would look elsewhere.

This finds the same head in the old portrait (from git, before the studio) and in the new one, with the same
detector, and writes back where the old frame would sit in the new source: `legacy` in scripts/portraits/legacy.json
(so a rebuild keeps it) and `m` in src/data/portraitFrames.json (so nothing has to be rebuilt now).

usage: python match-legacy.py [id,id,…]   (default: every recorded source whose legacy is null)
"""
import io, json, math, os, subprocess, sys
from PIL import Image
from detect import HeadDetector
import glob

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
MODELS = os.environ.get('PORTRAIT_MODELS', os.path.join(ROOT, '.cache', 'portraits', 'models'))
OLD = '880be08^'  # the last commit with the old portraits
RECORDED = os.path.join(HERE, 'legacy.json')
MANIFEST = os.path.join(ROOT, 'src/data/portraitFrames.json')
LOG = os.path.join(ROOT, '.cache/portraits/build-log.json')


def find(pattern: str) -> str:
    hits = glob.glob(os.path.join(MODELS, pattern))
    if not hits:
        sys.exit(f'model not found: {pattern} under {MODELS}')
    return hits[0]


def on_grey(im: Image.Image) -> Image.Image:
    im = im.convert('RGBA')
    bg = Image.new('RGBA', im.size, (128, 128, 128, 255))
    bg.alpha_composite(im)
    return bg.convert('RGB')


def head(det: HeadDetector, im: Image.Image, near: tuple[float, float] | None):
    """The head box in fractions (x0, y0, x1, y1): the best one, or the one nearest `near` (fractions)."""
    w, h = im.size
    found = det(on_grey(im))
    if not found:
        return None
    if near:
        found = sorted(found, key=lambda b: math.hypot((b[0] + b[2]) / 2 / w - near[0], (b[1] + b[3]) / 2 / h - near[1]) - b[4] * 0.1)
    x0, y0, x1, y1, _ = found[0]
    return x0 / w, y0 / h, x1 / w, y1 / h


def main():
    recorded_txt = open(RECORDED).read()
    recorded = json.loads(recorded_txt)
    ids = sys.argv[1].split(',') if len(sys.argv) > 1 else [i for i, v in recorded.items() if v.get('legacy') is None]
    manifest = json.load(open(MANIFEST))
    log = json.load(open(LOG))
    heads = HeadDetector(find('hf/models--deepghs--anime_head_detection/snapshots/*/head_detect_v2.0_l/model.onnx'), 0.25)
    lines = recorded_txt.split('\n')
    done, skipped = [], []
    for cid in ids:
        blob = subprocess.run(['git', '-C', ROOT, 'show', f'{OLD}:public/assets/portraits/{cid}.webp'], capture_output=True).stdout
        if not blob:
            skipped.append((cid, 'no old portrait')); continue
        old = Image.open(io.BytesIO(blob))
        new = Image.open(os.path.join(ROOT, 'public/assets/portraits', f'{cid}.webp'))
        face = manifest[cid].get('face', [0.5, 0.36, 0.19])
        o = head(heads, old, None)
        n = head(heads, new, (face[0], face[1]))
        if not o or not n:
            skipped.append((cid, 'no head in ' + ('old' if not o else 'new'))); continue
        # both frames are 5:6, so one scale serves both axes: the ratio of the head sizes
        s = math.sqrt(((n[2] - n[0]) * (n[3] - n[1])) / ((o[2] - o[0]) * (o[3] - o[1])))
        ox = (n[0] + n[2]) / 2 - (o[0] + o[2]) / 2 * s
        oy = (n[1] + n[3]) / 2 - (o[1] + o[3]) / 2 * s
        manifest[cid]['m'] = [round(s, 5), round(ox, 5), round(s, 5), round(oy, 5)]
        # the same, as the old portrait's box in the new source: m = [L.w/F.w, (L.x-F.x)/F.w, L.h/F.h, (L.y-F.y)/F.h]
        fx, fy, fw, fh = log[cid]['frame']
        L = [round(fx + ox * fw, 2), round(fy + oy * fh, 2), round(s * fw, 2), round(s * fh, 2)]
        for k, line in enumerate(lines):
            if line.startswith(f'  "{cid}": '):
                rec = recorded[cid]; rec['legacy'] = L
                lines[k] = f'  "{cid}": ' + json.dumps(rec, separators=(',', ':'), ensure_ascii=False) + (',' if line.rstrip().endswith(',') else '')
        done.append((cid, manifest[cid]['m']))
    open(RECORDED, 'w').write('\n'.join(lines)); json.loads(open(RECORDED).read())
    body = ',\n'.join(f'  "{k}": ' + json.dumps(v, separators=(',', ':'), ensure_ascii=False) for k, v in manifest.items())
    open(MANIFEST, 'w').write('{\n' + body + '\n}\n')
    for cid, m in done:
        print(f'{cid:28s} m={m}')
    for cid, why in skipped:
        print(f'{cid:28s} skipped: {why}')


if __name__ == '__main__':
    main()
