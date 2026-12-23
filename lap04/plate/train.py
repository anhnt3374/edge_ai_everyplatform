"""Fine-tune trên biển số giả. CPU 6 nhân: khoảng 30 phút.

python train.py [số_bước] [file_trọng_số_để_học_tiếp]
"""
import sys
import time
from pathlib import Path

import numpy as np
import torch
from torch.utils.data import DataLoader, Dataset

from model import PlateOCR, decode, encode
from synth import sample

STEPS = int(sys.argv[1]) if len(sys.argv) > 1 else 3000
BATCH, LR = 64, 1.5e-3
OUT = Path(__file__).parent.parent / "weights" / "plate-ocr.pt"


class Plates(Dataset):
    """Mỗi chỉ số là một hạt giống ngẫu nhiên, nên model gần như không bao giờ gặp lại ảnh cũ."""
    def __init__(self, n, offset): self.n, self.offset = n, offset
    def __len__(self): return self.n
    def __getitem__(self, i):
        img, text = sample(self.offset + i)
        return torch.from_numpy(img.astype(np.float32) / 255).permute(2, 0, 1), torch.tensor(encode(text))


def accuracy(model, loader):
    model.eval()
    ok = total = 0
    with torch.no_grad():
        for x, y in loader:
            hit = (model(x).argmax(-1) == y).all(1)          # đúng cả biển mới tính
            ok += hit.sum().item(); total += len(y)
    model.train()
    return ok / total


if __name__ == "__main__":
    torch.manual_seed(0)
    train = DataLoader(Plates(STEPS * BATCH, 1_000_000), BATCH, num_workers=3)
    val = DataLoader(Plates(1000, 0), 100)
    model = PlateOCR()
    if len(sys.argv) > 2:
        model.load_state_dict(torch.load(sys.argv[2], weights_only=True))
        print(f"học tiếp từ {sys.argv[2]}, trước khi học: {accuracy(model, val):.1%}", flush=True)
    # Backbone đã học sẵn nên chỉ chỉnh nhẹ (LR nhỏ); phần đầu mới tinh thì học nhanh.
    opt = torch.optim.AdamW([{"params": model.backbone.parameters(), "lr": LR / 4},
                             {"params": [p for n, p in model.named_parameters() if not n.startswith("backbone")], "lr": LR}],
                            weight_decay=0.02)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, [LR / 4, LR], total_steps=STEPS, pct_start=0.1)
    loss_fn = torch.nn.CrossEntropyLoss(label_smoothing=0.05)

    t0, avg = time.time(), None
    model.train()
    for step, (x, y) in enumerate(train, 1):
        loss = loss_fn(model(x).transpose(1, 2), y)
        opt.zero_grad(); loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step(); sched.step()
        avg = loss.item() if avg is None else 0.98 * avg + 0.02 * loss.item()
        if step % 100 == 0:
            print(f"bước {step}/{STEPS}  loss {avg:.3f}  {(time.time() - t0) / step * 1000:.0f} ms/bước", flush=True)
        if step % 1000 == 0 or step == STEPS:
            print(f"   đúng cả biển trên 1000 ảnh giả chưa từng gặp: {accuracy(model, val):.1%}", flush=True)
            OUT.parent.mkdir(exist_ok=True)
            torch.save(model.state_dict(), OUT)
