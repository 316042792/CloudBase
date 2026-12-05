"""从版式 1 的 Noto Sans SC 源文件重建打印字库。"""

import gzip
import hashlib
import sys
from io import BytesIO
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != "763146584cf0710223441356b4395e279021b0806c196614377a7a0174ae074a":
    raise ValueError("源文件与版式 1 使用的字库不同。")

folder = Path(__file__).resolve().parent
font = TTFont(source, recalcTimestamp=False)
instantiateVariableFont(font, {"wght": 400}, inplace=True)
for table in ["BASE", "GPOS", "GDEF", "GSUB", "vhea", "vmtx", "STAT", "gasp"]:
    if table in font:
        del font[table]
license_text = (folder.parents[2] / "public/licenses/NotoSansSC-OFL.txt").read_text(encoding="utf-8")
font["name"].setName(license_text, 13, 3, 1, 0x409)
# fontkit 生成小型 TrueType 子集时使用短 loca，字形起始偏移不能是奇数。
font["glyf"].padding = 4
raw = BytesIO()
font.save(raw)
data = gzip.compress(raw.getvalue(), compresslevel=9, mtime=0)
(folder / "NotoSansSC-Regular-v1.ttf.gz").write_bytes(data)
print(hashlib.sha256(data).hexdigest())
