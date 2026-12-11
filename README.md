# 互动题库 · ai-computer-quiz

个人答题复习站，GitHub Pages 部署，账号与云同步走 Cloudflare Workers。

## 页面

| 文件 | 内容 |
| --- | --- |
| `index.html` | 人工智能与计算机基础 · 互动题库 |
| `english.html` | 英语互动题库 Unit 1–6（句子翻译 + Banded Cloze，轻松熊学习伙伴） |
| `listening.html` | 英语听力 Unit 1–6（音频在 GitHub Releases `listening-audio-v1`） |
| `admin.html` / `admin/` | 题库管理后台 |

## 题库数据（加题改这里，不要改页面）

- `assets/data/english-data.js` — `TRANSLATIONS`（翻译）、`CLOZE`（完形）
- `assets/data/listening-data.js` — `DATA`（听力 12 个部分）

## 共享增强层

`assets/enhance.js` / `assets/enhance.css` 在每个页面末尾加载，提供：

- 统一导航（计算机 / 英语 / 听力）与深色模式（跟随系统，可手动切换）
- 间隔复习：错题（含听力错题）按 1 / 3 / 7 / 14 / 30 天排期，`localStorage: quizSRSV1`
- 掌握度面板、翻译题随机打乱
- 听力精听：±5 秒、循环播放
- 统一账号与同步状态：三页共用同一登录 token（PC / iOS / 安卓同一账号），
  english / listening 未登录时弹登录门（可游客进入），顶部常驻同步状态条；
  听力成绩与间隔复习数据按条目合并同步到 Cloudflare，本机存储被清
  （如 iOS Safari）后重新登录自动拉回，不会被旧设备快照覆盖
- PWA 离线缓存（`sw.js` + `manifest.webmanifest`）
- 轻松熊模型懒加载：优先 `assets/rilakkuma/rilakkuma.glb`，
  其次仓库内减面版 `rilakkuma.glb.b64`（base64 文本，浏览器端解码），
  最后回退到原始镜像。以后把二进制 GLB 直接放进
  `assets/rilakkuma/rilakkuma.glb` 即可自动切换，可删掉 `.b64`。

## 模型署名

Rilakkuma 3D 模型 by Ruowen (cfxrw)，CC-BY-4.0，详见
`assets/rilakkuma/ATTRIBUTION.txt`。轻松熊为 San-X 角色，商用需另行授权。

## 本地预览

```bash
python3 -m http.server 8000
# 打开 http://localhost:8000/english.html
```
