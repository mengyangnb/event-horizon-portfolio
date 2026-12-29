# Orbit · Event Horizon Portfolio

An offline, bilingual portfolio with an interactive WebGL 2 black hole, a journal and a folding gallery. Build a standalone HTML file using only Python 3.9+.

实时黑洞个人网站模板，支持中英文切换。拖动旋转视角，滚轮缩放，双击复位。按 R 飞越黑洞，F 进入沉浸模式，空格暂停，Esc 退出。控制面板可以切换光影和版画风格，也能保存当前画面。没有 WebGL 2 时自动切换到 Canvas 渲染。

## Quick start · 本地运行

```sh
python3 src/build.py
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [localhost](http://127.0.0.1:8000/) or double-click the generated root-level `index.html`. Rebuild after edits. Only the generated file is needed for hosting.

请打开构建生成的根目录 `index.html`。修改源码后重新构建。部署时只需上传生成的单文件。

## Customization · 修改内容

| File | Purpose |
| --- | --- |
| `src/scene-light.js`, `src/scene-ink.js` | WebGL shaders · 两种黑洞渲染风格 |
| `src/camera.js`, `src/fallback.js` | Camera paths, input, Canvas fallback · 镜头与兼容渲染 |
| `src/data.js` | UI strings and example links · 替换公开项目示例 |
| `src/panels.js`, `src/panels.css` | About and gallery · 修改简介与画廊 |
| `src/posts.json` | Journal · 中英文成对填写，slug 唯一，draft 为 true 时跳过构建 |
| `src/photos.js` | Eight procedural illustrations · 默认使用程序生成的八幅山景 |

For local photos, use a quoted path such as `"photos/01.webp"` in each photo object's `src` field and set its width, height, title and zh. Place files under `src/photos/`. Optional music can be added as `src/audio/theme.mp3`. Click the music control to play.

公开版用示例内容和独立实现的介绍页、画廊及可选播放器，默认静音。原站的个人资料、照片、文章、商业字体和配乐均未收录。请只使用可公开的素材，先清除文件元数据。构建会嵌入引用的图片和音频目录中的所有支持格式文件。草稿仍在源码里，请勿将私人草稿提交到公开仓库。

## License

Code is available under the [MIT License](LICENSE). IBM Plex Mono is distributed separately under the [SIL Open Font License 1.1](src/fonts/plex-license.txt).
