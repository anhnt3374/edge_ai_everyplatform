"""Model đọc biển số: MobileNetV3-Small (đã học trên ImageNet) + phần đầu đọc 9 ký tự."""
import torch
from torch import nn
from torchvision.models import mobilenet_v3_small

from synth import BLANK, CHARS, H, SLOTS, W


class PlateOCR(nn.Module):
    def __init__(self, pretrained=True, dim=128):
        super().__init__()
        # Chỉ lấy 9 khối đầu: đủ nhận ra nét chữ, bỏ phần sau vốn để phân biệt chó mèo.
        self.backbone = mobilenet_v3_small(weights="IMAGENET1K_V1" if pretrained else None).features[:9]
        self.proj = nn.Conv2d(48, dim, 1)
        # Ảnh 96x192 thu còn lưới 6x12 = 72 ô. Cộng thêm "địa chỉ" để model biết ô nào ở đâu,
        # nhờ vậy đọc được cả biển 1 dòng lẫn 2 dòng mà không cần cắt dòng.
        self.pos = nn.Parameter(torch.randn(1, (H // 16) * (W // 16), dim) * 0.02)
        self.encoder = nn.TransformerEncoderLayer(dim, 4, dim * 2, dropout=0.1, batch_first=True, norm_first=True)
        # 9 câu hỏi: "ký tự thứ 1 là gì?", "ký tự thứ 2 là gì?"... Mỗi câu tự tìm ô ảnh cần nhìn.
        self.queries = nn.Parameter(torch.randn(1, SLOTS, dim) * 0.02)
        self.attend = nn.MultiheadAttention(dim, 4, batch_first=True)
        self.head = nn.Sequential(nn.LayerNorm(dim), nn.Linear(dim, len(CHARS) + 1))
        # Chuẩn hóa nằm luôn trong model: phía trình duyệt chỉ cần đưa RGB 0..1.
        self.register_buffer("mean", torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1))

    def forward(self, x):                                   # [B, 3, 96, 192]
        f = self.proj(self.backbone((x - self.mean) / self.std))
        f = self.encoder(f.flatten(2).transpose(1, 2) + self.pos)      # [B, 72, 128]
        q = self.queries.expand(x.shape[0], -1, -1)
        q = q + self.attend(q, f, f, need_weights=False)[0]
        return self.head(q)                                 # [B, 9, 32]: điểm của từng ký tự ở từng vị trí


def encode(text):
    ids = [CHARS.index(c) for c in text]
    return ids + [BLANK] * (SLOTS - len(ids))


def decode(logits):
    return ["".join(CHARS[i] for i in row if i != BLANK) for row in logits.argmax(-1).tolist()]
