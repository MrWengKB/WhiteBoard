(() => {
  'use strict';

  // =========================================================
  // 1. 配色与主题定义
  // =========================================================
  const THEMES = {
    whiteboard: {
      themeColor: '#FAFAFA',
      defaultColorIndex: 6, // 黑
      colors: [
        { name: '红', hex: '#D92D20' },
        { name: '金橙', hex: '#D97706' },
        { name: '草绿', hex: '#16A34A' },
        { name: '海蓝', hex: '#1D4ED8' },
        { name: '靛', hex: '#4338CA' },
        { name: '紫红', hex: '#A21CAF' },
        { name: '黑', hex: '#1C1C1E' }
      ]
    },
    blackboard: {
      themeColor: '#1B2320',
      defaultColorIndex: 6, // 白
      colors: [
        { name: '粉红', hex: '#FF7EB6' },
        { name: '浅橙', hex: '#FFB36B' },
        { name: '黄', hex: '#FFE066' },
        { name: '浅绿', hex: '#7CE38B' },
        { name: '浅蓝', hex: '#72C8FF' },
        { name: '粉紫', hex: '#D59BFF' },
        { name: '白', hex: '#F8FAFC' }
      ]
    }
  };

  // =========================================================
  // 2. DOM 引用
  // =========================================================
  const canvas = document.getElementById('board-canvas');
  const ctx = canvas.getContext('2d', { desynchronized: true });
  const eraserCursor = document.getElementById('eraser-cursor');
  const toolbar = document.getElementById('toolbar');
  const toolButtons = Array.from(document.querySelectorAll('.tool-btn[data-tool]'));
  const btnColor = document.getElementById('btn-color');
  const currentColorDot = document.getElementById('current-color-dot');
  const colorPopover = document.getElementById('color-popover');
  const colorSwatchesEl = document.getElementById('color-swatches');
  const btnTheme = document.getElementById('btn-theme');
  const btnClear = document.getElementById('btn-clear');
  const sizeSlider = document.getElementById('size-slider');
  const sizePreview = document.getElementById('size-preview');
  const sizePreviewDot = document.getElementById('size-preview-dot');
  const undoClearToast = document.getElementById('undo-clear-toast');
  const btnUndoClear = document.getElementById('btn-undo-clear');
  const themeColorMeta = document.getElementById('theme-color-meta');

  // =========================================================
  // 3. 应用状态与屏幕比例尺
  // =========================================================
  const state = {
    theme: 'whiteboard',
    tool: 'brush', // 'brush' | 'marker' | 'eraser'
    lastDrawTool: 'brush',
    colorIndex: THEMES.whiteboard.defaultColorIndex,
    sizeScale: 1,
    colorPopoverOpen: false,
    activePointerId: null,
    dpr: 1,
    width: 0,
    height: 0,
    boardScale: 800,
    clearSnapshot: null,
    undoTimerId: null,
    sizePreviewTimerId: null
  };

  function getCurrentColor() {
    return THEMES[state.theme].colors[state.colorIndex].hex;
  }

  /**
   * 笔画粗细按屏幕短边比例 + 全局滑块倍率计算，毛笔/马克笔同步缩放。
   */
  function getStrokeMetrics() {
    const s = state.boardScale;
    const scale = state.sizeScale;
    const clamp = (val, min, max) => Math.max(min, Math.min(max, val));
    const eraserScale = 0.72 + (scale - 0.4) * 0.46;
    return {
      brushMin: clamp(s * 0.0068, 3.5, 10) * scale,
      brushMax: clamp(s * 0.04, 22, 46) * scale,
      markerWidth: clamp(s * 0.034, 18, 40) * scale,
      eraserWidth: clamp(s * 0.095, 52, 110) * eraserScale
    };
  }

  // =========================================================
  // 4. 画布尺寸与 Retina / 横竖屏旋转无损适配
  // =========================================================
  function resizeCanvas(preserveContent = true) {
    const newWidth = Math.max(1, window.innerWidth);
    const newHeight = Math.max(1, window.innerHeight);
    const newDpr = Math.min(window.devicePixelRatio || 1, 3);

    if (
      preserveContent &&
      state.width === newWidth &&
      state.height === newHeight &&
      state.dpr === newDpr
    ) {
      return;
    }

    let backupCanvas = null;
    const oldWidth = state.width;
    const oldHeight = state.height;

    if (preserveContent && canvas.width > 0 && canvas.height > 0 && oldWidth > 0 && oldHeight > 0) {
      backupCanvas = document.createElement('canvas');
      backupCanvas.width = canvas.width;
      backupCanvas.height = canvas.height;
      const bctx = backupCanvas.getContext('2d');
      bctx.drawImage(canvas, 0, 0);
    }

    state.width = newWidth;
    state.height = newHeight;
    state.dpr = newDpr;
    state.boardScale = Math.min(newWidth, newHeight);

    canvas.width = Math.round(newWidth * newDpr);
    canvas.height = Math.round(newHeight * newDpr);
    canvas.style.width = `${newWidth}px`;
    canvas.style.height = `${newHeight}px`;

    ctx.setTransform(newDpr, 0, 0, newDpr, 0, 0);

    if (backupCanvas) {
      // 横竖屏切换时保持画作居中不裁切核心区域
      const offsetX = Math.round((newWidth - oldWidth) * 0.5);
      const offsetY = Math.round((newHeight - oldHeight) * 0.5);
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(backupCanvas, 0, 0, backupCanvas.width, backupCanvas.height, offsetX, offsetY, oldWidth, oldHeight);
      ctx.restore();
    }

    updateEraserCursorSize();
  }

  // =========================================================
  // 5. 毛笔虚拟物理引擎
  //    速度映射粗细 + Apple Pencil 压感融合 + 弹簧阻尼滞后
  //    + 起笔蓄墨 + 惯性出锋 + 多笔毛动态飞白 + 边缘微晕
  // =========================================================
  const BRISTLE_COUNT = 11;

  const brush = {
    active: false,
    pointerType: 'touch',
    // 虚拟笔尖（弹簧阻尼追踪目标点）
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    velX: 0,
    velY: 0,
    smoothedSpeed: 0,
    currentWidth: 16,
    targetWidth: 16,
    ink: 1.0,
    hasMoved: false,
    downTime: 0,
    dwellRafId: null,
    flickRafId: null,
    bristles: []
  };

  function initBristles() {
    brush.bristles = [];
    for (let i = 0; i < BRISTLE_COUNT; i++) {
      // 分布范围 [-0.5, 0.5]，外侧笔毛更易断墨产生飞白
      const norm = BRISTLE_COUNT > 1 ? i / (BRISTLE_COUNT - 1) - 0.5 : 0;
      brush.bristles.push({
        offset: norm * 0.92,
        thicknessRatio: 0.22 + (1 - Math.abs(norm) * 1.4) * 0.18,
        dryThreshold: 0.25 + (1 - Math.abs(norm) * 1.65) * 0.55 + (Math.random() - 0.5) * 0.14,
        phase: Math.random() * Math.PI * 2,
        active: true
      });
    }
  }

  function cancelBrushAnimations() {
    if (brush.dwellRafId !== null) {
      cancelAnimationFrame(brush.dwellRafId);
      brush.dwellRafId = null;
    }
    if (brush.flickRafId !== null) {
      cancelAnimationFrame(brush.flickRafId);
      brush.flickRafId = null;
    }
  }

  function computeBrushTargetWidth(speedNorm, pressure, pointerType) {
    const { brushMin, brushMax } = getStrokeMetrics();
    // 速度映射：慢速(0) -> 1.0，快速(>=1.8) -> 0.0
    const speedFactor = Math.exp(-speedNorm * 1.25);

    let factor = speedFactor;
    // Apple Pencil 等压感笔：融合真实压感 (65%) 与速度 (35%)
    if (pointerType === 'pen' && pressure > 0) {
      const pressureFactor = Math.pow(Math.max(0.05, Math.min(1, pressure)), 0.8);
      factor = pressureFactor * 0.65 + speedFactor * 0.35;
    }

    return brushMin + (brushMax - brushMin) * Math.max(0, Math.min(1, factor));
  }

  /**
   * 绘制毛笔的一小段：底层边缘微晕 + 主体墨迹 + 多笔毛动态飞白
   */
  function drawBrushSegment(x0, y0, x1, y1, w0, w1, speedNorm, inkLevel) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.15) return;

    const color = getCurrentColor();
    const angle = Math.atan2(dy, dx);
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);

    // 飞白触发强度：速度快且虚拟墨量下降时显现
    const feibaiStrength = Math.max(0, Math.min(1, (speedNorm - 0.72) * 0.95 + (1 - inkLevel) * 0.6));

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.fillStyle = color;
    ctx.strokeStyle = color;

    // 1) 边缘微晕：低透明度稍宽描边（避免高开销 shadowBlur）
    const avgW = (w0 + w1) * 0.5;
    ctx.globalAlpha = 0.08 * (1 - feibaiStrength * 0.6);
    ctx.lineWidth = avgW * 1.24;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // 2) 主体实心笔道：使用单次填充的渐变胶囊，避免半透明飞白时出现圆点叠加纹
    const coreAlpha = Math.max(0.24, 1 - feibaiStrength * 0.68);
    const r0 = Math.max(0.3, w0 * 0.5 * (1 - feibaiStrength * 0.22));
    const r1 = Math.max(0.3, w1 * 0.5 * (1 - feibaiStrength * 0.22));
    ctx.globalAlpha = coreAlpha;
    ctx.beginPath();
    ctx.arc(x0, y0, r0, angle + Math.PI * 0.5, angle - Math.PI * 0.5, false);
    ctx.arc(x1, y1, r1, angle - Math.PI * 0.5, angle + Math.PI * 0.5, false);
    ctx.closePath();
    ctx.fill();

    // 3) 笔毛阵列：正常书写时丰满边缘，快速扫笔时部分笔毛断墨呈现飞白
    for (let b = 0; b < brush.bristles.length; b++) {
      const bristle = brush.bristles[b];
      // 根据墨量与速度决定本段该笔毛是否留墨
      const jitter = Math.sin(bristle.phase + dist * 0.15 + x1 * 0.04) * 0.12;
      const keepProb = bristle.dryThreshold + jitter;
      if (feibaiStrength > 0.15 && feibaiStrength > keepProb) {
        continue;
      }

      const bAlpha = Math.max(0.32, Math.min(0.95, 0.92 - feibaiStrength * 0.4 + jitter));
      const bw = Math.max(0.9, avgW * bristle.thicknessRatio);
      const off0 = w0 * bristle.offset;
      const off1 = w1 * bristle.offset;

      ctx.globalAlpha = bAlpha;
      ctx.lineWidth = bw;
      ctx.beginPath();
      ctx.moveTo(x0 + nx * off0, y0 + ny * off0);
      ctx.lineTo(x1 + nx * off1, y1 + ny * off1);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawInkDot(x, y, diameter, alpha = 1) {
    const color = getCurrentColor();
    const r = diameter * 0.5;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = color;

    // 边缘微晕
    ctx.globalAlpha = 0.08 * alpha;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.2, 0, Math.PI * 2);
    ctx.fill();

    // 墨点主体
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function startBrushStroke(e) {
    cancelBrushAnimations();
    initBristles();

    const { brushMin, brushMax } = getStrokeMetrics();
    const now = e.timeStamp || performance.now();
    const startW =
      e.pointerType === 'pen' && e.pressure > 0
        ? computeBrushTargetWidth(0.25, e.pressure, 'pen')
        : brushMin + (brushMax - brushMin) * 0.58;

    brush.active = true;
    brush.pointerType = e.pointerType || 'touch';
    brush.vx = e.clientX;
    brush.vy = e.clientY;
    brush.tx = e.clientX;
    brush.ty = e.clientY;
    brush.lastX = e.clientX;
    brush.lastY = e.clientY;
    brush.lastTime = now;
    brush.velX = 0;
    brush.velY = 0;
    brush.smoothedSpeed = 0.15;
    brush.currentWidth = startW;
    brush.targetWidth = startW;
    brush.ink = 1.0;
    brush.hasMoved = false;
    brush.downTime = performance.now();

    // 起笔落墨
    drawInkDot(brush.vx, brush.vy, startW, 0.96);

    // 起笔蓄墨：按住停留时略微扩大墨点，模拟顿笔蓄墨
    const dwellStep = () => {
      if (!brush.active || brush.hasMoved) {
        brush.dwellRafId = null;
        return;
      }
      const elapsed = performance.now() - brush.downTime;
      const maxDwellW = Math.min(brushMax * 1.04, startW * 1.28);
      const progress = Math.min(1, elapsed / 240);
      const nextW = startW + (maxDwellW - startW) * (1 - Math.pow(1 - progress, 2));

      if (nextW > brush.currentWidth + 0.15) {
        brush.currentWidth = nextW;
        drawInkDot(brush.vx, brush.vy, nextW, 0.85);
      }

      if (progress < 1) {
        brush.dwellRafId = requestAnimationFrame(dwellStep);
      } else {
        brush.dwellRafId = null;
      }
    };
    brush.dwellRafId = requestAnimationFrame(dwellStep);
  }

  function moveBrushStroke(e) {
    if (!brush.active) return;

    const now = e.timeStamp || performance.now();
    const dt = Math.max(4, now - brush.lastTime);
    const px = e.clientX;
    const py = e.clientY;

    const rawDx = px - brush.tx;
    const rawDy = py - brush.ty;
    const rawDist = Math.hypot(rawDx, rawDy);

    if (rawDist > 2) {
      brush.hasMoved = true;
    }

    // 速度归一化（与屏幕尺寸解耦）
    const speedPxPerMs = rawDist / dt;
    const speedNorm = (speedPxPerMs / (state.boardScale / 800)) * 0.95;

    // 低通滤波平滑速度
    brush.smoothedSpeed = brush.smoothedSpeed * 0.72 + speedNorm * 0.28;

    // 弹簧阻尼：慢速时阻尼略大产生顿挫涩行感，快速时更跟手
    const spring = Math.max(0.28, Math.min(0.62, 0.34 + brush.smoothedSpeed * 0.14));
    const prevVx = brush.vx;
    const prevVy = brush.vy;

    brush.vx += (px - brush.vx) * spring;
    brush.vy += (py - brush.vy) * spring;

    // 更新惯性末速度（用于收笔出锋）
    const segDx = brush.vx - prevVx;
    const segDy = brush.vy - prevVy;
    brush.velX = brush.velX * 0.55 + (segDx / dt) * 16 * 0.45;
    brush.velY = brush.velY * 0.55 + (segDy / dt) * 16 * 0.45;

    // 虚拟墨量消耗与回补
    const moveRatio = Math.hypot(segDx, segDy) / state.boardScale;
    if (brush.smoothedSpeed > 0.65) {
      brush.ink = Math.max(0.22, brush.ink - moveRatio * 0.55 * brush.smoothedSpeed);
    } else {
      brush.ink = Math.min(1.0, brush.ink + 0.012);
    }

    // 计算目标粗细并平滑过渡
    brush.targetWidth = computeBrushTargetWidth(brush.smoothedSpeed, e.pressure, brush.pointerType);
    const prevW = brush.currentWidth;
    brush.currentWidth = prevW + (brush.targetWidth - prevW) * 0.32;

    drawBrushSegment(prevVx, prevVy, brush.vx, brush.vy, prevW, brush.currentWidth, brush.smoothedSpeed, brush.ink);

    brush.tx = px;
    brush.ty = py;
    brush.lastX = px;
    brush.lastY = py;
    brush.lastTime = now;
  }

  function endBrushStroke() {
    if (!brush.active) return;
    brush.active = false;

    if (brush.dwellRafId !== null) {
      cancelAnimationFrame(brush.dwellRafId);
      brush.dwellRafId = null;
    }

    // 先把虚拟笔尖剩余的一小段收拢到落点方向
    const speedMag = Math.hypot(brush.velX, brush.velY);
    if (!brush.hasMoved || speedMag < 2.2) {
      return;
    }

    // 收笔惯性出锋：沿切线方向拖出 4~5 帧逐渐收窄的尖锐笔锋
    let frame = 0;
    const totalFrames = speedMag > 10 ? 5 : 4;
    let fx = brush.vx;
    let fy = brush.vy;
    let fw = brush.currentWidth;
    let vx = brush.velX * 0.68;
    let vy = brush.velY * 0.68;
    const baseSpeed = Math.max(1.0, brush.smoothedSpeed);

    const flickStep = () => {
      frame += 1;
      const t = frame / totalFrames;
      const nextX = fx + vx;
      const nextY = fy + vy;
      const nextW = Math.max(1.2, fw * (1 - 0.42 * (0.6 + t * 0.4)));

      drawBrushSegment(fx, fy, nextX, nextY, fw, nextW, baseSpeed + t * 0.8, Math.max(0.2, brush.ink - t * 0.25));

      fx = nextX;
      fy = nextY;
      fw = nextW;
      vx *= 0.68;
      vy *= 0.68;

      if (frame < totalFrames && fw > 1.3) {
        brush.flickRafId = requestAnimationFrame(flickStep);
      } else {
        brush.flickRafId = null;
      }
    };

    brush.flickRafId = requestAnimationFrame(flickStep);
  }

  // =========================================================
  // 6. 马克笔（实色平滑贝塞尔）与 橡皮擦（destination-out）
  // =========================================================
  const simpleStroke = {
    active: false,
    points: []
  };

  function startSimpleStroke(e) {
    simpleStroke.active = true;
    const pt = { x: e.clientX, y: e.clientY };
    simpleStroke.points = [pt];

    const isEraser = state.tool === 'eraser';
    const { markerWidth, eraserWidth } = getStrokeMetrics();
    const width = isEraser ? eraserWidth : markerWidth;

    ctx.save();
    ctx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';
    ctx.fillStyle = isEraser ? '#000000' : getCurrentColor();
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, width * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (isEraser) {
      showEraserCursor(pt.x, pt.y);
    }
  }

  function moveSimpleStroke(e) {
    if (!simpleStroke.active) return;
    const pt = { x: e.clientX, y: e.clientY };
    const pts = simpleStroke.points;
    const last = pts[pts.length - 1];

    if (Math.hypot(pt.x - last.x, pt.y - last.y) < 0.8) {
      return;
    }

    pts.push(pt);
    const isEraser = state.tool === 'eraser';
    const { markerWidth, eraserWidth } = getStrokeMetrics();
    const width = isEraser ? eraserWidth : markerWidth;

    ctx.save();
    ctx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';
    ctx.strokeStyle = isEraser ? '#000000' : getCurrentColor();
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    if (pts.length === 2) {
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
    } else {
      const p0 = pts[pts.length - 3];
      const p1 = pts[pts.length - 2];
      const p2 = pts[pts.length - 1];
      const mid1x = (p0.x + p1.x) * 0.5;
      const mid1y = (p0.y + p1.y) * 0.5;
      const mid2x = (p1.x + p2.x) * 0.5;
      const mid2y = (p1.y + p2.y) * 0.5;
      ctx.moveTo(mid1x, mid1y);
      ctx.quadraticCurveTo(p1.x, p1.y, mid2x, mid2y);
    }
    ctx.stroke();
    ctx.restore();

    if (isEraser) {
      showEraserCursor(pt.x, pt.y);
    }
  }

  function endSimpleStroke() {
    if (!simpleStroke.active) return;
    const pts = simpleStroke.points;
    if (pts.length >= 3) {
      const p1 = pts[pts.length - 2];
      const p2 = pts[pts.length - 1];
      const midx = (p1.x + p2.x) * 0.5;
      const midy = (p1.y + p2.y) * 0.5;
      const isEraser = state.tool === 'eraser';
      const { markerWidth, eraserWidth } = getStrokeMetrics();

      ctx.save();
      ctx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';
      ctx.strokeStyle = isEraser ? '#000000' : getCurrentColor();
      ctx.lineWidth = isEraser ? eraserWidth : markerWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(midx, midy);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.restore();
    }

    simpleStroke.active = false;
    simpleStroke.points = [];
    hideEraserCursor();
  }

  // =========================================================
  // 7. 橡皮擦指示圆环
  // =========================================================
  function updateEraserCursorSize() {
    const { eraserWidth } = getStrokeMetrics();
    eraserCursor.style.width = `${eraserWidth}px`;
    eraserCursor.style.height = `${eraserWidth}px`;
  }

  function showEraserCursor(x, y) {
    const { eraserWidth } = getStrokeMetrics();
    const half = eraserWidth * 0.5;
    eraserCursor.style.transform = `translate3d(${x - half}px, ${y - half}px, 0)`;
    eraserCursor.classList.add('is-visible');
  }

  function hideEraserCursor() {
    eraserCursor.classList.remove('is-visible');
  }

  // =========================================================
  // 8. Pointer Events 与多指防误触
  // =========================================================
  function onPointerDown(e) {
    // 仅响应主键（鼠标左键 / 触控 / 触控笔）
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // 多指防误触：已有活跃笔迹时忽略手掌或第二指
    if (state.activePointerId !== null) return;

    e.preventDefault();

    // 开始书写时自动收起色卡与撤销清空提示
    closeColorPopover();
    dismissUndoClearToast();

    state.activePointerId = e.pointerId;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (_) {
      // 忽略个别浏览器不支持 capture 的情况
    }

    if (state.tool === 'brush') {
      startBrushStroke(e);
    } else {
      startSimpleStroke(e);
    }
  }

  function onPointerMove(e) {
    // 桌面鼠标悬停橡皮擦时显示圆环
    if (state.tool === 'eraser' && e.pointerType === 'mouse' && state.activePointerId === null) {
      showEraserCursor(e.clientX, e.clientY);
      return;
    }

    if (e.pointerId !== state.activePointerId) return;
    e.preventDefault();

    // 利用 getCoalescedEvents 获取 iPad 高刷屏更细腻的采样点
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    const list = events && events.length > 0 ? events : [e];

    for (let i = 0; i < list.length; i++) {
      if (state.tool === 'brush') {
        moveBrushStroke(list[i]);
      } else {
        moveSimpleStroke(list[i]);
      }
    }
  }

  function onPointerUpOrCancel(e) {
    if (e.pointerId !== state.activePointerId) return;
    e.preventDefault();

    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch (_) {
      // 忽略
    }

    state.activePointerId = null;

    if (state.tool === 'brush') {
      endBrushStroke();
    } else {
      endSimpleStroke();
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
  canvas.addEventListener('pointermove', onPointerMove, { passive: false });
  canvas.addEventListener('pointerup', onPointerUpOrCancel, { passive: false });
  canvas.addEventListener('pointercancel', onPointerUpOrCancel, { passive: false });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && state.activePointerId === null) {
      hideEraserCursor();
    }
  });

  // 彻底阻止 Safari 手势缩放与长按菜单
  ['gesturestart', 'gesturechange', 'gestureend', 'contextmenu'].forEach((evt) => {
    document.addEventListener(evt, (e) => e.preventDefault(), { passive: false });
  });

  // =========================================================
  // 9. 工具栏、选色器、白板/黑板切换、一键清空与 3 秒撤销
  // =========================================================
  function selectTool(tool) {
    state.tool = tool;
    if (tool === 'brush' || tool === 'marker') {
      state.lastDrawTool = tool;
    }

    document.body.classList.toggle('mode-eraser', tool === 'eraser');
    if (tool !== 'eraser') {
      hideEraserCursor();
    }

    toolButtons.forEach((btn) => {
      const active = btn.dataset.tool === tool;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function renderColorSwatches() {
    const palette = THEMES[state.theme].colors;
    colorSwatchesEl.innerHTML = '';

    palette.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-swatch' + (idx === state.colorIndex ? ' is-selected' : '');
      btn.style.backgroundColor = item.hex;
      btn.title = item.name;
      btn.setAttribute('aria-label', item.name);
      btn.addEventListener('click', () => {
        state.colorIndex = idx;
        updateColorUI();
        // 橡皮擦模式下选色，自动切回上一次使用的书写工具
        if (state.tool === 'eraser') {
          selectTool(state.lastDrawTool);
        }
        closeColorPopover();
      });
      colorSwatchesEl.appendChild(btn);
    });
  }

  function updateColorUI() {
    const hex = getCurrentColor();
    currentColorDot.style.backgroundColor = hex;
    const swatches = colorSwatchesEl.querySelectorAll('.color-swatch');
    swatches.forEach((el, idx) => {
      el.classList.toggle('is-selected', idx === state.colorIndex);
    });
  }

  function openColorPopover() {
    dismissUndoClearToast();
    state.colorPopoverOpen = true;
    colorPopover.hidden = false;
    btnColor.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => {
      colorPopover.classList.add('is-open');
    });
  }

  function closeColorPopover() {
    if (!state.colorPopoverOpen) return;
    state.colorPopoverOpen = false;
    btnColor.setAttribute('aria-expanded', 'false');
    colorPopover.classList.remove('is-open');
    window.setTimeout(() => {
      if (!state.colorPopoverOpen) {
        colorPopover.hidden = true;
      }
    }, 200);
  }

  function toggleTheme() {
    closeColorPopover();
    const nextTheme = state.theme === 'whiteboard' ? 'blackboard' : 'whiteboard';
    state.theme = nextTheme;
    // 切换模式时同步切换到对应默认色（黑板默认白，白板默认黑）
    state.colorIndex = THEMES[nextTheme].defaultColorIndex;

    document.body.dataset.theme = nextTheme;
    themeColorMeta.setAttribute('content', THEMES[nextTheme].themeColor);
    btnTheme.setAttribute('aria-pressed', String(nextTheme === 'blackboard'));
    btnTheme.setAttribute('aria-label', nextTheme === 'blackboard' ? '切换白板模式' : '切换黑板模式');

    renderColorSwatches();
    updateColorUI();
  }

  function dismissUndoClearToast() {
    if (state.undoTimerId !== null) {
      clearTimeout(state.undoTimerId);
      state.undoTimerId = null;
    }
    state.clearSnapshot = null;
    undoClearToast.classList.remove('is-visible');
    window.setTimeout(() => {
      if (!undoClearToast.classList.contains('is-visible')) {
        undoClearToast.hidden = true;
      }
    }, 220);
  }

  function clearBoard() {
    closeColorPopover();
    cancelBrushAnimations();
    brush.active = false;
    simpleStroke.active = false;
    state.activePointerId = null;

    // 备份当前画面到离屏 Canvas，用于 3 秒内无损撤销
    const snapshot = document.createElement('canvas');
    snapshot.width = canvas.width;
    snapshot.height = canvas.height;
    const sctx = snapshot.getContext('2d');
    sctx.drawImage(canvas, 0, 0);

    state.clearSnapshot = {
      canvas: snapshot,
      width: state.width,
      height: state.height
    };

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();

    if (navigator.vibrate) {
      navigator.vibrate(15);
    }

    if (state.undoTimerId !== null) {
      clearTimeout(state.undoTimerId);
    }

    undoClearToast.hidden = false;
    requestAnimationFrame(() => {
      undoClearToast.classList.add('is-visible');
    });

    state.undoTimerId = window.setTimeout(() => {
      dismissUndoClearToast();
    }, 3000);
  }

  function undoClear() {
    if (!state.clearSnapshot) return;
    const { canvas: snapCanvas, width: snapW, height: snapH } = state.clearSnapshot;
    const offsetX = Math.round((state.width - snapW) * 0.5);
    const offsetY = Math.round((state.height - snapH) * 0.5);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(snapCanvas, 0, 0, snapCanvas.width, snapCanvas.height, offsetX, offsetY, snapW, snapH);
    ctx.restore();

    dismissUndoClearToast();
  }

  function showSizePreview() {
    closeColorPopover();
    dismissUndoClearToast();

    const { brushMax, markerWidth, eraserWidth } = getStrokeMetrics();
    const isEraser = state.tool === 'eraser';
    const rawDiameter = isEraser
      ? eraserWidth
      : state.tool === 'marker'
        ? markerWidth
        : brushMax * 0.72;
    const displaySize = Math.max(6, Math.min(68, rawDiameter));

    sizePreviewDot.style.width = `${displaySize}px`;
    sizePreviewDot.style.height = `${displaySize}px`;
    if (isEraser) {
      sizePreviewDot.style.backgroundColor = 'transparent';
      sizePreviewDot.style.border = '2px solid var(--eraser-ring)';
    } else {
      sizePreviewDot.style.backgroundColor = getCurrentColor();
      sizePreviewDot.style.border = 'none';
    }

    if (state.sizePreviewTimerId !== null) {
      clearTimeout(state.sizePreviewTimerId);
      state.sizePreviewTimerId = null;
    }
    sizePreview.classList.add('is-visible');
  }

  function hideSizePreview(delay = 280) {
    if (state.sizePreviewTimerId !== null) {
      clearTimeout(state.sizePreviewTimerId);
    }
    state.sizePreviewTimerId = window.setTimeout(() => {
      sizePreview.classList.remove('is-visible');
      state.sizePreviewTimerId = null;
    }, delay);
  }

  // 事件绑定
  toolButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectTool(btn.dataset.tool);
      closeColorPopover();
    });
  });

  sizeSlider.addEventListener('input', () => {
    state.sizeScale = parseFloat(sizeSlider.value) || 1;
    updateEraserCursorSize();
    showSizePreview();
  });

  sizeSlider.addEventListener('pointerdown', () => {
    showSizePreview();
  });

  sizeSlider.addEventListener('pointerup', () => hideSizePreview(260));
  sizeSlider.addEventListener('pointercancel', () => hideSizePreview(120));
  sizeSlider.addEventListener('change', () => hideSizePreview(260));

  btnColor.addEventListener('click', (e) => {
    e.stopPropagation();
    if (state.colorPopoverOpen) {
      closeColorPopover();
    } else {
      openColorPopover();
    }
  });

  btnTheme.addEventListener('click', toggleTheme);
  btnClear.addEventListener('click', clearBoard);
  btnUndoClear.addEventListener('click', undoClear);

  // 点击工具栏与色卡外部时收起色卡
  document.addEventListener('pointerdown', (e) => {
    if (!state.colorPopoverOpen) return;
    if (!colorPopover.contains(e.target) && !toolbar.contains(e.target)) {
      closeColorPopover();
    }
  });

  // 监听窗口大小与横竖屏旋转
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (resizeTimer) cancelAnimationFrame(resizeTimer);
    resizeTimer = requestAnimationFrame(() => resizeCanvas(true));
  });

  // =========================================================
  // 10. 初始化
  // =========================================================
  resizeCanvas(false);
  renderColorSwatches();
  updateColorUI();
  selectTool('brush');

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
