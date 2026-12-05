# 早读复习单版式 1 的字体

`NotoSansSC-Regular-v1.ttf.gz` 随网站发布，仅在准备打印时加载。它使用 Noto Sans SC 的 TrueType 轮廓，源字库名称为 `NotoSansSC-VF.ttf`，版本字段为 `2.04;241114210130;non-release`。版权归 Adobe，采用 SIL Open Font License 1.1。[Noto CJK 项目](https://github.com/notofonts/noto-cjk) · [随站点分发的许可证](../../../public/licenses/NotoSansSC-OFL.txt)

用 FontTools 把字重固定为 400，保留 Unicode 映射与横排字宽，去除排版未使用的 `BASE`、`GPOS`、`GDEF`、`GSUB`、`vhea`、`vmtx`、`STAT`、`gasp` 表。字体的英文授权字段包含完整 OFL。静态 TTF 整包以 gzip 压缩，浏览器加载时解压一次，每份 PDF 仅嵌入该页用到的字体子集。

字体轮廓按 4 字节对齐，防止生成 PDF 子集时短 `loca` 索引截断奇数偏移。用 Python 3.12 和 FontTools 4.69.1，在项目根目录执行以下命令可重建字库。

```powershell
python src/pdf/fonts/build_font.py "C:/Windows/Fonts/NotoSansSC-VF.ttf"
npm run test:pdf
```

版式 1 的文件 SHA-256 为 `74fd551ae794b920061ed193ae6cb6d8de064ca02b9578e19c9fb781bf8e52b9`。后续调整字宽、字体或分页时，需要保留此文件以供旧单重打。
