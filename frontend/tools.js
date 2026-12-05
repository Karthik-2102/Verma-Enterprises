/* Verma Enterprises — Online Tools (tools.js) v2.0 - Fully client-side. Zero server uploads. Zero API keys. - Tools: - 1. Image Resizer — pixel / percentage modes, aspect-ratio lock, - live preview on dimension input, crop support - 2. BG Remover — external redirect links - 3. Image Compressor — smart size-only compression (no quality loss), - crop before compress, quality slider, live size diff - 4. File Converter — high-quality format conversion with filename preservation - Dependencies (loaded via CDN in index.html): - jspdf.umd.min.js v2.5.1 - pdf.min.js v3.11 (Mozilla pdf.js) - heic2any v0.0.4 */

"use strict";

/* SHARED HELPERS */

/** Strip extension from filename: "photo.jpg" → "photo" */
function baseName(filename) {
  return filename.replace(/\.[^.]+$/, "");
}

/** Load an image File into an HTMLImageElement (returns Promise) */
function loadImgFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload  = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = reject;
    img.src = url;
  });
}

/** Draw an image into a canvas scaled to maxW×maxH while keeping aspect ratio */
function drawFit(canvas, img, maxW = 340, maxH = 220) {
  const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
  canvas.width  = Math.round(img.width  * ratio);
  canvas.height = Math.round(img.height * ratio);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
}

/** Draw an image into a canvas at exact w×h */
function drawExact(canvas, img, w, h) {
  canvas.width  = w;
  canvas.height = h;
  canvas.getContext("2d").drawImage(img, 0, 0, w, h);
}

/** Format bytes to human-readable string */
function fmtBytes(bytes) {
  if (bytes < 1024)         return bytes + " B";
  if (bytes < 1024 * 1024)  return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(2) + " MB";
}

/** canvas.toBlob as a Promise */
function canvasToBlob(canvas, mime = "image/jpeg", quality = 0.92) {
  return new Promise(res => canvas.toBlob(res, mime, quality));
}

/** Trigger a file download from a Blob */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a   = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Global drag-over / drag-leave visual state for tool drop zones */
function toolDragOver(e, zoneId) {
  e.preventDefault();
  document.getElementById(zoneId)?.classList.add("tdz-active");
}
function toolDragLeave(zoneId) {
  document.getElementById(zoneId)?.classList.remove("tdz-active");
}
function toolDrop(e, inputId) {
  e.preventDefault();
  const input = document.getElementById(inputId);
  const zone  = e.currentTarget;
  zone?.classList.remove("tdz-active");
  if (!input || !e.dataTransfer?.files?.length) return;
  const dt = new DataTransfer();
  Array.from(e.dataTransfer.files).forEach(f => dt.items.add(f));
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Switch active tool tab */
function switchTool(name, tabEl) {
  document.querySelectorAll(".tool-tab").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".tool-panel").forEach(p => p.classList.remove("active"));
  tabEl?.classList.add("active");
  document.getElementById("tool-" + name)?.classList.add("active");
}

/* UNIVERSAL CROP MODULE - Shared by Resizer and Compressor */
let _cropState = {
  active: false,
  img: null,
  startX: 0, startY: 0,
  endX: 0,   endY: 0,
  isDragging: false,
  canvas: null,
  onDone: null,   // callback(croppedCanvas)
  onCancel: null,
};

function cropOpen(img, overlayId, onDone, onCancel) {
  _cropState.img      = img;
  _cropState.onDone   = onDone;
  _cropState.onCancel = onCancel;
  _cropState.active   = true;

  const overlay = document.getElementById(overlayId);
  overlay.style.display = "flex";

  const canvas = document.getElementById(overlayId + "Canvas");
  _cropState.canvas = canvas;

  // Scale the image to fit inside the crop canvas area (max 700x500)
  const maxW = Math.min(700, window.innerWidth - 60);
  const maxH = 460;
  const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
  canvas.width  = Math.round(img.width  * ratio);
  canvas.height = Math.round(img.height * ratio);
  _cropState.scaleRatio = ratio;

  cropDraw();
}

function cropDraw(sel) {
  const canvas = _cropState.canvas;
  if (!canvas) return;
  const ctx  = canvas.getContext("2d");
  const img  = _cropState.img;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  if (sel) {
    const { x, y, w, h } = sel;
    // Dim the outside
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Clear the selection area (show the image inside)
    ctx.clearRect(x, y, w, h);
    ctx.drawImage(img, x / _cropState.scaleRatio, y / _cropState.scaleRatio,
      w / _cropState.scaleRatio, h / _cropState.scaleRatio, x, y, w, h);
    // Draw dashed border
    ctx.strokeStyle = "#E57E2F";
    ctx.lineWidth   = 2;
    ctx.setLineDash([6, 3]);
    ctx.strokeRect(x, y, w, h);
    // Corner handles
    ctx.setLineDash([]);
    ctx.fillStyle = "#E57E2F";
    [[x,y],[x+w,y],[x,y+h],[x+w,y+h]].forEach(([cx,cy]) => {
      ctx.fillRect(cx-5, cy-5, 10, 10);
    });
  }
}

function _cropSetupEvents(overlayId) {
  const canvas = document.getElementById(overlayId + "Canvas");
  if (!canvas || canvas._cropEventsSet) return;
  canvas._cropEventsSet = true;

  function getPos(e) {
    const rect = canvas.getBoundingClientRect();
    const touch = e.touches ? e.touches[0] : e;
    return {
      x: Math.max(0, Math.min(canvas.width,  (touch.clientX - rect.left) * (canvas.width  / rect.width))),
      y: Math.max(0, Math.min(canvas.height, (touch.clientY - rect.top)  * (canvas.height / rect.height))),
    };
  }

  canvas.addEventListener("mousedown",  e => { const p = getPos(e); _cropState.startX = p.x; _cropState.startY = p.y; _cropState.isDragging = true; });
  canvas.addEventListener("mousemove",  e => {
    if (!_cropState.isDragging) return;
    const p = getPos(e);
    _cropState.endX = p.x; _cropState.endY = p.y;
    const sel = _cropGetSel();
    cropDraw(sel.w > 4 && sel.h > 4 ? sel : null);
  });
  canvas.addEventListener("mouseup",    () => { _cropState.isDragging = false; });
  canvas.addEventListener("touchstart", e => { e.preventDefault(); const p = getPos(e); _cropState.startX = p.x; _cropState.startY = p.y; _cropState.isDragging = true; }, { passive: false });
  canvas.addEventListener("touchmove",  e => {
    e.preventDefault();
    if (!_cropState.isDragging) return;
    const p = getPos(e);
    _cropState.endX = p.x; _cropState.endY = p.y;
    const sel = _cropGetSel();
    cropDraw(sel.w > 4 && sel.h > 4 ? sel : null);
  }, { passive: false });
  canvas.addEventListener("touchend",   () => { _cropState.isDragging = false; });
}

function _cropGetSel() {
  return {
    x: Math.min(_cropState.startX, _cropState.endX),
    y: Math.min(_cropState.startY, _cropState.endY),
    w: Math.abs(_cropState.endX - _cropState.startX),
    h: Math.abs(_cropState.endY - _cropState.startY),
  };
}

function cropApply(overlayId) {
  const sel = _cropGetSel();
  if (sel.w < 5 || sel.h < 5) {
    toolToast("Draw a crop area first", "warn");
    return;
  }
  // Extract the actual pixel region from the original image at full resolution
  const r    = _cropState.scaleRatio;
  const srcX = Math.round(sel.x / r);
  const srcY = Math.round(sel.y / r);
  const srcW = Math.round(sel.w / r);
  const srcH = Math.round(sel.h / r);

  const out  = document.createElement("canvas");
  out.width  = srcW;
  out.height = srcH;
  out.getContext("2d").drawImage(_cropState.img, srcX, srcY, srcW, srcH, 0, 0, srcW, srcH);

  document.getElementById(overlayId).style.display = "none";
  _cropState.active = false;
  _cropState.onDone && _cropState.onDone(out, srcW, srcH);
}

function cropCancel(overlayId) {
  document.getElementById(overlayId).style.display = "none";
  _cropState.active = false;
  _cropState.onCancel && _cropState.onCancel();
}

/* ① IMAGE RESIZER (enhanced) - - Live preview when user types dimensions - - Crop before resize - - Output filename: filename-resized.ext */
let _resizerFile  = null;   // original File object (for naming)
let _resizerImg   = null;   // current HTMLImageElement (may be post-crop)
let _resizerBlob  = null;

function resizerLoad(input) {
  const file = input.files?.[0];
  if (!file) return;
  _resizerFile = file;

  if (/heic|heif/i.test(file.type || file.name)) {
    toolToast("Converting HEIC…", "info");
    heic2any({ blob: file, toType: "image/jpeg", quality: 0.95 })
      .then(blob => _resizerInit(new File([blob], file.name.replace(/\.(heic|heif)$/i, ".jpg"), { type: "image/jpeg" }), file))
      .catch(() => toolToast("HEIC conversion failed", "error"));
    return;
  }
  _resizerInit(file, file);
}

async function _resizerInit(file, originalFile) {
  try {
    if (originalFile) _resizerFile = originalFile;
    const img = await loadImgFile(file);
    _resizerImg = img;

    const origCanvas = document.getElementById("resizerOrigCanvas");
    drawFit(origCanvas, img);
    document.getElementById("resizerOrigSize").textContent =
      img.width + " × " + img.height + " px · " + fmtBytes(file.size);

    document.getElementById("resizerW").value = img.width;
    document.getElementById("resizerH").value = img.height;

    document.getElementById("resizerControls").style.display = "block";
    document.getElementById("resizerDrop").style.display     = "none";
    resizerPreview();
  } catch { toolToast("Could not read image", "error"); }
}

function resizerPreview() {
  if (!_resizerImg) return;
  const { w, h } = _resizerDims();
  const outCanvas = document.getElementById("resizerOutCanvas");
  drawFit(outCanvas, _resizerImg);

  const tmp  = document.createElement("canvas");
  const fmt  = document.getElementById("resizerFmt").value;
  const qual = fmt === "image/png" ? 1 : 0.92;
  drawExact(tmp, _resizerImg, w, h);
  canvasToBlob(tmp, fmt, qual).then(blob => {
    _resizerBlob = blob;
    document.getElementById("resizerOutSize").textContent =
      w + " × " + h + " px · ~" + fmtBytes(blob.size);
  });
}

/** Show a live "→ 400 × 500 px" hint below the dimension inputs */
function resizerUpdateHint() {
  const hintEl = document.getElementById("resizerDimHint");
  if (!hintEl || !_resizerImg) return;
  const { w, h } = _resizerDims();
  hintEl.textContent = "→ Preview: " + w + " × " + h + " px";
}

function resizerSyncAR(changed) {
  if (!_resizerImg) return;
  if (!document.getElementById("resizerAR").checked) { resizerPreview(); return; }
  const ar   = _resizerImg.width / _resizerImg.height;
  const mode = document.getElementById("resizerMode").value;
  const max  = mode === "pct" ? 500 : 10000;

  if (changed === "w") {
    let w = parseInt(document.getElementById("resizerW").value) || 1;
    w = Math.min(w, max);
    document.getElementById("resizerH").value = Math.round(w / ar);
  } else {
    let h = parseInt(document.getElementById("resizerH").value) || 1;
    h = Math.min(h, max);
    document.getElementById("resizerW").value = Math.round(h * ar);
  }
  resizerPreview();
}

function _resizerDims() {
  const mode = document.getElementById("resizerMode").value;
  let w = parseInt(document.getElementById("resizerW").value) || _resizerImg.width;
  let h = parseInt(document.getElementById("resizerH").value) || _resizerImg.height;
  if (mode === "pct") {
    w = Math.round(_resizerImg.width  * w / 100);
    h = Math.round(_resizerImg.height * h / 100);
  }
  return { w: Math.max(1, w), h: Math.max(1, h) };
}

function resizerCrop() {
  if (!_resizerImg) return toolToast("Load an image first", "warn");
  _cropSetupEvents("resizerCropOverlay");
  _cropState.startX = _cropState.startY = _cropState.endX = _cropState.endY = 0;
  cropOpen(_resizerImg, "resizerCropOverlay",
    (croppedCanvas, w, h) => {
      // Replace working image with cropped version
      const croppedImg = new Image();
      croppedImg.onload = () => {
        _resizerImg = croppedImg;
        document.getElementById("resizerW").value = w;
        document.getElementById("resizerH").value = h;
        const origCanvas = document.getElementById("resizerOrigCanvas");
        drawFit(origCanvas, croppedImg);
        document.getElementById("resizerOrigSize").textContent =
          w + " × " + h + " px (cropped)";
        resizerPreview();
        toolToast("Cropped — adjust size and download", "success");
      };
      croppedImg.src = croppedCanvas.toDataURL();
    },
    () => {}
  );
}

async function resizerDownload() {
  if (!_resizerImg) return toolToast("Load an image first", "warn");
  const { w, h } = _resizerDims();
  const fmt  = document.getElementById("resizerFmt").value;
  const qual = fmt === "image/png" ? 1 : 0.92;
  const tmp  = document.createElement("canvas");
  drawExact(tmp, _resizerImg, w, h);
  const blob = await canvasToBlob(tmp, fmt, qual);
  const ext  = fmt.split("/")[1];
  const name = _resizerFile ? baseName(_resizerFile.name) + "-resized." + ext : "resized." + ext;
  downloadBlob(blob, name);
  toolToast("Downloaded", "success");
}

function resizerReset() {
  _resizerImg  = null;
  _resizerBlob = null;
  _resizerFile = null;
  document.getElementById("resizerControls").style.display = "none";
  document.getElementById("resizerDrop").style.display     = "";
  document.getElementById("resizerInput").value            = "";
  const oc = document.getElementById("resizerOrigCanvas");
  const tc = document.getElementById("resizerOutCanvas");
  oc.getContext("2d").clearRect(0, 0, oc.width, oc.height);
  tc.getContext("2d").clearRect(0, 0, tc.width, tc.height);
  oc.width = tc.width = 0;
  document.getElementById("resizerOrigSize").textContent = "";
  document.getElementById("resizerOutSize").textContent  = "";
}

/* ③ IMAGE COMPRESSOR (Target Size KB/MB + Multi-Step Crisp Downscale) - - Preserves crispness when shrinking e.g. 5 MB -> 50 KB by pairing - progressive 2x high-quality resampling with high JPEG/WEBP quality - (>= 0.72) rather than crushing full-size dimensions to 5% quality. */
let _compFile      = null;
let _compImg       = null;
let _compBlob      = null;
let _compOrigSize  = 0;
let _compTimer     = null;

/** Progressive high-quality 2x step-down resampling to keep text & edges crisp */
function drawHighQualityScaledCanvas(img, targetW, targetH, fillWhiteBg = false) {
  let curW = img.width;
  let curH = img.height;
  let src  = img;

  while (curW * 0.55 > targetW && curH * 0.55 > targetH) {
    const nextW = Math.max(targetW, Math.round(curW * 0.55));
    const nextH = Math.max(targetH, Math.round(curH * 0.55));
    const step  = document.createElement("canvas");
    step.width  = nextW;
    step.height = nextH;
    const sctx  = step.getContext("2d");
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = "high";
    sctx.drawImage(src, 0, 0, nextW, nextH);
    src  = step;
    curW = nextW;
    curH = nextH;
  }

  const out = document.createElement("canvas");
  out.width  = targetW;
  out.height = targetH;
  const ctx  = out.getContext("2d");
  if (fillWhiteBg) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, targetW, targetH);
  return out;
}

/**
 * Jointly optimize quality & progressive resolution so e.g. a 5 MB image
 * reaches 50 KB or 20 KB with maximum visual sharpness.
 */
async function smartCompressToTarget(img, mime, targetBytes, maxQual = 0.92) {
  const fillBg = mime === "image/jpeg";
  const encodeAtScale = async (scale, minQ, maxQ) => {
    const w = Math.max(120, Math.round(img.width * scale));
    const h = Math.max(120, Math.round(img.height * scale));
    const c = drawHighQualityScaledCanvas(img, w, h, fillBg);

    if (mime === "image/png") {
      const b = await canvasToBlob(c, mime, 1);
      return { blob: b, qual: 1, w, h };
    }

    const qMinBlob = await canvasToBlob(c, mime, minQ);
    if (qMinBlob.size > targetBytes) {
      return { blob: qMinBlob, qual: minQ, w, h, exceeded: true };
    }

    let lo = minQ, hi = maxQ, best = qMinBlob, bestQ = minQ;
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) / 2;
      const b   = await canvasToBlob(c, mime, mid);
      if (b.size <= targetBytes) { best = b; bestQ = mid; lo = mid; }
      else { hi = mid; }
      if (hi - lo < 0.015) break;
    }
    return { blob: best, qual: bestQ, w, h, exceeded: false };
  };

  // Pass 1: Keep original resolution if high visual quality (>= 0.72) fits target
  const fullTry = await encodeAtScale(1, 0.72, maxQual);
  if (!fullTry.exceeded) return fullTry;

  // Pass 2: Progressive crisp downscale steps while holding quality high [0.72..0.90]
  const scales = [0.82, 0.68, 0.56, 0.45, 0.36, 0.28, 0.22, 0.16, 0.12];
  let bestOverall = fullTry;
  for (const sc of scales) {
    const res = await encodeAtScale(sc, 0.72, Math.min(0.90, maxQual));
    bestOverall = res;
    if (!res.exceeded) return res;
  }

  // Pass 3: Fallback finer quality search only for extreme KB targets (e.g. 10 KB)
  const fallback = await encodeAtScale(0.18, 0.35, 0.72);
  return fallback.blob.size < bestOverall.blob.size ? fallback : bestOverall;
}

function compSetTarget(val, unit = "kb") {
  const inp = document.getElementById("compTargetSize");
  const uEl = document.getElementById("compTargetUnit");
  if (inp) inp.value = val;
  if (uEl && unit) uEl.value = unit;
  compPreview();
}

function compSchedulePreview() {
  clearTimeout(_compTimer);
  _compTimer = setTimeout(() => compPreview(), 220);
}

async function compLoad(input) {
  const file = input.files?.[0];
  if (!file) return;
  _compFile = file;

  if (/heic|heif/i.test(file.type || file.name)) {
    toolToast("Converting HEIC image automatically…", "info");
    try {
      const conv = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.95 });
      const b = Array.isArray(conv) ? conv[0] : conv;
      _compFile = new File([b], baseName(file.name) + ".jpg", { type: "image/jpeg" });
    } catch {
      toolToast("Please convert HEIC using the Format Converter tab", "warn");
      return;
    }
  }

  try {
    const img = await loadImgFile(_compFile);
    _compImg      = img;
    _compOrigSize = file.size;

    const origCanvas = document.getElementById("compOrigCanvas");
    drawFit(origCanvas, img);
    document.getElementById("compOrigSize").textContent =
      `${fmtBytes(file.size)} · ${img.width}×${img.height} px`;

    document.getElementById("compDrop").style.display     = "none";
    document.getElementById("compControls").style.display = "block";
    compPreview();
  } catch { toolToast("Could not read image", "error"); }
}

async function compPreview() {
  if (!_compImg) return;

  const sliderPct = parseInt(document.getElementById("compQual").value, 10) || 85;
  document.getElementById("compQualVal").textContent = sliderPct;

  const fmtEl    = document.getElementById("compFmt");
  const fmt      = fmtEl.value;
  const tVal     = parseFloat(document.getElementById("compTargetSize")?.value);
  const tUnit    = document.getElementById("compTargetUnit")?.value || "kb";
  const targetB  = tVal > 0 ? Math.round(tUnit === "mb" ? tVal * 1024 * 1024 : tVal * 1024) : null;

  const badgeEl  = document.getElementById("compSaving");
  const outSzEl  = document.getElementById("compOutSize");
  const maxQual  = 0.55 + (sliderPct / 100) * 0.43; // 0.55..0.98

  let result;
  if (targetB) {
    if (fmt === "image/png" && _compOrigSize > targetB * 2) {
      fmtEl.value = "image/webp";
      toolToast("Switched to WEBP to achieve exact target KB with high quality", "info");
    }
    const activeFmt = fmtEl.value;
    result = await smartCompressToTarget(_compImg, activeFmt, targetB, maxQual);
  } else {
    const c = drawHighQualityScaledCanvas(_compImg, _compImg.width, _compImg.height, fmt === "image/jpeg");
    const q = fmt === "image/png" ? 1 : maxQual;
    const blob = await canvasToBlob(c, fmt, q);
    result = { blob, qual: q, w: _compImg.width, h: _compImg.height };
  }

  _compBlob = result.blob;

  // Render the ACTUAL compressed image onto output canvas so preview reflects true clarity
  const outCanvas = document.getElementById("compOutCanvas");
  try {
    const url = URL.createObjectURL(result.blob);
    const outImg = new Image();
    outImg.onload = () => {
      drawFit(outCanvas, outImg);
      URL.revokeObjectURL(url);
    };
    outImg.src = url;
  } catch {
    drawFit(outCanvas, _compImg);
  }

  const saved = _compOrigSize - result.blob.size;
  const pct   = Math.round((saved / _compOrigSize) * 100);
  outSzEl.textContent = `${fmtBytes(result.blob.size)} · ${result.w}×${result.h} px`;

  if (targetB && result.blob.size <= targetB) {
    badgeEl.textContent = `Target matched: ${fmtBytes(result.blob.size)} (${pct}% smaller, ${Math.round(result.qual * 100)}% encoding clarity)`;
    badgeEl.className   = "comp-saving-badge comp-saving-good";
  } else if (saved > 0) {
    badgeEl.textContent = `${pct}% smaller — saved ${fmtBytes(saved)} (${result.w}×${result.h} px @ ${Math.round(result.qual * 100)}% quality)`;
    badgeEl.className   = "comp-saving-badge comp-saving-good";
  } else {
    badgeEl.textContent = `Output is ${fmtBytes(result.blob.size)} — try WEBP or enter a smaller target KB`;
    badgeEl.className   = "comp-saving-badge comp-saving-warn";
  }
}

function compCrop() {
  if (!_compImg) return toolToast("Load an image first", "warn");
  _cropSetupEvents("compCropOverlay");
  _cropState.startX = _cropState.startY = _cropState.endX = _cropState.endY = 0;
  cropOpen(_compImg, "compCropOverlay",
    (croppedCanvas, w, h) => {
      const croppedImg = new Image();
      croppedImg.onload = () => {
        _compImg = croppedImg;
        const origCanvas = document.getElementById("compOrigCanvas");
        drawFit(origCanvas, croppedImg);
        document.getElementById("compOrigSize").textContent =
          fmtBytes(_compOrigSize) + " (original) · " + w + "×" + h + " px (cropped)";
        compPreview();
        toolToast("Cropped — compressed preview updated", "success");
      };
      croppedImg.src = croppedCanvas.toDataURL();
    },
    () => {}
  );
}

async function compDownload() {
  if (!_compBlob) return toolToast("Load an image first", "warn");
  const ext  = document.getElementById("compFmt").value.split("/")[1];
  const name = _compFile ? baseName(_compFile.name) + "-compressed." + ext : "compressed." + ext;
  downloadBlob(_compBlob, name);
  toolToast("Downloaded", "success");
}

function compReset() {
  _compImg = _compBlob = _compFile = null;
  _compOrigSize = 0;
  document.getElementById("compControls").style.display = "none";
  document.getElementById("compDrop").style.display     = "";
  document.getElementById("compInput").value            = "";
  if (document.getElementById("compTargetSize")) document.getElementById("compTargetSize").value = "";
  const oc = document.getElementById("compOrigCanvas");
  const tc = document.getElementById("compOutCanvas");
  [oc, tc].forEach(c => { if (c) { c.getContext("2d")?.clearRect(0, 0, c.width, c.height); c.width = 0; } });
  document.getElementById("compSaving").textContent = "";
}

/* ④ FILE CONVERTER (enhanced) - - High quality output — canvas quality 0.95 for JPEG - - Filename preserved: filename-converted.ext */

const CONV_ACCEPT = {
  docx2pdf : ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf2docx : "application/pdf,.pdf",
  docx2txt : ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf2txt  : "application/pdf,.pdf",
  txt2pdf  : ".txt,.md,.log,.csv,text/plain",
  xls2xlsx : ".xls,.xlsx,.ods,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsx2xls : ".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel",
  xlsx2csv : ".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel",
  csv2xlsx : ".csv,text/csv",
  xlsx2pdf : ".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel",
  xlsx2json: ".xlsx,.xls,.csv",
  json2xlsx: ".json,application/json",
  json2csv : ".json,application/json",
  img2pdf  : "image/*,.heic,.heif,.svg,.avif",
  pdf2jpg  : "application/pdf,.pdf",
  pdf2png  : "application/pdf,.pdf",
  heic2jpg : ".heic,.heif",
  heic2png : ".heic,.heif",
  svg2png  : ".svg,image/svg+xml",
  any2webp : "image/*,.heic,.heif,.svg,.avif",
  any2jpg  : "image/*,.heic,.heif,.svg,.avif",
  any2png  : "image/*,.heic,.heif,.svg,.avif"
};

const CONV_HINTS = {
  docx2pdf : "Microsoft Word (.docx) → Formatted PDF",
  pdf2docx : "PDF → Editable Microsoft Word (.docx)",
  docx2txt : "Microsoft Word (.docx) → Plain Text (.txt)",
  pdf2txt  : "PDF → Extract clean text (.txt)",
  txt2pdf  : "Plain Text / Markdown (.txt / .md) → Clean A4 PDF",
  xls2xlsx : "Legacy Excel (.xls) → Modern Excel (.xlsx)",
  xlsx2xls : "Excel (.xlsx) → Legacy Excel (.xls)",
  xlsx2csv : "Excel (.xlsx / .xls) → Comma-Separated CSV",
  csv2xlsx : "CSV Table → Excel Workbook (.xlsx)",
  xlsx2pdf : "Excel Workbook (.xlsx / .xls) → PDF Report",
  xlsx2json: "Excel / CSV → Structured JSON Array",
  json2xlsx: "JSON Array → Excel Workbook (.xlsx)",
  json2csv : "JSON Array → CSV Spreadsheet",
  img2pdf  : "JPG · PNG · WEBP · SVG (multiple images allowed)",
  pdf2jpg  : "PDF → High-Resolution JPG Images",
  pdf2png  : "PDF → Crisp Lossless PNG Images",
  heic2jpg : "iPhone HEIC / HEIF → JPG",
  heic2png : "iPhone HEIC / HEIF → PNG",
  svg2png  : "SVG Vector → Crisp Transparent PNG",
  any2webp : "Any Image Format → Ultra-Small WEBP",
  any2jpg  : "Any Image Format → Universal JPG",
  any2png  : "Any Image Format → Transparent PNG"
};

const IMG_SIZE_TYPES = new Set(["any2webp", "any2jpg", "any2png", "heic2jpg", "heic2png", "svg2png"]);

function convUpdateAccept() {
  const type  = document.getElementById("convFrom").value;
  const input = document.getElementById("convInput");
  input.accept   = CONV_ACCEPT[type] || "*/*";
  input.multiple = (type === "img2pdf" || type === "heic2jpg" || type === "heic2png");
  document.getElementById("convDropHint").textContent  = CONV_HINTS[type] || "";
  document.getElementById("convOutputList").innerHTML  = "";
  document.getElementById("convWorking").style.display = "none";

  const sizeGroup = document.getElementById("convTargetSizeGroup");
  if (sizeGroup) sizeGroup.style.display = IMG_SIZE_TYPES.has(type) ? "" : "none";
  convTargetSizeHint();
}

/** Show a live hint: e.g. "→ Target: 200 KB" */
function convTargetSizeHint() {
  const el   = document.getElementById("convTargetHint");
  if (!el) return;
  const val  = parseFloat(document.getElementById("convTargetSize")?.value);
  const unit = document.getElementById("convTargetUnit")?.value;
  if (!val || val <= 0) { el.textContent = ""; return; }
  el.textContent = "Target: " + val + " " + unit.toUpperCase();
}

/** Get target bytes from UI inputs (returns null if not set) */
function convGetTargetBytes() {
  const val  = parseFloat(document.getElementById("convTargetSize")?.value);
  const unit = document.getElementById("convTargetUnit")?.value;
  if (!val || val <= 0) return null;
  return unit === "mb" ? val * 1024 * 1024 : val * 1024;
}

async function convLoad(files) {
  if (!files?.length) return;
  const fileArr = Array.from(files);
  const type    = document.getElementById("convFrom").value;
  const listEl  = document.getElementById("convOutputList");
  const working = document.getElementById("convWorking");
  const msgEl   = document.getElementById("convWorkingMsg");

  listEl.innerHTML      = "";
  working.style.display = "flex";
  msgEl.textContent     = "Queued for conversion...";

  const runTask = async ({ setProgress, isCancelled }) => {
    setProgress(15, `Converting (${type.toUpperCase()})...`);
    switch (type) {
      case "docx2pdf":  await convDocx2Pdf(fileArr[0], setProgress); break;
      case "pdf2docx":  await convPdf2Docx(fileArr[0], setProgress, isCancelled); break;
      case "docx2txt":  await convDocx2Txt(fileArr[0]); break;
      case "pdf2txt":   await convPdf2Txt(fileArr[0], setProgress, isCancelled); break;
      case "txt2pdf":   await convTxt2Pdf(fileArr[0]); break;
      case "xls2xlsx":  await convSheet(fileArr[0], "xlsx"); break;
      case "xlsx2xls":  await convSheet(fileArr[0], "xls"); break;
      case "xlsx2csv":  await convSheet(fileArr[0], "csv"); break;
      case "csv2xlsx":  await convSheet(fileArr[0], "xlsx"); break;
      case "xlsx2json": await convSheetJson(fileArr[0]); break;
      case "xlsx2pdf":  await convSheetPdf(fileArr[0]); break;
      case "json2xlsx": await convJsonToSheet(fileArr[0], "xlsx"); break;
      case "json2csv":  await convJsonToSheet(fileArr[0], "csv"); break;
      case "img2pdf":   await convImg2Pdf(fileArr, setProgress, isCancelled); break;
      case "pdf2jpg":   await convPdf2Imgs(fileArr[0], "image/jpeg", "jpg", setProgress, isCancelled); break;
      case "pdf2png":   await convPdf2Imgs(fileArr[0], "image/png", "png", setProgress, isCancelled); break;
      case "heic2jpg":  await convHeic(fileArr, "image/jpeg", "jpg", setProgress, isCancelled); break;
      case "heic2png":  await convHeic(fileArr, "image/png", "png", setProgress, isCancelled); break;
      case "svg2png":   await convCanvas(fileArr[0], "image/png", "png"); break;
      case "any2webp":  await convCanvas(fileArr[0], "image/webp", "webp"); break;
      case "any2jpg":   await convCanvas(fileArr[0], "image/jpeg", "jpg"); break;
      case "any2png":   await convCanvas(fileArr[0], "image/png", "png"); break;
      default: throw new Error("Unsupported conversion mode");
    }
    setProgress(100, "Complete");
  };

  try {
    if (window.VETaskQueue) {
      await window.VETaskQueue.enqueueLocal({
        title: `Convert ${fileArr.length} file${fileArr.length > 1 ? "s" : ""} (${type})`,
        meta: fileArr[0]?.name || "",
        run: runTask
      });
    } else {
      await runTask({ setProgress: () => {}, isCancelled: () => false });
    }
  } catch (err) {
    console.error("Conversion error:", err);
    if (err?.message !== "Task cancelled") {
      toolToast("Conversion failed: " + (err.message || "unknown error"), "error");
    }
  } finally {
    working.style.display = "none";
  }
}

/* ── DOCX PDF (clean paged text & headings via mammoth + jsPDF) ── */
async function convDocx2Pdf(file, setProgress = () => {}) {
  if (!window.mammoth) throw new Error("Mammoth DOCX parser still loading — try again in a second");
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) throw new Error("jsPDF not loaded");

  setProgress(35, "Reading Word document...");
  const buf = await file.arrayBuffer();
  const { value: rawText } = await window.mammoth.extractRawText({ arrayBuffer: buf });
  const text = String(rawText || "").replace(/\r\n/g, "\n").trim();
  if (!text) throw new Error("No readable text found inside DOCX");

  setProgress(70, "Laying out PDF pages...");
  const blob = renderPlainTextToPdfBlob(text, baseName(file.name));
  convAddRow(blob, baseName(file.name) + ".pdf", "PDF");
  toolToast("DOCX converted to PDF", "success");
}

/* ── DOCX TXT ── */
async function convDocx2Txt(file) {
  if (!window.mammoth) throw new Error("Mammoth DOCX parser not loaded");
  const buf = await file.arrayBuffer();
  const { value } = await window.mammoth.extractRawText({ arrayBuffer: buf });
  const blob = new Blob([value || ""], { type: "text/plain;charset=utf-8" });
  convAddRow(blob, baseName(file.name) + ".txt", "TXT");
  toolToast("Extracted text from Word document", "success");
}

/* ── TXT / MD PDF ── */
async function convTxt2Pdf(file) {
  const text = await file.text();
  const blob = renderPlainTextToPdfBlob(text, baseName(file.name));
  convAddRow(blob, baseName(file.name) + ".pdf", "PDF");
  toolToast("Text converted to PDF", "success");
}

function renderPlainTextToPdfBlob(text, title = "Document") {
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) throw new Error("jsPDF not loaded");

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 46;
  const maxW   = doc.internal.pageSize.getWidth() - margin * 2;
  const maxH   = doc.internal.pageSize.getHeight() - margin;
  let y = 52;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.setProperties({ title });

  const paragraphs = String(text || "").split(/\n/);
  for (const para of paragraphs) {
    if (!para.trim()) { y += 10; continue; }
    const lines = doc.splitTextToSize(para.trim(), maxW);
    for (const line of lines) {
      if (y > maxH) { doc.addPage(); y = 52; }
      doc.text(line, margin, y);
      y += 15;
    }
    y += 4;
  }
  return doc.output("blob");
}

/* ── PDF Text Extractor (.txt) ── */
async function _extractPdfPagesText(file, setProgress = () => {}, isCancelled = () => false) {
  if (!window.pdfjsLib) throw new Error("pdf.js not loaded");
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    if (isCancelled()) throw new Error("Task cancelled");
    setProgress(15 + Math.round((p / pdf.numPages) * 70), `Extracting page ${p}/${pdf.numPages}...`);
    await new Promise(r => setTimeout(r, 0));
    const page = await pdf.getPage(p);
    const tc   = await page.getTextContent();
    let lines = [], curLine = [], lastY = null;
    for (const item of tc.items) {
      const y = item.transform?.[5];
      if (lastY !== null && Math.abs(y - lastY) > 6 && curLine.length) {
        lines.push(curLine.join(" ").replace(/\s+/g, " ").trim());
        curLine = [];
      }
      if (item.str) curLine.push(item.str);
      lastY = y;
    }
    if (curLine.length) lines.push(curLine.join(" ").replace(/\s+/g, " ").trim());
    pages.push(lines.filter(Boolean));
  }
  return pages;
}

async function convPdf2Txt(file, setProgress, isCancelled) {
  const pages = await _extractPdfPagesText(file, setProgress, isCancelled);
  const full = pages.map((lines, i) => `--- Page ${i + 1} ---\n${lines.join("\n")}`).join("\n\n");
  const blob = new Blob([full], { type: "text/plain;charset=utf-8" });
  convAddRow(blob, baseName(file.name) + ".txt", "TXT");
  toolToast("PDF text extracted", "success");
}

/* ── PDF Real OOXML Microsoft Word (.docx) using JSZip ── */
async function convPdf2Docx(file, setProgress, isCancelled) {
  if (!window.JSZip) throw new Error("JSZip not loaded yet");
  const pages = await _extractPdfPagesText(file, setProgress, isCancelled);
  setProgress(90, "Building Word (.docx) package...");

  const escXml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const bodyXml = pages.map((lines, idx) => {
    const pXml = lines.map(l => `<w:p><w:r><w:t xml:space="preserve">${escXml(l)}</w:t></w:r></w:p>`).join("");
    const br = idx < pages.length - 1 ? `<w:p><w:r><w:br w:type="page"/></w:r></w:p>` : "";
    return pXml + br;
  }).join("");

  const zip = new window.JSZip();
  zip.file("[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
     <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
       <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
       <Default Extension="xml" ContentType="application/xml"/>
       <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
     </Types>`
  );
  zip.folder("_rels").file(".rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
     <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
       <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
     </Relationships>`
  );
  zip.folder("word").file("document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
     <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
       <w:body>${bodyXml || "<w:p><w:r><w:t></w:t></w:r></w:p>"}<w:sectPr/></w:body>
     </w:document>`
  );

  const blob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  });
  convAddRow(blob, baseName(file.name) + ".docx", "DOCX");
  toolToast("PDF converted to Word (.docx)", "success");
}

/* ── Spreadsheets (XLS ↔ XLSX ↔ CSV ↔ JSON ↔ PDF via SheetJS) ── */
async function convSheet(file, bookType) {
  if (!window.XLSX) throw new Error("SheetJS library not loaded yet");
  const buf = await file.arrayBuffer();
  const wb  = XLSX.read(buf, { type: "array" });

  if (bookType === "csv") {
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const csv  = XLSX.utils.sheet_to_csv(firstSheet);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    convAddRow(blob, baseName(file.name) + ".csv", "CSV");
  } else {
    const out = XLSX.write(wb, { bookType, type: "array" });
    const mime = bookType === "xlsx"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "application/vnd.ms-excel";
    convAddRow(new Blob([out], { type: mime }), `${baseName(file.name)}.${bookType}`, bookType.toUpperCase());
  }
  toolToast(`Converted to .${bookType}`, "success");
}

async function convSheetJson(file) {
  if (!window.XLSX) throw new Error("SheetJS library not loaded yet");
  const buf = await file.arrayBuffer();
  const wb  = XLSX.read(buf, { type: "array" });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
  const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
  convAddRow(blob, baseName(file.name) + ".json", "JSON");
  toolToast("Spreadsheet converted to JSON", "success");
}

async function convSheetPdf(file) {
  if (!window.XLSX) throw new Error("SheetJS library not loaded yet");
  const buf  = await file.arrayBuffer();
  const wb   = XLSX.read(buf, { type: "array" });
  const text = wb.SheetNames.map(name => {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1 });
    return `Sheet: ${name}\n` + rows.map(r => r.join("  |  ")).join("\n");
  }).join("\n\n");
  const blob = renderPlainTextToPdfBlob(text || "Empty Workbook", baseName(file.name));
  convAddRow(blob, baseName(file.name) + ".pdf", "PDF");
  toolToast("Excel workbook converted to PDF", "success");
}

async function convJsonToSheet(file, outExt) {
  if (!window.XLSX) throw new Error("SheetJS library not loaded yet");
  const parsed = JSON.parse(await file.text());
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Data");
  if (outExt === "csv") {
    const blob = new Blob([XLSX.utils.sheet_to_csv(ws)], { type: "text/csv;charset=utf-8" });
    convAddRow(blob, baseName(file.name) + ".csv", "CSV");
  } else {
    const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    convAddRow(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), baseName(file.name) + ".xlsx", "XLSX");
  }
  toolToast(`JSON converted to .${outExt}`, "success");
}

/* ── Image(s) PDF ── */
async function convImg2Pdf(files, setProgress = () => {}, isCancelled = () => false) {
  const { jsPDF } = window.jspdf;
  if (!jsPDF) throw new Error("jsPDF not loaded");

  const pdf = new jsPDF({ unit: "px", hotfixes: ["px_scaling"] });
  let isFirst = true;
  let firstName = "";

  for (let i = 0; i < files.length; i++) {
    if (isCancelled()) throw new Error("Task cancelled");
    const file = files[i];
    if (!firstName) firstName = baseName(file.name);
    setProgress(15 + Math.round(((i + 1) / files.length) * 75), `Processing ${file.name}...`);
    await new Promise(r => setTimeout(r, 0));

    let imgFile = file;
    if (/heic|heif/i.test(file.type || file.name)) {
      const blob = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.95 });
      imgFile = new File([Array.isArray(blob) ? blob[0] : blob], file.name.replace(/\.(heic|heif)$/i, ".jpg"), { type: "image/jpeg" });
    }
    const img = await loadImgFile(imgFile);
    const pW = img.width;
    const pH = img.height;
    if (!isFirst) pdf.addPage([pW, pH], pW > pH ? "landscape" : "portrait");
    else { pdf.internal.pageSize.width = pW; pdf.internal.pageSize.height = pH; }
    const canvas = drawHighQualityScaledCanvas(img, pW, pH, true);
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.94), "JPEG", 0, 0, pW, pH);
    isFirst = false;
  }

  const blob    = pdf.output("blob");
  const outName = (firstName || "images") + ".pdf";
  convAddRow(blob, outName, "PDF");
  toolToast("PDF created", "success");
}

/* ── PDF JPG / PNG ── */
async function convPdf2Imgs(file, mime, ext, setProgress = () => {}, isCancelled = () => false) {
  if (!window.pdfjsLib) throw new Error("pdf.js not loaded");
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  const arrayBuf = await file.arrayBuffer();
  const pdf      = await pdfjsLib.getDocument({ data: arrayBuf }).promise;
  const msgEl    = document.getElementById("convWorkingMsg");
  const stem     = baseName(file.name);

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    if (isCancelled()) throw new Error("Task cancelled");
    msgEl.textContent = `Rendering page ${pageNum} of ${pdf.numPages}...`;
    setProgress(Math.round((pageNum / pdf.numPages) * 95), `Page ${pageNum}/${pdf.numPages}`);
    await new Promise(r => setTimeout(r, 0));

    const page     = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 2.5 });
    const canvas   = document.createElement("canvas");
    canvas.width   = viewport.width;
    canvas.height  = viewport.height;
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    const blob    = await canvasToBlob(canvas, mime, 0.95);
    convAddRow(blob, `${stem}-page${pageNum}.${ext}`, ext.toUpperCase());
  }
  toolToast(`All pages converted to ${ext.toUpperCase()}`, "success");
}

/* ── HEIC JPG / PNG ── */
async function convHeic(files, mime, ext, setProgress = () => {}, isCancelled = () => false) {
  for (let i = 0; i < files.length; i++) {
    if (isCancelled()) throw new Error("Task cancelled");
    const file = files[i];
    setProgress(Math.round(((i + 1) / files.length) * 95), `Converting ${file.name}...`);
    const blob    = await heic2any({ blob: file, toType: mime, quality: 0.96 });
    const outBlob = Array.isArray(blob) ? blob[0] : blob;
    convAddRow(outBlob, `${baseName(file.name)}.${ext}`, ext.toUpperCase());
  }
  toolToast(`HEIC converted to ${ext.toUpperCase()}`, "success");
}

/* ── Generic image format conversion (target KB/MB aware) ── */
async function convCanvas(file, mime, ext) {
  let imgFile = file;
  if (/heic|heif/i.test(file.type || file.name)) {
    const blob = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.97 });
    imgFile = new File([Array.isArray(blob) ? blob[0] : blob], "temp.jpg", { type: "image/jpeg" });
  }

  const img         = await loadImgFile(imgFile);
  const targetBytes = convGetTargetBytes();
  let blob;

  if (targetBytes && mime !== "image/png") {
    const opt = await smartCompressToTarget(img, mime, targetBytes, 0.95);
    blob = opt.blob;
  } else {
    const c = drawHighQualityScaledCanvas(img, img.width, img.height, mime === "image/jpeg");
    blob = await canvasToBlob(c, mime, mime === "image/png" ? 1 : 0.95);
  }

  convAddRow(blob, `${baseName(file.name)}.${ext}`, ext.toUpperCase());
  toolToast("Converted cleanly", "success");
}

/** Append a download row to the converter output list */
function convAddRow(blob, filename, icon, containerId = "convOutputList") {
  const listEl = document.getElementById(containerId);
  if (!listEl) return;
  const url = URL.createObjectURL(blob);
  const row = document.createElement("div");
  row.className = "conv-out-row";
  row.innerHTML = `
    <span class="conv-out-icon">${icon}</span>
    <div class="conv-out-info">
      <span class="conv-out-name">${filename}</span>
      <span class="conv-out-size">${fmtBytes(blob.size)}</span>
    </div>
    <a class="tool-action-btn conv-dl-btn" href="${url}" download="${filename}">Download</a>
  `;
  listEl.appendChild(row);
}

/* ⑤ PDF COMPRESSOR (Adaptive Resolution × Quality + Lossless Mode) - - Preserves legible, crisp text even for 15 MB -> 100 KB / 200 KB - by stepping scale down gracefully while holding JPEG clarity high - before ever dropping quality aggressively. */
let _pdfcompFile     = null;
let _pdfcompOrigSize = 0;
let _pdfcompDoc      = null;

const PDFCOMP_PRESETS = {
  screen:   { scale: 1.5, qual: 0.62 },
  ebook:    { scale: 2.0, qual: 0.78 },
  print:    { scale: 2.5, qual: 0.92 },
  adaptive: { scale: 2.1, qual: 0.80 }
};

function pdfcompSetTarget(val, unit = "kb") {
  const inp = document.getElementById("pdfcompTargetSize");
  const uEl = document.getElementById("pdfcompTargetUnit");
  if (inp) inp.value = val;
  if (uEl && unit) uEl.value = unit;
  if (val) {
    const preset = document.getElementById("pdfcompPreset");
    if (preset && preset.value === "lossless") preset.value = "adaptive";
  }
}

async function pdfcompLoad(input) {
  const file = input.files?.[0];
  if (!file) return;
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
    toolToast("Please select a PDF file", "error"); return;
  }
  _pdfcompFile     = file;
  _pdfcompOrigSize = file.size;

  if (!window.pdfjsLib) { toolToast("pdf.js not loaded", "error"); return; }
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  const buf = await file.arrayBuffer();
  _pdfcompDoc = await pdfjsLib.getDocument({ data: buf }).promise;

  document.getElementById("pdfcompFileName").textContent = file.name;
  document.getElementById("pdfcompPages").textContent    = _pdfcompDoc.numPages + " page" + (_pdfcompDoc.numPages > 1 ? "s" : "");
  document.getElementById("pdfcompOrigSize").textContent = fmtBytes(file.size);

  document.getElementById("pdfcompDrop").style.display     = "none";
  document.getElementById("pdfcompControls").style.display = "block";
  document.getElementById("pdfcompResult").style.display   = "none";
  document.getElementById("pdfcompDownloadWrap").innerHTML = "";
}

function pdfcompPresetChange() {
  const v = document.getElementById("pdfcompPreset").value;
  document.getElementById("pdfcompCustomWrap").style.display = v === "custom" ? "" : "none";
}

function pdfcompQualUpdate() {
  document.getElementById("pdfcompQualVal").textContent =
    document.getElementById("pdfcompQual").value;
}

async function pdfcompRun() {
  if (!_pdfcompDoc) return toolToast("Load a PDF first", "warn");

  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) { toolToast("jsPDF not loaded", "error"); return; }

  const preset = document.getElementById("pdfcompPreset").value;
  const presetCfg = PDFCOMP_PRESETS[preset] || PDFCOMP_PRESETS.adaptive;
  const presetQual = preset === "custom"
    ? (parseInt(document.getElementById("pdfcompQual").value, 10) || 78) / 100
    : presetCfg.qual;

  const tVal  = parseFloat(document.getElementById("pdfcompTargetSize").value);
  const tUnit = document.getElementById("pdfcompTargetUnit").value;
  const targetBytes = (tVal > 0) ? (tUnit === "mb" ? tVal * 1024 * 1024 : tVal * 1024) : null;

  const btn     = document.getElementById("pdfcompBtn");
  const working = document.getElementById("pdfcompWorking");
  const msgEl   = document.getElementById("pdfcompWorkingMsg");
  const progBar = document.getElementById("pdfcompProgressBar");

  btn.disabled          = true;
  working.style.display = "flex";
  document.getElementById("pdfcompResult").style.display = "none";
  progBar.style.width   = "0%";

  const numPages = _pdfcompDoc.numPages;
  const scaleCache = new Map();

  const renderPagesAtScale = async (scale, setProgress, isCancelled, pctStart, pctSpan) => {
    if (scaleCache.has(scale)) return scaleCache.get(scale);
    const list = [];
    for (let p = 1; p <= numPages; p++) {
      if (isCancelled()) throw new Error("Task cancelled");
      const pct = pctStart + Math.round((p / numPages) * pctSpan);
      msgEl.textContent = `Rendering page ${p}/${numPages} at ${scale.toFixed(2)}× crisp resolution…`;
      progBar.style.width = pct + "%";
      setProgress(pct, `Page ${p}/${numPages}`);
      await new Promise(r => setTimeout(r, 0));

      const page     = await _pdfcompDoc.getPage(p);
      const viewport = page.getViewport({ scale });
      const canvas   = document.createElement("canvas");
      canvas.width   = Math.round(viewport.width);
      canvas.height  = Math.round(viewport.height);
      const ctx      = canvas.getContext("2d");
      ctx.fillStyle  = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      list.push({ canvas, w: canvas.width, h: canvas.height });
    }
    scaleCache.set(scale, list);
    return list;
  };

  const buildPdfFromCanvases = async (pagesList, q) => {
    const { w: fw, h: fh } = pagesList[0];
    const doc = new jsPDF({
      unit       : "pt",
      format     : [fw * 0.75, fh * 0.75],
      orientation: fw > fh ? "landscape" : "portrait",
      compress   : true
    });
    for (let i = 0; i < pagesList.length; i++) {
      const { canvas, w, h } = pagesList[i];
      if (i > 0) doc.addPage([w * 0.75, h * 0.75], w > h ? "landscape" : "portrait");
      doc.addImage(canvas.toDataURL("image/jpeg", q), "JPEG", 0, 0, w * 0.75, h * 0.75, undefined, "FAST");
    }
    return doc.output("blob");
  };

  const executeCompression = async ({ setProgress, isCancelled }) => {
    let resultBlob;

    if (preset === "lossless" && !targetBytes && window.PDFLib) {
      setProgress(40, "Optimizing PDF object streams losslessly…");
      const srcBuf = await _pdfcompFile.arrayBuffer();
      const doc = await PDFLib.PDFDocument.load(srcBuf, { ignoreEncryption: true });
      doc.setTitle(baseName(_pdfcompFile.name));
      const outBytes = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
      resultBlob = new Blob([outBytes], { type: "application/pdf" });
    } else if (targetBytes) {
      /* Smart Scale × High-Quality Search: keep quality >= 0.60 at best possible scale */
      const candidateScales = [2.1, 1.65, 1.35, 1.1, 0.9, 0.72];
      let chosenBlob = null;

      for (let sIdx = 0; sIdx < candidateScales.length; sIdx++) {
        if (isCancelled()) throw new Error("Task cancelled");
        const sc = candidateScales[sIdx];
        const pagesList = await renderPagesAtScale(sc, setProgress, isCancelled, 10 + sIdx * 10, 8);
        const minGoodBlob = await buildPdfFromCanvases(pagesList, 0.62);

        if (minGoodBlob.size <= targetBytes) {
          let lo = 0.62, hi = 0.94, best = minGoodBlob;
          for (let i = 0; i < 8; i++) {
            const mid = (lo + hi) / 2;
            const b = await buildPdfFromCanvases(pagesList, mid);
            if (b.size <= targetBytes) { best = b; lo = mid; }
            else { hi = mid; }
            if (hi - lo < 0.02) break;
          }
          chosenBlob = best;
          break;
        }
        chosenBlob = minGoodBlob;
      }

      /* Extreme small targets (e.g. multi-page 15MB -> 100KB): fine quality sweep at 0.72x */
      if (chosenBlob && chosenBlob.size > targetBytes) {
        const minPages = await renderPagesAtScale(0.72, setProgress, isCancelled, 75, 10);
        let lo = 0.22, hi = 0.62, best = chosenBlob;
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          const b = await buildPdfFromCanvases(minPages, mid);
          if (b.size <= targetBytes) { best = b; lo = mid; }
          else { hi = mid; }
        }
        chosenBlob = best;
      }
      resultBlob = chosenBlob;
    } else {
      const pagesList = await renderPagesAtScale(presetCfg.scale || 2.0, setProgress, isCancelled, 15, 60);
      setProgress(85, "Assembling PDF…");
      resultBlob = await buildPdfFromCanvases(pagesList, presetQual);
    }

    progBar.style.width = "100%";
    setProgress(100, "Ready for download");

    const saved   = _pdfcompOrigSize - resultBlob.size;
    const pct     = Math.round((saved / _pdfcompOrigSize) * 100);
    const outName = baseName(_pdfcompFile.name) + "-compressed.pdf";

    document.getElementById("pdfcompResultOrig").textContent = fmtBytes(_pdfcompOrigSize);
    document.getElementById("pdfcompResultNew").textContent  = fmtBytes(resultBlob.size);

    const savedEl = document.getElementById("pdfcompResultSaved");
    if (saved > 0) {
      savedEl.textContent = `${fmtBytes(saved)} (${pct}% smaller)`;
      savedEl.style.color = "var(--success, #22C55E)";
    } else if (targetBytes && resultBlob.size > targetBytes) {
      savedEl.textContent = `Smallest reachable cleanly is ${fmtBytes(resultBlob.size)}`;
      savedEl.style.color = "var(--warning, #FBBF24)";
    } else {
      savedEl.textContent = "Optimized cleanly";
      savedEl.style.color = "var(--brand, #14B8A6)";
    }

    const url = URL.createObjectURL(resultBlob);
    document.getElementById("pdfcompDownloadWrap").innerHTML = `
      <a class="tool-action-btn" href="${url}" download="${outName}">Download Compressed PDF</a>
    `;
    document.getElementById("pdfcompResult").style.display = "block";
    toolToast("PDF compressed with preserved clarity", "success");
  };

  try {
    if (window.VETaskQueue) {
      await window.VETaskQueue.enqueueLocal({
        title: `Compress ${_pdfcompFile.name}`,
        meta: targetBytes ? `Target ≤ ${tVal} ${tUnit.toUpperCase()}` : `${numPages} page${numPages > 1 ? "s" : ""}`,
        run: executeCompression
      });
    } else {
      await executeCompression({ setProgress: () => {}, isCancelled: () => false });
    }
  } catch (err) {
    console.error("PDF compress error:", err);
    if (err?.message !== "Task cancelled") {
      toolToast("Compression failed: " + (err.message || "unknown error"), "error");
    }
  } finally {
    btn.disabled          = false;
    working.style.display = "none";
  }
}

function pdfcompReset() {
  _pdfcompFile = null;
  _pdfcompOrigSize = 0;
  _pdfcompDoc  = null;
  document.getElementById("pdfcompControls").style.display = "none";
  document.getElementById("pdfcompDrop").style.display     = "";
  document.getElementById("pdfcompInput").value            = "";
  document.getElementById("pdfcompResult").style.display   = "none";
  document.getElementById("pdfcompDownloadWrap").innerHTML = "";
  document.getElementById("pdfcompProgressBar").style.width = "0%";
}

/* ⑥ PDF MERGER (pdf-lib) */
let _pdfMergeItems = []; // [{ file, name, size, pageCount }]

async function pdfmergeAddFiles(files) {
  if (!files?.length) return;
  if (!window.PDFLib) return toolToast("pdf-lib library is still loading", "warn");

  for (const file of Array.from(files)) {
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) continue;
    try {
      const buf = await file.arrayBuffer();
      const doc = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
      _pdfMergeItems.push({ file, name: file.name, size: file.size, pageCount: doc.getPageCount() });
    } catch {
      toolToast(`Could not read ${file.name}`, "error");
    }
  }
  document.getElementById("pdfmergeInput").value = "";
  pdfmergeRenderList();
}

function pdfmergeRenderList() {
  const drop = document.getElementById("pdfmergeDrop");
  const ctrl = document.getElementById("pdfmergeControls");
  const list = document.getElementById("pdfmergeList");
  if (!ctrl || !list) return;

  if (!_pdfMergeItems.length) {
    if (drop) drop.style.display = "";
    ctrl.style.display = "none";
    list.innerHTML = "";
    return;
  }

  if (drop) drop.style.display = "none";
  ctrl.style.display = "block";
  list.innerHTML = _pdfMergeItems.map((it, idx) => `
    <div class="pdf-q-row">
      <span class="conv-out-icon">#${idx + 1}</span>
      <div class="conv-out-info">
        <span class="conv-out-name">${it.name}</span>
        <span class="conv-out-size">${it.pageCount} page${it.pageCount > 1 ? "s" : ""} · ${fmtBytes(it.size)}</span>
      </div>
      <div class="pdf-q-btns">
        <button type="button" class="tool-size-chip" onclick="pdfmergeMove(${idx}, -1)" ${idx === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="tool-size-chip" onclick="pdfmergeMove(${idx}, 1)" ${idx === _pdfMergeItems.length - 1 ? "disabled" : ""}>↓</button>
        <button type="button" class="tool-size-chip" onclick="pdfmergeRemove(${idx})">✕</button>
      </div>
    </div>
  `).join("");
}

function pdfmergeMove(idx, dir) {
  const next = idx + dir;
  if (next < 0 || next >= _pdfMergeItems.length) return;
  [_pdfMergeItems[idx], _pdfMergeItems[next]] = [_pdfMergeItems[next], _pdfMergeItems[idx]];
  pdfmergeRenderList();
}

function pdfmergeRemove(idx) {
  _pdfMergeItems.splice(idx, 1);
  pdfmergeRenderList();
}

async function pdfmergeRun() {
  if (_pdfMergeItems.length < 2) return toolToast("Add at least 2 PDF files to merge", "warn");
  if (!window.PDFLib) return toolToast("pdf-lib library not loaded", "error");

  const exec = async ({ setProgress, isCancelled }) => {
    const merged = await PDFLib.PDFDocument.create();
    for (let i = 0; i < _pdfMergeItems.length; i++) {
      if (isCancelled()) throw new Error("Task cancelled");
      setProgress(Math.round(((i + 1) / _pdfMergeItems.length) * 90), `Merging ${_pdfMergeItems[i].name}…`);
      const buf = await _pdfMergeItems[i].file.arrayBuffer();
      const src = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
      const copied = await merged.copyPages(src, src.getPageIndices());
      copied.forEach(p => merged.addPage(p));
    }
    const bytes = await merged.save();
    downloadBlob(new Blob([bytes], { type: "application/pdf" }), `VermaEnterprises-Merged-${_pdfMergeItems.length}PDFs.pdf`);
    toolToast("Merged PDF downloaded", "success");
  };

  if (window.VETaskQueue) {
    await window.VETaskQueue.enqueueLocal({ title: `Merge ${_pdfMergeItems.length} PDFs`, run: exec });
  } else {
    await exec({ setProgress: () => {}, isCancelled: () => false });
  }
}

function pdfmergeReset() {
  _pdfMergeItems = [];
  pdfmergeRenderList();
}

/* ⑦ PDF SPLITTER (Range Extract / Group Split / All-Page ZIP) */
let _pdfSplitFile = null;
let _pdfSplitTotal = 0;
let _pdfSplitBytes = null;

async function pdfsplitLoad(input) {
  const file = input.files?.[0];
  if (!file) return;
  if (!window.PDFLib) return toolToast("pdf-lib library not loaded", "error");
  try {
    _pdfSplitFile  = file;
    _pdfSplitBytes = await file.arrayBuffer();
    const doc = await PDFLib.PDFDocument.load(_pdfSplitBytes, { ignoreEncryption: true });
    _pdfSplitTotal = doc.getPageCount();
    document.getElementById("pdfsplitFileName").textContent = file.name;
    document.getElementById("pdfsplitPages").textContent = `${_pdfSplitTotal} page${_pdfSplitTotal > 1 ? "s" : ""}`;
    document.getElementById("pdfsplitSize").textContent  = fmtBytes(file.size);
    document.getElementById("pdfsplitDrop").style.display = "none";
    document.getElementById("pdfsplitControls").style.display = "block";
    document.getElementById("pdfsplitOutputList").innerHTML = "";
    const rangeInp = document.getElementById("pdfsplitRanges");
    if (rangeInp) rangeInp.value = _pdfSplitTotal > 1 ? `1-${Math.min(2, _pdfSplitTotal)}` : "1";
  } catch {
    toolToast("Failed to load PDF for splitting", "error");
  }
}

function pdfsplitModeChange() {
  const mode = document.getElementById("pdfsplitMode").value;
  document.getElementById("pdfsplitRangeWrap").style.display = mode === "all" ? "none" : "";
}

function parsePageGroups(spec, maxPage) {
  const groups = [];
  for (const part of String(spec || "").split(",")) {
    const clean = part.trim();
    if (!clean) continue;
    const m = clean.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) {
      let a = Math.max(1, parseInt(m[1], 10));
      let b = Math.min(maxPage, parseInt(m[2], 10));
      if (a > b) [a, b] = [b, a];
      const arr = [];
      for (let i = a; i <= b; i++) arr.push(i - 1);
      if (arr.length) groups.push({ label: `${a}-${b}`, indices: arr });
    } else if (/^\d+$/.test(clean)) {
      const p = parseInt(clean, 10);
      if (p >= 1 && p <= maxPage) groups.push({ label: `${p}`, indices: [p - 1] });
    }
  }
  return groups;
}

async function pdfsplitRun() {
  if (!_pdfSplitBytes) return toolToast("Load a PDF first", "warn");
  if (!window.PDFLib) return toolToast("pdf-lib library not loaded", "error");

  const mode   = document.getElementById("pdfsplitMode").value;
  const spec   = document.getElementById("pdfsplitRanges").value;
  const listEl = document.getElementById("pdfsplitOutputList");
  listEl.innerHTML = "";

  const srcDoc = await PDFLib.PDFDocument.load(_pdfSplitBytes, { ignoreEncryption: true });
  const stem   = baseName(_pdfSplitFile.name);

  if (mode === "all") {
    if (!window.JSZip) return toolToast("JSZip library not loaded", "error");
    const zip = new window.JSZip();
    for (let i = 0; i < _pdfSplitTotal; i++) {
      const out = await PDFLib.PDFDocument.create();
      const [pg] = await out.copyPages(srcDoc, [i]);
      out.addPage(pg);
      const b = await out.save();
      const fname = `${stem}-page-${i + 1}.pdf`;
      zip.file(fname, b);
      convAddRow(new Blob([b], { type: "application/pdf" }), fname, "PDF", "pdfsplitOutputList");
    }
    const zipBlob = await zip.generateAsync({ type: "blob" });
    convAddRow(zipBlob, `${stem}-all-pages.zip`, "ZIP", "pdfsplitOutputList");
    toolToast(`Split ${_pdfSplitTotal} pages (+ ZIP archive)`, "success");
    return;
  }

  const groups = parsePageGroups(spec, _pdfSplitTotal);
  if (!groups.length) return toolToast(`Enter valid pages between 1 and ${_pdfSplitTotal}`, "warn");

  if (mode === "range") {
    const combined = Array.from(new Set(groups.flatMap(g => g.indices)));
    const out = await PDFLib.PDFDocument.create();
    const pages = await out.copyPages(srcDoc, combined);
    pages.forEach(p => out.addPage(p));
    const blob = new Blob([await out.save()], { type: "application/pdf" });
    convAddRow(blob, `${stem}-extracted.pdf`, "PDF", "pdfsplitOutputList");
    toolToast(`Extracted ${combined.length} page(s)`, "success");
  } else {
    for (const grp of groups) {
      const out = await PDFLib.PDFDocument.create();
      const pages = await out.copyPages(srcDoc, grp.indices);
      pages.forEach(p => out.addPage(p));
      const blob = new Blob([await out.save()], { type: "application/pdf" });
      convAddRow(blob, `${stem}-pages-${grp.label}.pdf`, "PDF", "pdfsplitOutputList");
    }
    toolToast(`Created ${groups.length} split PDF files`, "success");
  }
}

function pdfsplitReset() {
  _pdfSplitFile = _pdfSplitBytes = null;
  _pdfSplitTotal = 0;
  document.getElementById("pdfsplitControls").style.display = "none";
  document.getElementById("pdfsplitDrop").style.display     = "";
  document.getElementById("pdfsplitInput").value            = "";
  document.getElementById("pdfsplitOutputList").innerHTML   = "";
}

/* ⑧ PDF UNLOCKER & WATERMARK STAMPER */
let _pdfUnlockFile = null;

function pdfunlockLoad(input) {
  const file = input.files?.[0];
  if (!file) return;
  _pdfUnlockFile = file;
  document.getElementById("pdfunlockFileName").textContent = file.name;
  document.getElementById("pdfunlockOrigSize").textContent = fmtBytes(file.size);
  document.getElementById("pdfunlockDrop").style.display     = "none";
  document.getElementById("pdfunlockControls").style.display = "block";
}

function pdfunlockActionChange() {
  const act = document.getElementById("pdfunlockAction").value;
  document.getElementById("pdfunlockPassWrap").style.display = act === "unlock" ? "" : "none";
  document.getElementById("pdfunlockWmWrap").style.display   = act === "watermark" ? "" : "none";
  document.getElementById("pdfunlockBtn").textContent =
    act === "unlock" ? "Unlock & Download Clean PDF" : "Stamp Watermark & Download PDF";
}

async function pdfunlockRun() {
  if (!_pdfUnlockFile) return toolToast("Load a PDF first", "warn");
  const action = document.getElementById("pdfunlockAction").value;
  const buf    = await _pdfUnlockFile.arrayBuffer();

  if (action === "watermark") {
    if (!window.PDFLib) return toolToast("pdf-lib not loaded", "error");
    const txt = (document.getElementById("pdfunlockWmText").value || "VERMA ENTERPRISES · VERIFIED").trim();
    const doc = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
    const font = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    for (const page of doc.getPages()) {
      const { width, height } = page.getSize();
      page.drawText(txt, {
        x: width * 0.14,
        y: height * 0.45,
        size: Math.max(18, Math.min(44, width / 15)),
        font,
        color: PDFLib.rgb(0.45, 0.45, 0.55),
        opacity: 0.28,
        rotate: PDFLib.degrees(32)
      });
    }
    const out = await doc.save();
    downloadBlob(new Blob([out], { type: "application/pdf" }), `${baseName(_pdfUnlockFile.name)}-watermarked.pdf`);
    toolToast("Watermark added", "success");
    return;
  }

  /* Unlock Mode:
     1) Try structural owner-restriction removal via pdf-lib if unencrypted-open
     2) If user-password protected, decrypt with pdf.js using supplied password & render crisp pages to clean unencrypted PDF */
  const pwd = document.getElementById("pdfunlockPass").value || "";
  if (!pwd && window.PDFLib) {
    try {
      const doc = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
      if (!doc.isEncrypted) {
        const clean = await doc.save();
        downloadBlob(new Blob([clean], { type: "application/pdf" }), `${baseName(_pdfUnlockFile.name)}-unlocked.pdf`);
        toolToast("Restrictions cleared cleanly", "success");
        return;
      }
    } catch {}
  }

  if (!window.pdfjsLib || !window.jspdf?.jsPDF) {
    return toolToast("PDF libraries not ready", "error");
  }
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  try {
    const doc = await pdfjsLib.getDocument({ data: buf, password: pwd }).promise;
    const { jsPDF } = window.jspdf;
    let outPdf = null;

    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const vp   = page.getViewport({ scale: 2.2 });
      const cvs  = document.createElement("canvas");
      cvs.width  = Math.round(vp.width);
      cvs.height = Math.round(vp.height);
      const ctx  = cvs.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, cvs.width, cvs.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;

      const pw = cvs.width * 0.75, ph = cvs.height * 0.75;
      if (!outPdf) {
        outPdf = new jsPDF({ unit: "pt", format: [pw, ph], orientation: pw > ph ? "landscape" : "portrait", compress: true });
      } else {
        outPdf.addPage([pw, ph], pw > ph ? "landscape" : "portrait");
      }
      outPdf.addImage(cvs.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pw, ph, undefined, "FAST");
    }

    downloadBlob(outPdf.output("blob"), `${baseName(_pdfUnlockFile.name)}-unlocked.pdf`);
    toolToast("Unlocked clean PDF downloaded", "success");
  } catch (err) {
    if (err?.name === "PasswordException") {
      toolToast("Incorrect or missing PDF password", "error");
    } else {
      toolToast("Could not unlock PDF: " + (err?.message || "unknown error"), "error");
    }
  }
}

function pdfunlockReset() {
  _pdfUnlockFile = null;
  document.getElementById("pdfunlockControls").style.display = "none";
  document.getElementById("pdfunlockDrop").style.display     = "";
  document.getElementById("pdfunlockInput").value            = "";
  document.getElementById("pdfunlockPass").value             = "";
}

/* ⑨ PDF PAGE ORGANIZER (Rotate + Delete Pages) */
let _pdforgFile  = null;
let _pdforgBytes = null;
let _pdforgPages = []; // [{ pageNum, rotate: 0, deleted: false, thumbUrl }]

async function pdforgLoad(input) {
  const file = input.files?.[0];
  if (!file) return;
  if (!window.pdfjsLib || !window.PDFLib) return toolToast("PDF libraries still loading", "warn");

  _pdforgFile  = file;
  _pdforgBytes = await file.arrayBuffer();

  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  const pdf = await pdfjsLib.getDocument({ data: _pdforgBytes.slice(0) }).promise;
  _pdforgPages = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const vp   = page.getViewport({ scale: 0.45 });
    const cvs  = document.createElement("canvas");
    cvs.width  = Math.round(vp.width);
    cvs.height = Math.round(vp.height);
    const ctx  = cvs.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, cvs.width, cvs.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    _pdforgPages.push({ pageNum: p, rotate: 0, deleted: false, thumbUrl: cvs.toDataURL("image/jpeg", 0.78) });
  }

  document.getElementById("pdforgFileName").textContent = file.name;
  document.getElementById("pdforgPages").textContent    = `${pdf.numPages} page${pdf.numPages > 1 ? "s" : ""}`;
  document.getElementById("pdforgDrop").style.display     = "none";
  document.getElementById("pdforgControls").style.display = "block";
  pdforgRenderGrid();
}

function pdforgRenderGrid() {
  const grid = document.getElementById("pdforgGrid");
  if (!grid) return;
  grid.innerHTML = _pdforgPages.map((pg, idx) => `
    <div class="pdforg-card ${pg.deleted ? "is-deleted" : ""}">
      <div class="pdforg-thumb-wrap">
        <img src="${pg.thumbUrl}" alt="Page ${pg.pageNum}" style="transform:rotate(${pg.rotate}deg);">
      </div>
      <div class="pdforg-meta">
        <span>Page ${pg.pageNum} ${pg.rotate ? `(${pg.rotate}°)` : ""}</span>
      </div>
      <div class="pdforg-actions">
        <button type="button" class="tool-size-chip" onclick="pdforgRotatePage(${idx})">↻ 90°</button>
        <button type="button" class="tool-size-chip" onclick="pdforgToggleDelete(${idx})">${pg.deleted ? "Restore" : "Remove"}</button>
      </div>
    </div>
  `).join("");
}

function pdforgRotatePage(idx) {
  _pdforgPages[idx].rotate = (_pdforgPages[idx].rotate + 90) % 360;
  pdforgRenderGrid();
}

function pdforgRotateAll() {
  _pdforgPages.forEach(p => { p.rotate = (p.rotate + 90) % 360; });
  pdforgRenderGrid();
}

function pdforgToggleDelete(idx) {
  _pdforgPages[idx].deleted = !_pdforgPages[idx].deleted;
  pdforgRenderGrid();
}

async function pdforgExport() {
  const kept = _pdforgPages.filter(p => !p.deleted);
  if (!kept.length) return toolToast("Keep at least 1 page before exporting", "warn");
  const src = await PDFLib.PDFDocument.load(_pdforgBytes, { ignoreEncryption: true });
  const out = await PDFLib.PDFDocument.create();

  for (const item of kept) {
    const [copied] = await out.copyPages(src, [item.pageNum - 1]);
    if (item.rotate) {
      const existing = copied.getRotation().angle || 0;
      copied.setRotation(PDFLib.degrees((existing + item.rotate) % 360));
    }
    out.addPage(copied);
  }
  downloadBlob(new Blob([await out.save()], { type: "application/pdf" }), `${baseName(_pdforgFile.name)}-organized.pdf`);
  toolToast(`Exported ${kept.length}-page PDF`, "success");
}

function pdforgReset() {
  _pdforgFile = _pdforgBytes = null;
  _pdforgPages = [];
  document.getElementById("pdforgControls").style.display = "none";
  document.getElementById("pdforgDrop").style.display     = "";
  document.getElementById("pdforgInput").value            = "";
  document.getElementById("pdforgGrid").innerHTML         = "";
}

/* TOAST */
function toolToast(msg, type = "info") {
  if (typeof window.toast === "function") { window.toast(msg, type); return; }
  const colors = { info: "#4361ee", success: "#22c55e", error: "#ef4444", warn: "#f59e0b" };
  let c = document.getElementById("toastContainer");
  if (!c) {
    c = Object.assign(document.createElement("div"), { id: "toastContainer" });
    c.style.cssText = "position:fixed;top:20px;right:20px;z-index:99999;display:flex;flex-direction:column;gap:10px;pointer-events:none;";
    document.body.appendChild(c);
  }
  const t = document.createElement("div");
  t.style.cssText = `background:${colors[type]||colors.info};color:#fff;padding:13px 20px;
    border-radius:12px;font-size:14px;font-weight:500;
    box-shadow:0 8px 24px rgba(0,0,0,.3);min-width:230px;`;
  t.textContent = msg;
  c.appendChild(t);
  setTimeout(() => { t.style.cssText += "opacity:0;transition:opacity .4s;"; setTimeout(() => t.remove(), 400); }, 3400);
}

/* INIT */
document.addEventListener("DOMContentLoaded", () => {
  convUpdateAccept();
  injectToolsCSS();
  injectCropOverlays();
});

/* Inject crop overlay DOM elements */
function injectCropOverlays() {
  const mkOverlay = (id, applyFn, cancelFn) => {
    if (document.getElementById(id)) return;
    const el = document.createElement("div");
    el.id = id;
    el.style.cssText = `display:none;position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.85);backdrop-filter:blur(6px);
      justify-content:center;align-items:center;flex-direction:column;gap:16px;padding:16px;`;
    el.innerHTML = `
      <p style="color:#F8FAFC;font-family:'Plus Jakarta Sans',sans-serif;font-weight:700;font-size:15px;margin:0;">
        Drag across the image to select crop region
      </p>
      <canvas id="${id}Canvas" style="cursor:crosshair;border-radius:12px;max-width:95vw;max-height:65vh;display:block;border:1px solid rgba(255,255,255,.15);"></canvas>
      <div style="display:flex;gap:12px;">
        <button type="button" onclick="${applyFn}" style="padding:10px 24px;background:#0F766E;
          color:#fff;border:none;border-radius:10px;font-size:14px;font-weight:700;cursor:pointer;">Apply Crop</button>
        <button type="button" onclick="${cancelFn}" style="padding:10px 20px;background:rgba(255,255,255,.12);
          color:#fff;border:1px solid rgba(255,255,255,.25);border-radius:10px;font-size:14px;cursor:pointer;">Cancel</button>
      </div>`;
    document.body.appendChild(el);
  };
  mkOverlay("resizerCropOverlay", "cropApply('resizerCropOverlay')", "cropCancel('resizerCropOverlay')");
  mkOverlay("compCropOverlay",    "cropApply('compCropOverlay')",    "cropCancel('compCropOverlay')");
}

/* TOOLS CSS — injected at runtime */
function injectToolsCSS() {
  if (document.getElementById("veToolsCSS")) return;
  const s = document.createElement("style");
  s.id = "veToolsCSS";
  s.textContent = `
    .tool-inner {
      background: var(--surface, #131C2E);
      border: 1px solid var(--border, #1E293B);
      border-radius: 16px;
      padding: 26px;
    }
    .tool-drop-zone {
      border: 2px dashed var(--border-strong, #334155);
      border-radius: 14px;
      padding: 36px 20px;
      text-align: center;
      cursor: pointer;
      background: var(--bg-subtle, #0F172A);
      transition: border-color .2s, background .2s;
      margin-bottom: 18px;
    }
    .tool-drop-zone:hover, .tool-drop-zone.tdz-active {
      border-color: var(--brand, #14B8A6);
      background: var(--brand-soft, rgba(20, 184, 166, 0.14));
    }
    .tdz-icon { color: var(--brand, #14B8A6); margin-bottom: 8px; display: flex; justify-content: center; }
    .tool-drop-zone p { font-size: 14.5px; font-weight: 600; color: var(--ink, #F8FAFC); }
    .tool-drop-zone small { font-size: 12px; color: var(--ink-muted, #94A3B8); display: block; margin-top: 5px; }
    .tdz-link { color: var(--brand, #14B8A6); text-decoration: underline; }

    .tool-preview-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 18px; }
    @media (max-width: 560px) { .tool-preview-row { grid-template-columns: 1fr; } }

    .tool-preview-box {
      background: var(--bg-subtle, #0F172A);
      border: 1px solid var(--border-strong, #334155);
      border-radius: 12px;
      padding: 14px;
      text-align: center;
    }
    .tool-preview-box canvas, .tool-preview-box img {
      max-width: 100%; max-height: 200px; border-radius: 8px;
      display: block; margin: 8px auto 6px; object-fit: contain;
    }
    .tp-label { font-size: 11.5px; font-weight: 700; color: var(--ink-muted, #94A3B8); text-transform: uppercase; letter-spacing: .04em; }
    .tool-preview-box small { font-size: 11.5px; color: var(--ink-muted, #94A3B8); }

    .tool-fields { display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-end; margin-bottom: 16px; }
    .tool-field-group { display: flex; flex-direction: column; gap: 6px; }
    .tool-field-group label { font-size: 12px; font-weight: 600; color: var(--ink-secondary, #CBD5E1); }
    .tool-field-group input[type="number"],
    .tool-field-group input[type="text"],
    .tool-field-group select {
      background: var(--bg-subtle, #0F172A);
      border: 1.5px solid var(--border-strong, #334155);
      border-radius: 9px;
      color: var(--ink, #F8FAFC);
      font-size: 13.5px;
      height: 40px;
      padding: 0 12px;
      min-width: 110px;
    }
    .tool-field-group select option,
    .tool-field-group select optgroup {
      background: var(--surface, #131C2E);
      color: var(--ink, #F8FAFC);
    }
    .tool-field-group input[type="number"]:focus,
    .tool-field-group input[type="text"]:focus,
    .tool-field-group select:focus {
      border-color: var(--brand, #14B8A6);
      background: var(--surface, #131C2E);
    }
    .target-size-pair {
      display: flex;
      gap: 6px;
      align-items: center;
    }
    .target-size-pair input { width: 118px; min-width: 90px; }
    .target-size-pair select { min-width: 72px; width: 76px; padding: 0 8px; }

    .tool-chip-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 7px;
      margin-bottom: 14px;
    }
    .tool-chip-label { font-size: 12px; font-weight: 600; color: var(--ink-muted, #94A3B8); }
    .tool-size-chip {
      padding: 5px 11px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      background: var(--bg-subtle, #0F172A);
      border: 1px solid var(--border-strong, #334155);
      color: var(--ink-secondary, #CBD5E1);
      cursor: pointer;
    }
    .tool-size-chip:hover:not(:disabled) { border-color: var(--brand, #14B8A6); color: var(--brand, #14B8A6); }
    .tool-size-chip:disabled { opacity: 0.4; cursor: not-allowed; }
    .tool-size-chip.subtle { opacity: 0.85; }

    .pdf-queue-list { display: flex; flex-direction: column; gap: 8px; }
    .pdf-q-row {
      display: flex;
      align-items: center;
      gap: 10px;
      background: var(--bg-subtle, #0F172A);
      border: 1px solid var(--border-strong, #334155);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .pdf-q-btns { display: flex; gap: 5px; flex-shrink: 0; }

    .pdforg-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
      gap: 12px;
    }
    .pdforg-card {
      background: var(--bg-subtle, #0F172A);
      border: 1px solid var(--border-strong, #334155);
      border-radius: 12px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      transition: opacity 0.2s, border-color 0.2s;
    }
    .pdforg-card.is-deleted { opacity: 0.42; border-color: var(--danger, #F87171); }
    .pdforg-thumb-wrap {
      aspect-ratio: 3 / 4;
      background: #ffffff;
      border-radius: 8px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .pdforg-thumb-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; transition: transform 0.22s ease; }
    .pdforg-meta { font-size: 11.5px; font-weight: 700; color: var(--ink-secondary); text-align: center; }
    .pdforg-actions { display: flex; justify-content: center; gap: 6px; }
    .tool-field-group input[type="range"] { width: 100%; accent-color: var(--brand, #14B8A6); cursor: pointer; }
    .tool-field-check { flex-direction: row; align-items: center; gap: 8px; padding-bottom: 8px; }
    .tool-field-check label { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink, #F8FAFC); cursor: pointer; }

    .tool-action-btn {
      padding: 10px 20px; border-radius: 10px; border: none;
      background: var(--brand, #14B8A6); color: var(--brand-ink, #042F2E); font-size: 13.5px; font-weight: 700;
      cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 6px;
    }
    .tool-action-btn:hover { background: var(--brand-hover, #0D9488); color: #fff; transform: translateY(-1px); }

    .tool-crop-btn {
      padding: 10px 18px; border-radius: 10px; border: 1.5px solid var(--border-strong, #334155);
      background: var(--bg-subtle, #0F172A); color: var(--ink, #F8FAFC); font-size: 13.5px; font-weight: 600;
      cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
    }
    .tool-crop-btn:hover { border-color: var(--brand, #14B8A6); color: var(--brand, #14B8A6); }

    .tool-reset-btn {
      padding: 10px 16px; border-radius: 10px; border: 1.5px solid var(--border-strong, #334155);
      background: transparent; color: var(--ink-secondary, #CBD5E1); font-size: 13.5px; font-weight: 600; cursor: pointer;
    }
    .tool-reset-btn:hover { color: var(--ink, #F8FAFC); border-color: var(--ink-muted, #94A3B8); }

    .tool-working { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 24px 0; }
    .tool-spinner {
      width: 36px; height: 36px; border: 3px solid var(--border-strong, #334155); border-top-color: var(--brand, #14B8A6);
      border-radius: 50%; animation: toolSpin .75s linear infinite;
    }
    @keyframes toolSpin { to { transform: rotate(360deg); } }
    .tool-working p { font-size: 13.5px; color: var(--ink-secondary, #CBD5E1); font-weight: 600; }

    .comp-saving-badge { font-size: 13px; font-weight: 600; padding: 8px 12px; border-radius: 9px; margin-bottom: 12px; display: inline-block; }
    .comp-saving-good { background: var(--success-bg); color: var(--success); }
    .comp-saving-warn { background: var(--warning-bg); color: var(--warning); }

    .conv-output-list { display: flex; flex-direction: column; gap: 8px; margin-top: 14px; }
    .conv-out-row {
      display: flex; align-items: center; gap: 12px;
      background: var(--bg-subtle, #0F172A); border: 1px solid var(--border-strong, #334155); border-radius: 10px; padding: 10px 14px;
    }
    .conv-out-icon { font-size: 11px; font-weight: 800; padding: 4px 7px; border-radius: 6px; background: var(--brand-soft); color: var(--brand); }
    .conv-out-info { flex: 1; min-width: 0; }
    .conv-out-name { display: block; font-size: 13.5px; font-weight: 600; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .conv-out-size { font-size: 11.5px; color: var(--ink-muted); }
    .conv-dl-btn { padding: 7px 14px; font-size: 12.5px; }

    .tool-notice {
      display: flex; align-items: flex-start; gap: 10px;
      background: var(--brand-soft); border: 1px solid rgba(20, 184, 166, 0.28); border-radius: 10px;
      padding: 12px 14px; margin-bottom: 16px; font-size: 13px; color: var(--ink-secondary); line-height: 1.5;
    }
    .tool-notice svg { color: var(--brand); flex-shrink: 0; margin-top: 2px; }

    .resizer-dim-hint { font-size: 12px; color: var(--brand); margin-bottom: 10px; font-weight: 600; min-height: 18px; }
    .conv-target-hint { font-size: 12px; font-weight: 600; color: var(--accent); }

    .pdfcomp-info-bar {
      display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
      background: var(--bg-subtle); border: 1px solid var(--border-strong); border-radius: 10px;
      padding: 10px 14px; margin-bottom: 16px;
    }
    .pdfcomp-info-bar span:first-child { font-size: 13.5px; font-weight: 700; color: var(--ink); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pdfcomp-pages { font-size: 12px; color: var(--brand); font-weight: 700; background: var(--brand-soft); border-radius: 6px; padding: 3px 8px; }
    .pdfcomp-origsize { font-size: 12px; color: var(--ink-muted); }
    .pdfcomp-progress-wrap { width: 100%; max-width: 340px; height: 6px; background: var(--border-strong); border-radius: 99px; overflow: hidden; }
    .pdfcomp-progress-bar { height: 100%; width: 0%; background: var(--brand); border-radius: 99px; transition: width .25s ease; }

    .pdfcomp-result-card {
      background: var(--bg-subtle); border: 1px solid var(--border-strong); border-radius: 12px; padding: 14px 18px;
      display: flex; flex-direction: column; gap: 8px;
    }
    .pdfcomp-result-row { display: flex; justify-content: space-between; font-size: 13.5px; }
    .pdfcomp-result-label { color: var(--ink-muted); font-weight: 500; }
    .pdfcomp-result-val { font-weight: 700; color: var(--ink); }
    @media (max-width: 600px) {
      .tool-inner { padding: 16px 14px; }
    }
  `;
  document.head.appendChild(s);
}