/* =========================================================
   DiffCalc - graph.js
   Draws f(x), f'(x), f''(x), the tangent line and the
   stationary points on a canvas. Drag to pan, scroll or
   pinch to zoom. Needs engine.js to be loaded first.
========================================================= */
const Graph = (function () {
    "use strict";

    const canvas = document.getElementById("graph");
    const ctx = canvas.getContext("2d");

    const view = { xmin: -6, xmax: 6, ymin: -6, ymax: 6 };
    const trees = { f: null, d1: null, d2: null };
    const show = { f: true, d1: true, d2: false, tangent: true, points: true, triangle: false };
    const listeners = [];

    let pointX = null;
    let W = 300, H = 300, dpr = 1;
    let stationary = [];
    let queued = false;

    /* ---------- helpers ---------- */

    function color(name) {
        return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
    }

    function ev(tree, x) {
        if (!tree) return NaN;
        try { return evaluateNode(tree, x); } catch (e) { return NaN; }
    }

    function toX(px) { return view.xmin + px / W * (view.xmax - view.xmin); }
    function toY(py) { return view.ymax - py / H * (view.ymax - view.ymin); }
    function sx(x) { return (x - view.xmin) / (view.xmax - view.xmin) * W; }
    function sy(y) { return (view.ymax - y) / (view.ymax - view.ymin) * H; }

    function niceStep(range, target) {
        const raw = range / target;
        const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
        const n = raw / magnitude;
        return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * magnitude;
    }

    function tickText(value, step) {
        const decimals = Math.min(8, Math.max(0, -Math.floor(Math.log10(step))));
        return String(Number(value.toFixed(decimals))).replace("-", "−");
    }

    function clamp(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }

    // called whenever the view or the functions change: refresh the turning points, then tell the page
    function notify() {
        stationary = findStationary();
        listeners.forEach(function (fn) { fn(); });
    }

    function requestDraw() {
        if (queued) return;
        queued = true;
        requestAnimationFrame(function () { queued = false; draw(); });
    }

    /* ---------- drawing ---------- */

    function drawGrid() {

        const stepX = niceStep(view.xmax - view.xmin, 8);
        const stepY = niceStep(view.ymax - view.ymin, 6);

        ctx.font = "11px system-ui, -apple-system, Segoe UI, sans-serif";
        ctx.lineWidth = 1;

        ctx.strokeStyle = color("--grid");
        ctx.fillStyle = color("--muted");

        const axisY = sy(0);
        const axisX = sx(0);
        const labelY = clamp(axisY + 14, 14, H - 5);
        const labelX = clamp(axisX - 5, 36, W - 4);

        ctx.textAlign = "center";
        for (let k = Math.ceil(view.xmin / stepX); k * stepX <= view.xmax; k++) {
            const px = Math.round(sx(k * stepX)) + 0.5;
            ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, H); ctx.stroke();
            if (k !== 0) ctx.fillText(tickText(k * stepX, stepX), px, labelY);
        }

        ctx.textAlign = "right";
        for (let k = Math.ceil(view.ymin / stepY); k * stepY <= view.ymax; k++) {
            const py = Math.round(sy(k * stepY)) + 0.5;
            ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(W, py); ctx.stroke();
            if (k !== 0) ctx.fillText(tickText(k * stepY, stepY), labelX, py - 3);
        }

        ctx.strokeStyle = color("--axis");
        ctx.lineWidth = 1.5;
        if (axisY >= 0 && axisY <= H) { ctx.beginPath(); ctx.moveTo(0, axisY); ctx.lineTo(W, axisY); ctx.stroke(); }
        if (axisX >= 0 && axisX <= W) { ctx.beginPath(); ctx.moveTo(axisX, 0); ctx.lineTo(axisX, H); ctx.stroke(); }

        ctx.fillStyle = color("--muted");
        ctx.textAlign = "right";
        ctx.fillText("x", W - 6, clamp(axisY - 6, 12, H - 6));
        ctx.textAlign = "left";
        ctx.fillText("y", clamp(axisX + 6, 4, W - 12), 12);
    }

    function plot(tree, colour, width, dashed) {

        if (!tree) return;

        ctx.beginPath();
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        ctx.setLineDash(dashed ? [7, 5] : []);

        let pen = false;
        let previous = 0;

        for (let px = 0; px <= W; px += 1) {

            const y = ev(tree, toX(px));

            if (!Number.isFinite(y)) { pen = false; continue; }

            const py = sy(y);

            if (Math.abs(py) > 1e5) { pen = false; continue; }

            // a huge jump between neighbouring pixels means an asymptote: do not join the two sides
            if (pen && Math.abs(py - previous) > H) pen = false;

            if (pen) ctx.lineTo(px, py); else ctx.moveTo(px, py);

            pen = true;
            previous = py;
        }

        ctx.stroke();
    }

    // Finds points where f'(x) = 0 inside the visible window and says what kind they are.
    function findStationary() {

        const found = [];
        if (!trees.f || !trees.d1) return found;

        const N = 800;
        const dx = (view.xmax - view.xmin) / N;
        const delta = (view.xmax - view.xmin) / 2000;

        let zeros = 0;
        let previousX = view.xmin;
        let previousG = ev(trees.d1, previousX);

        for (let i = 1; i <= N; i++) {

            const x = view.xmin + i * dx;
            const g = ev(trees.d1, x);

            if (Number.isFinite(previousG) && Number.isFinite(g)) {

                if (g === 0) zeros++;

                if (previousG * g < 0 || (g === 0 && previousG !== 0)) {

                    let lo = previousX, hi = x, glo = previousG;

                    for (let k = 0; k < 60; k++) {
                        const mid = (lo + hi) / 2;
                        const gm = ev(trees.d1, mid);
                        if (!Number.isFinite(gm)) break;
                        if (glo * gm <= 0) hi = mid; else { lo = mid; glo = gm; }
                    }

                    const root = (lo + hi) / 2;
                    const y = ev(trees.f, root);
                    const gRoot = ev(trees.d1, root);

                    // reject jumps across an asymptote (f' changes sign but never reaches 0)
                    if (Number.isFinite(y) && Number.isFinite(gRoot) && Math.abs(gRoot) < 1e-4) {

                        const left = ev(trees.d1, root - delta);
                        const right = ev(trees.d1, root + delta);
                        let kind = "stationary point of inflection";
                        if (left > 0 && right < 0) kind = "local maximum";
                        if (left < 0 && right > 0) kind = "local minimum";

                        const clean = Math.abs(root) < 1e-9 ? 0 : root;
                        if (!found.some(function (p) { return Math.abs(p.x - clean) < delta * 5; })) {
                            found.push({ x: clean, y: y, kind: kind });
                        }
                    }
                }
            }

            previousX = x;
            previousG = g;
        }

        // f' equal to 0 everywhere means a constant function: nothing to mark
        return zeros > 20 ? [] : found.slice(0, 10);
    }

    function drawStationary() {

        ctx.setLineDash([]);
        ctx.font = "bold 11px system-ui, -apple-system, Segoe UI, sans-serif";
        ctx.textAlign = "center";

        stationary.forEach(function (p) {

            const px = sx(p.x), py = sy(p.y);
            const label = p.kind === "local maximum" ? "max" : p.kind === "local minimum" ? "min" : "flat";

            ctx.beginPath();
            ctx.arc(px, py, 5, 0, Math.PI * 2);
            ctx.fillStyle = color("--graph-bg");
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = color("--c-stationary");
            ctx.stroke();

            ctx.fillStyle = color("--c-stationary");
            ctx.fillText(label, px, p.kind === "local minimum" ? py + 18 : py - 10);
        });
    }

    function drawTangent() {

        const a = pointX;
        const y0 = ev(trees.f, a);
        const m = ev(trees.d1, a);

        if (!Number.isFinite(y0)) return;

        if (show.tangent && Number.isFinite(m)) {
            ctx.setLineDash([7, 5]);
            ctx.lineWidth = 2;
            ctx.strokeStyle = color("--c-tan");
            ctx.beginPath();
            ctx.moveTo(0, sy(y0 + m * (view.xmin - a)));
            ctx.lineTo(W, sy(y0 + m * (view.xmax - a)));
            ctx.stroke();
            ctx.setLineDash([]);
        }

        // slope triangle: rise / run = f'(a)
        if (show.triangle && Number.isFinite(m)) {

            const h = niceStep(view.xmax - view.xmin, 10);
            const bx = sx(a + h), by = sy(y0), cy = sy(y0 + m * h);

            ctx.lineWidth = 1.5;
            ctx.strokeStyle = color("--c-tan");
            ctx.beginPath();
            ctx.moveTo(sx(a), by); ctx.lineTo(bx, by); ctx.lineTo(bx, cy);
            ctx.stroke();

            ctx.fillStyle = color("--c-tan");
            ctx.font = "12px system-ui, -apple-system, Segoe UI, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("run = " + formatNumber(h), (sx(a) + bx) / 2, by + (m * h >= 0 ? 15 : -7));
            ctx.textAlign = "left";
            ctx.fillText("rise = " + formatNumber(m * h), bx + 6, (by + cy) / 2 + 4);
        }

        ctx.beginPath();
        ctx.arc(sx(a), sy(y0), 6, 0, Math.PI * 2);
        ctx.fillStyle = color("--c-point");
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = color("--graph-bg");
        ctx.stroke();
    }

    function draw() {

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.setLineDash([]);
        ctx.fillStyle = color("--graph-bg");
        ctx.fillRect(0, 0, W, H);

        drawGrid();

        if (!trees.f) {
            ctx.fillStyle = color("--muted");
            ctx.font = "14px system-ui, -apple-system, Segoe UI, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("Differentiate a function to see its graph", W / 2, H / 2);
            return;
        }

        if (show.d2) plot(trees.d2, color("--c-d2"), 2, true);
        if (show.d1) plot(trees.d1, color("--c-d1"), 2);
        if (show.f) plot(trees.f, color("--c-f"), 2.5);

        if (show.points) drawStationary();
        if (pointX !== null) drawTangent();
    }

    /* ---------- view control ---------- */

    function fitY() {

        const samples = [];
        const n = 240;

        [trees.f, show.d1 ? trees.d1 : null].forEach(function (tree) {
            if (!tree) return;
            for (let i = 0; i <= n; i++) {
                const y = ev(tree, view.xmin + (view.xmax - view.xmin) * i / n);
                if (Number.isFinite(y) && Math.abs(y) < 1e6) samples.push(y);
            }
        });

        if (samples.length < 5) { view.ymin = -6; view.ymax = 6; return; }

        samples.sort(function (a, b) { return a - b; });

        let lo = samples[Math.floor(samples.length * 0.04)];
        let hi = samples[Math.ceil(samples.length * 0.96) - 1];
        const span = hi - lo;

        // two or more turning points: frame them, so the hills and valleys are easy to see
        const turns = findStationary();
        if (turns.length >= 2) {
            const ys = turns.map(function (p) { return p.y; });
            const sMin = Math.min.apply(null, ys), sMax = Math.max.apply(null, ys);
            const gap = Math.max(sMax - sMin, 1e-9);
            lo = Math.min(Math.max(lo, sMin - 0.8 * gap), sMin);
            hi = Math.max(Math.min(hi, sMax + 0.8 * gap), sMax);
        }

        if (lo > 0 && lo < span) lo = 0;
        if (hi < 0 && -hi < span) hi = 0;
        if (hi - lo < 1e-9) { lo -= 1; hi += 1; }

        const pad = (hi - lo) * 0.15;
        view.ymin = lo - pad;
        view.ymax = hi + pad;
    }

    function zoomAt(factor, cx, cy) {

        const wx = toX(cx), wy = toY(cy);
        const newW = clamp((view.xmax - view.xmin) * factor, 1e-6, 1e6);
        const newH = clamp((view.ymax - view.ymin) * factor, 1e-6, 1e6);

        view.xmin = wx - (cx / W) * newW;
        view.xmax = view.xmin + newW;
        view.ymax = wy + (cy / H) * newH;
        view.ymin = view.ymax - newH;

        notify();
        requestDraw();
    }

    function panBy(dxPixels, dyPixels) {

        const dx = dxPixels / W * (view.xmax - view.xmin);
        const dy = dyPixels / H * (view.ymax - view.ymin);

        view.xmin -= dx; view.xmax -= dx;
        view.ymin += dy; view.ymax += dy;

        notify();
        requestDraw();
    }

    function resize() {
        const rect = canvas.getBoundingClientRect();
        if (rect.width === 0) return;
        W = rect.width;
        H = rect.height;
        dpr = window.devicePixelRatio || 1;
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
    }

    /* ---------- mouse, touch and keyboard ---------- */

    const pointers = new Map();
    let pinchDistance = 0;

    function localPosition(event) {
        const rect = canvas.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    canvas.addEventListener("pointerdown", function (event) {
        canvas.setPointerCapture(event.pointerId);
        pointers.set(event.pointerId, localPosition(event));
        if (pointers.size === 2) {
            const p = Array.from(pointers.values());
            pinchDistance = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        }
    });

    canvas.addEventListener("pointermove", function (event) {

        if (!pointers.has(event.pointerId)) return;

        const old = pointers.get(event.pointerId);
        const now = localPosition(event);
        pointers.set(event.pointerId, now);

        if (pointers.size === 1) {
            panBy(now.x - old.x, now.y - old.y);
        } else if (pointers.size === 2) {
            const p = Array.from(pointers.values());
            const distance = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
            if (pinchDistance > 0 && distance > 0) {
                zoomAt(pinchDistance / distance, (p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2);
            }
            pinchDistance = distance;
        }
    });

    function endPointer(event) { pointers.delete(event.pointerId); pinchDistance = 0; }
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);

    canvas.addEventListener("wheel", function (event) {
        event.preventDefault();
        const p = localPosition(event);
        zoomAt(Math.exp(event.deltaY * 0.0015), p.x, p.y);
    }, { passive: false });

    canvas.addEventListener("keydown", function (event) {
        const step = 40;
        if (event.key === "ArrowLeft") panBy(step, 0);
        else if (event.key === "ArrowRight") panBy(-step, 0);
        else if (event.key === "ArrowUp") panBy(0, step);
        else if (event.key === "ArrowDown") panBy(0, -step);
        else if (event.key === "+" || event.key === "=") zoomAt(0.8, W / 2, H / 2);
        else if (event.key === "-") zoomAt(1.25, W / 2, H / 2);
        else return;
        event.preventDefault();
    });

    window.addEventListener("resize", function () { resize(); requestDraw(); });
    if (typeof ResizeObserver !== "undefined") {
        new ResizeObserver(function () { resize(); requestDraw(); }).observe(canvas);
    }

    resize();
    draw();

    /* ---------- public interface ---------- */

    return {

        setFunctions: function (f, d1, d2) {
            trees.f = f; trees.d1 = d1; trees.d2 = d2;
            this.resetView();
        },

        setPoint: function (a) { pointX = a; requestDraw(); },

        setShow: function (name, value) {
            show[name] = value;
            if (name === "d1" && trees.f) fitY();
            requestDraw();
        },

        resetView: function () {
            resize();
            view.xmin = -6; view.xmax = 6;
            fitY();
            notify();
            draw();
        },

        // same scale on both axes, so the slope you see matches the slope number
        equalScale: function () {
            resize();
            const centreY = (view.ymin + view.ymax) / 2;
            const half = (view.xmax - view.xmin) * (H / W) / 2;
            view.ymin = centreY - half;
            view.ymax = centreY + half;
            notify();
            draw();
        },

        zoom: function (factor) { zoomAt(factor, W / 2, H / 2); },

        getView: function () { return view; },
        getStationary: function () { return stationary; },
        onChange: function (fn) { listeners.push(fn); },
        redraw: function () { resize(); draw(); }
    };
})();
