"""Real-ESRGAN compact upscalers (SRVGGNetCompact, ×4) on the CPU: realesr-animevideov3 for drawn art,
realesr-general-x4v3 for renders and photos. Weights from the Real-ESRGAN releases (BSD-3), loaded weights-only."""
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F


class SRVGGNetCompact(nn.Module):
    def __init__(self, num_feat: int = 64, num_conv: int = 16, upscale: int = 4):
        super().__init__()
        self.upscale = upscale
        body = [nn.Conv2d(3, num_feat, 3, 1, 1), nn.PReLU(num_parameters=num_feat)]
        for _ in range(num_conv):
            body += [nn.Conv2d(num_feat, num_feat, 3, 1, 1), nn.PReLU(num_parameters=num_feat)]
        body.append(nn.Conv2d(num_feat, 3 * upscale * upscale, 3, 1, 1))
        self.body = nn.ModuleList(body)
        self.upsampler = nn.PixelShuffle(upscale)

    def forward(self, x):
        out = x
        for layer in self.body:
            out = layer(out)
        return self.upsampler(out) + F.interpolate(x, scale_factor=self.upscale, mode='nearest')


MODELS = {'drawn': ('realesr-animevideov3.pth', 16), 'render': ('realesr-general-x4v3.pth', 32)}


class Upscaler:
    def __init__(self, model_dir: str):
        self.nets = {}
        for kind, (file, convs) in MODELS.items():
            net = SRVGGNetCompact(num_conv=convs)
            state = torch.load(f'{model_dir}/{file}', map_location='cpu', weights_only=True)
            net.load_state_dict(state.get('params_ema', state.get('params', state)))
            self.nets[kind] = net.eval()

    @torch.no_grad()
    def __call__(self, rgb: np.ndarray, kind: str, tile: int = 384) -> np.ndarray:
        """rgb float32 H×W×3 in 0..1 → 4H×4W×3. Tiled with overlap so big crops stay within memory."""
        net = self.nets[kind]
        h, w, _ = rgb.shape
        x = torch.from_numpy(rgb.transpose(2, 0, 1)[None].copy())
        out = torch.zeros(1, 3, h * 4, w * 4)
        pad = 12
        for y0 in range(0, h, tile):
            for x0 in range(0, w, tile):
                y1, x1 = min(h, y0 + tile), min(w, x0 + tile)
                py0, px0 = max(0, y0 - pad), max(0, x0 - pad)
                py1, px1 = min(h, y1 + pad), min(w, x1 + pad)
                o = net(x[:, :, py0:py1, px0:px1])
                out[:, :, y0 * 4:y1 * 4, x0 * 4:x1 * 4] = o[:, :, (y0 - py0) * 4:(y0 - py0 + y1 - y0) * 4, (x0 - px0) * 4:(x0 - px0 + x1 - x0) * 4]
        return out[0].clamp(0, 1).numpy().transpose(1, 2, 0)
