# WhiteBoard · 极简网页白板

面向课堂与触控设备（平板、手机、电脑）设计的极简全屏网页白板应用，零外部依赖、打开即写。

A minimal full-screen web whiteboard designed for classrooms across tablets, phones, and desktops—zero external dependencies, ready to write the moment it opens.

---

## 核心特性 / Features

**全屏洁净画布**：适配平板、手机与桌面端横/竖屏触控，高分屏清晰渲染，禁用页面滚动、缩放与橡皮筋回弹；横竖屏旋转时自动居中保留已有笔迹。

**Clean Full-Screen Canvas**: Optimized for landscape and portrait touch on tablets, phones, and desktops with HiDPI rendering, locked against scrolling, zooming, and rubber-band bounce; strokes stay centered and preserved on orientation changes.

**仿真毛笔引擎**：针对无压感手指触控调校，内置速度映射粗细、弹簧阻尼滞后、起笔顿笔蓄墨、收笔惯性出锋、多笔毛动态飞白与边缘微晕；使用 Apple Pencil 时自动融合真实压感。

**Realistic Brush Engine**: Tuned for pressure-free finger touch using velocity-mapped stroke width, spring-damped tip lag, start-of-stroke ink pooling, inertial tapering flicks, multi-bristle dry-brush (feibai) texture, and subtle ink bleed; seamlessly blends real pressure when using an Apple Pencil.

**实色马克笔**：饱满清晰的白板马克笔质感，平滑二次贝塞尔曲线，远距离课堂展示清晰可读。

**Solid Whiteboard Marker**: Crisp, bold, opaque strokes rendered with smooth quadratic Bézier curves—easy to read from across the classroom.

**精准橡皮擦**：采用 `destination-out` 透明擦除，滑动时显示范围圆环；橡皮擦模式下选色会自动切回上一次使用的书写工具。

**Precision Eraser**: Uses `destination-out` compositing for clean transparent erasing with a live size ring; picking a color while erasing automatically switches back to your last drawing tool.

**全局粗细调节**：底部工具栏内置全局粗细滑块（`0.4×` – `2.2×`），毛笔与马克笔同步按屏幕短边比例缩放，拖动时提供实时粗细预览。

**Global Stroke Size Slider**: An inline toolbar slider (`0.4×` – `2.2×`) scales both brush and marker widths proportionally to the screen's shorter edge, with a live preview bubble while dragging.

**白板 / 黑板双模式**：白板模式（默认）采用柔和白底与 7 种常用色（红、金橙、草绿、海蓝、靛、紫红、黑，默认黑）；黑板模式切换至深墨绿底与高对比度粉笔系 7 色（粉红、浅橙、黄、浅绿、浅蓝、粉紫、白，默认白）。

**Whiteboard & Blackboard Modes**: Whiteboard mode (default) pairs a soft off-white surface with 7 vivid colors (red, golden orange, grass green, ocean blue, indigo, magenta, black—black by default); Blackboard mode switches to a dark chalkboard surface with 7 high-contrast chalk colors (pink, light orange, yellow, light green, light blue, lavender, white—white by default).

**防误触与一键清空**：锁定主 `pointerId` 防止手掌或多指误触；一键清空后底部提供 3 秒「撤销清空」浮动按钮。

**Palm Rejection & One-Tap Clear**: Locks onto the primary `pointerId` to ignore accidental palm or multi-finger touches; clearing the board reveals a 3-second floating "Undo Clear" button.

**PWA 离线可用**：支持添加到平板、手机或电脑主屏幕以独立全屏应用运行，内置 Service Worker 缓存，无网络环境下也能照常书写。

**Offline-Ready PWA**: Installable to tablets, phones, or desktops as a standalone full-screen app, with Service Worker caching for offline classroom use.

---

## 文件结构 / File Structure

纯原生静态文件结构，无构建步骤、零外部依赖：

Pure static files with no build step and zero external dependencies:

```text
WhiteBoard/
├── index.html            # 页面结构、Canvas 画布与底部悬浮工具栏 / Page layout, Canvas & floating toolbar
├── style.css             # 全屏锁定、白板/黑板双主题、磨砂玻璃工具栏 / Full-screen lock, themes & glassmorphism UI
├── script.js             # Retina 适配、毛笔物理引擎、工具与状态管理 / HiDPI canvas, brush physics & state
├── manifest.webmanifest  # PWA 应用清单 / PWA Web App Manifest
├── sw.js                 # Service Worker 离线缓存 / Offline caching Service Worker
├── favicon.svg           # 矢量网页图标 / Vector favicon
├── favicon.png           # 192×192 圆角 PNG 图标 / 192×192 rounded PNG icon
├── favicon.ico           # 多尺寸 ICO 图标 / Multi-size ICO icon
├── apple-touch-icon.png  # 180×180 主屏幕图标 / 180×180 Home Screen icon
└── icon-512.png          # 512×512 PWA 启动与自适应图标 / 512×512 PWA & maskable icon
```

---

## 本地运行 / Local Usage

无需安装或打包，直接用浏览器打开 `index.html`，或通过任意静态文件服务器托管即可。

No build or installation required—open `index.html` directly in any modern browser, or serve the folder with any static file server.
