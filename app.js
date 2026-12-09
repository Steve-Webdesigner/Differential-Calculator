/* =========================================================
   DiffCalc - app.js
   Connects the page (buttons, boxes, keypad) to the maths
   in engine.js and the drawing in graph.js.
========================================================= */
(function () {
    "use strict";

    function $(id) { return document.getElementById(id); }

    const functionInput = $("function-input");
    const orderSelect = $("order-select");
    const differentiateBtn = $("differentiate-btn");
    const clearBtn = $("clear-btn");
    const errorBox = $("error-message");
    const resultBox = $("result");
    const stepsBox = $("steps");
    const copyBtn = $("copy-btn");
    const historyBox = $("history");
    const keypad = $("keypad");
    const keypadMore = $("keypad-more");
    const examples = $("examples");
    const pointInput = $("point-input");
    const compareBtn = $("compare-btn");
    const compareBox = $("compare-result");
    const slider = $("x-slider");
    const readout = $("readout");
    const stationaryBox = $("stationary-list");

    const state = { tree: null, d1: null, d2: null, results: [], copyText: "", a: null };

    const LABELS = ["f′(x)", "f″(x)", "f‴(x)", "f⁗(x)"];
    const THEMES = ["auto", "light", "dark"];
    const THEME_LABELS = { auto: "Auto", light: "Light", dark: "Dark" };
    const THEME_ICONS = { auto: "◐", light: "☀", dark: "☾" };
    const themeToggle = $("theme-toggle");
    const themeIcon = $("theme-icon");
    const themeLabel = $("theme-label");

    function loadTheme() {
        try {
            const theme = localStorage.getItem("diffcalc-theme");
            return theme === "light" || theme === "dark" ? theme : "auto";
        } catch (e) {
            return "auto";
        }
    }

    function updateThemeButton(theme) {
        themeIcon.textContent = THEME_ICONS[theme];
        themeLabel.textContent = THEME_LABELS[theme];
        themeToggle.setAttribute("aria-label", "Change theme: " + THEME_LABELS[theme]);
    }

    function redrawForTheme() {
        requestAnimationFrame(function () { Graph.redraw(); });
    }

    let currentTheme = loadTheme();
    if (currentTheme === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", currentTheme);
    updateThemeButton(currentTheme);

    themeToggle.addEventListener("click", function () {
        currentTheme = THEMES[(THEMES.indexOf(currentTheme) + 1) % THEMES.length];
        if (currentTheme === "auto") document.documentElement.removeAttribute("data-theme");
        else document.documentElement.setAttribute("data-theme", currentTheme);
        try { localStorage.setItem("diffcalc-theme", currentTheme); } catch (e) {}
        updateThemeButton(currentTheme);
        redrawForTheme();
    });

    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
        if (currentTheme === "auto") redrawForTheme();
    });

    /* ---------- small helpers ---------- */

    function addLine(parent, text, className, bold) {
        if (!text) return null;
        const line = document.createElement(bold ? "strong" : "div");
        if (className) line.className = className;
        line.textContent = text;
        parent.appendChild(line);
        return line;
    }

    function plain(n) { return String(Number(n.toFixed(3))); }

    function setError(message) { errorBox.textContent = message || ""; }

    function leibniz(k) {
        return k === 1 ? "dy/dx" : "d" + toSuperscript(k) + "y/dx" + toSuperscript(k);
    }

    /* ---------- showing the answer ---------- */

    function renderResults(results) {

        resultBox.innerHTML = "";
        const copyLines = [];

        results.forEach(function (r, index) {

            const row = document.createElement("div");
            row.className = "result-line";

            const label = document.createElement("div");
            label.className = "result-label";
            label.textContent = LABELS[index];
            const notation = document.createElement("span");
            notation.className = "notation";
            notation.textContent = "= " + leibniz(r.order);
            label.appendChild(notation);

            const text = formatNode(r.tree);
            const expression = document.createElement("div");
            expression.className = "result-expr";
            expression.textContent = text;

            row.appendChild(label);
            row.appendChild(expression);
            resultBox.appendChild(row);

            copyLines.push(LABELS[index] + " = " + text);
        });

        state.copyText = copyLines.join("\n");
    }

    function renderSteps(results, tree) {

        stepsBox.innerHTML = "";

        results.forEach(function (r, index) {

            const group = document.createElement("details");
            group.className = "step-group";
            group.open = index === 0;

            const summary = document.createElement("summary");
            summary.textContent = "Working for " + LABELS[index];
            group.appendChild(summary);

            if (r.steps.length === 0) {
                const none = document.createElement("div");
                none.className = "step";
                none.textContent = "No rule is needed. The derivative of a constant is 0, and the derivative of x is 1.";
                group.appendChild(none);
            }

            r.steps.forEach(function (step, i) {

                const card = document.createElement("div");
                card.className = "step";
                card.style.marginLeft = Math.min(step.depth, 4) * 12 + "px";

                addLine(card, "Step " + (i + 1) + ": " + step.rule, "", true);
                addLine(card, step.explain, "explain");

                const target = document.createElement("div");
                target.className = "line";
                target.textContent = "Differentiating: " + formatNode(step.target);
                card.appendChild(target);

                addLine(card, "Formula: " + step.formula, "line");
                addLine(card, step.values, "line");

                const raw = formatNode(step.raw);
                const result = formatNode(step.result);

                if (raw !== result) addLine(card, "Working: " + raw, "line");
                addLine(card, "Result: " + result, "final");

                group.appendChild(card);
            });

            stepsBox.appendChild(group);
        });
    }

    /* ---------- running a calculation ---------- */

    function chooseDefaultPoint() {
        const candidates = [1, 2, 0.5, -1, 3, 0.1];
        for (let i = 0; i < candidates.length; i++) {
            const y = evaluateNode(state.tree, candidates[i]);
            const m = evaluateNode(state.d1, candidates[i]);
            if (Number.isFinite(y) && Number.isFinite(m)) return candidates[i];
        }
        return 0;
    }

    function run(remember) {

        const text = functionInput.value.trim();

        setError("");
        compareBox.innerHTML = "";

        if (text === "") {
            setError("Please enter a function, for example x² + 3x + 5.");
            return;
        }

        try {

            const tree = parseText(text);
            const order = Number(orderSelect.value);
            const results = differentiateOrders(tree, order);

            // the graph always gets f, f' and f'' (f'' is skipped quietly if it cannot be found)
            let d2 = results.length > 1 ? results[1].tree : null;
            if (!d2) {
                try { d2 = tidy(differentiateNode(results[0].tree)); } catch (e) { d2 = null; }
            }

            state.tree = tree;
            state.d1 = results[0].tree;
            state.d2 = d2;
            state.results = results;

            renderResults(results);
            renderSteps(results, tree);

            if (pointInput.value.trim() === "") pointInput.value = String(chooseDefaultPoint());

            Graph.setFunctions(tree, state.d1, d2);
            $("graph").setAttribute("aria-label",
                "Graph of f(x) = " + formatNode(tree) + " and its derivative f′(x) = " + formatNode(state.d1) +
                ". Use arrow keys to move and plus or minus to zoom.");

            updatePoint();
            if (remember !== false) saveHistory(text);

        } catch (error) {
            resultBox.innerHTML = '<p class="placeholder">Unable to calculate the derivative.</p>';
            stepsBox.innerHTML = "";
            setError(error.message);
        }
    }

    /* ---------- point check, tangent line and explanation ---------- */

    function lineText(m, c) {

        const mm = Math.abs(m) < 1e-9 ? 0 : m;
        const cc = Math.abs(c) < 1e-9 ? 0 : c;

        if (mm === 0) return "y = " + formatNumber(cc);

        let text = "y = " + (mm === 1 ? "" : mm === -1 ? "−" : formatNumber(mm)) + "x";

        if (cc !== 0) text += (cc < 0 ? " − " : " + ") + formatNumber(Math.abs(cc));

        return text;
    }

    function describe(a, fa, m, f2) {

        readout.innerHTML = "";

        const at = formatNumber(a);

        addLine(readout, "At x = " + at + ":  f(" + at + ") = " + formatNumber(fa) + ",  slope f′(" + at + ") = " + formatNumber(m) + ".");

        if (Math.abs(m) < 1e-6) {
            addLine(readout, "The slope is 0, so the tangent is flat. This is a stationary point: the graph is at the top of a hill, the bottom of a valley, or briefly levels out.");
        } else if (m > 0) {
            addLine(readout, "The slope is positive, so the graph is rising here. Moving 1 unit to the right raises the curve by about " + formatNumber(m) + ".");
        } else {
            addLine(readout, "The slope is negative, so the graph is falling here. Moving 1 unit to the right lowers the curve by about " + formatNumber(-m) + ".");
        }

        if (Number.isFinite(f2) && Math.abs(f2) > 1e-9) {
            addLine(readout, f2 > 0
                ? "f″(" + at + ") = " + formatNumber(f2) + " is positive, so the curve bends upward (concave up) and the slope is increasing."
                : "f″(" + at + ") = " + formatNumber(f2) + " is negative, so the curve bends downward (concave down) and the slope is decreasing.");
        }
    }

    function updatePoint() {

        compareBox.innerHTML = "";

        if (!state.tree) return;

        const text = pointInput.value.trim();

        if (text === "") {
            Graph.setPoint(null);
            readout.innerHTML = "";
            state.a = null;
            return;
        }

        try {

            const a = parsePoint(text);
            state.a = a;

            Graph.setPoint(a);
            syncSlider();

            const fa = evaluateAt(state.tree, a);
            const exact = evaluateAt(state.d1, a);
            const numeric = numericalDerivative(state.tree, a);

            let f2 = NaN;
            try { if (state.d2) f2 = evaluateAt(state.d2, a); } catch (e) { f2 = NaN; }

            describe(a, fa, exact, f2);

            const at = formatNumber(a);
            const difference = Math.abs(exact - numeric.value);
            const agree = difference <= 1e-6 * Math.max(1, Math.abs(exact));

            addLine(compareBox, "At x = " + at, "", true);
            addLine(compareBox, "f(" + at + ") = " + formatNumber(fa), "line");
            addLine(compareBox, "Exact:  f′(" + at + ") = " + formatNumber(exact), "line");
            addLine(compareBox, "Numerical:  f′(" + at + ") ≈ " + formatNumber(numeric.value) + "  (central difference, h = " + formatNumber(numeric.h) + ")", "line");
            addLine(compareBox, "Difference: " + (difference === 0 ? "0" : difference.toExponential(2)), "line");
            addLine(compareBox, "Tangent line:  " + lineText(exact, fa - exact * a), "line");

            const verdict = document.createElement("div");
            verdict.className = "verdict " + (agree ? "match" : "mismatch");
            verdict.textContent = agree
                ? "Match: the exact and numerical answers agree."
                : "Mismatch: the answers differ. Check the expression, or the function may not be smooth at this point.";
            compareBox.appendChild(verdict);

        } catch (error) {
            readout.innerHTML = "";
            addLine(compareBox, error.message, "line");
        }
    }

    /* ---------- graph controls ---------- */

    function syncSlider() {
        const v = Graph.getView();
        slider.min = v.xmin;
        slider.max = v.xmax;
        slider.step = (v.xmax - v.xmin) / 600;
        if (state.a !== null) slider.value = state.a;
    }

    function renderStationary() {

        stationaryBox.innerHTML = "";

        if (!state.tree) return;

        const points = Graph.getStationary();
        const title = document.createElement("div");
        title.className = "title";

        if (points.length === 0) {
            title.textContent = "Turning points in this view: none found (f′(x) never reaches 0 here).";
            stationaryBox.appendChild(title);
            return;
        }

        title.textContent = "Where f′(x) = 0 in this view:";
        stationaryBox.appendChild(title);

        const list = document.createElement("ul");
        points.forEach(function (p) {
            const item = document.createElement("li");
            item.textContent = "x ≈ " + formatNumber(p.x) + ",  f(x) ≈ " + formatNumber(p.y) + "  –  " + p.kind;
            list.appendChild(item);
        });
        stationaryBox.appendChild(list);
    }

    Graph.onChange(function () { syncSlider(); renderStationary(); });

    [["tgl-f", "f"], ["tgl-d1", "d1"], ["tgl-d2", "d2"], ["tgl-tangent", "tangent"],
     ["tgl-triangle", "triangle"], ["tgl-points", "points"]].forEach(function (pair) {
        $(pair[0]).addEventListener("change", function (event) {
            Graph.setShow(pair[1], event.target.checked);
        });
    });

    slider.addEventListener("input", function () {
        pointInput.value = plain(Number(slider.value));
        updatePoint();
    });

    $("zoom-in").addEventListener("click", function () { Graph.zoom(0.7); });
    $("zoom-out").addEventListener("click", function () { Graph.zoom(1 / 0.7); });
    $("equal-scale").addEventListener("click", function () { Graph.equalScale(); });
    $("reset-view").addEventListener("click", function () { Graph.resetView(); });

    /* ---------- buttons ---------- */

    differentiateBtn.addEventListener("click", function () { run(true); });

    orderSelect.addEventListener("change", function () { if (state.tree) run(false); });

    clearBtn.addEventListener("click", function () {
        functionInput.value = "";
        pointInput.value = "";
        resultBox.innerHTML = '<p class="placeholder">Your derivative will appear here.</p>';
        stepsBox.innerHTML = "";
        compareBox.innerHTML = "";
        readout.innerHTML = "";
        stationaryBox.innerHTML = "";
        setError("");
        state.tree = state.d1 = state.d2 = null;
        state.a = null;
        state.copyText = "";
        Graph.setPoint(null);
        Graph.setFunctions(null, null, null);
        functionInput.focus();
    });

    compareBtn.addEventListener("click", function () {
        if (!state.tree) { setError("Differentiate a function first."); return; }
        setError("");
        updatePoint();
    });

    copyBtn.addEventListener("click", function () {
        if (!state.copyText) return;
        const done = function () {
            copyBtn.textContent = "Copied";
            setTimeout(function () { copyBtn.textContent = "Copy"; }, 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(state.copyText).then(done, function () {});
        }
    });

    /* ---------- keypad, examples, history, Enter key ---------- */

    function insertAtCursor(text) {

        const value = functionInput.value;
        const start = functionInput.selectionStart === null ? value.length : functionInput.selectionStart;
        const end = functionInput.selectionEnd === null ? start : functionInput.selectionEnd;

        functionInput.value = value.slice(0, start) + text + value.slice(end);

        let caret = start + text.length;
        if (text.length > 1 && text.endsWith("()")) caret -= 1;     // put the cursor inside sin( | )

        functionInput.focus();
        functionInput.setSelectionRange(caret, caret);
    }

    function backspaceAtCursor() {

        const value = functionInput.value;
        const start = functionInput.selectionStart === null ? value.length : functionInput.selectionStart;
        const end = functionInput.selectionEnd === null ? start : functionInput.selectionEnd;

        let from = start;

        if (start === end) {
            if (start === 0) { functionInput.focus(); return; }
            from = start - 1;
        }

        functionInput.value = value.slice(0, from) + value.slice(end);
        functionInput.focus();
        functionInput.setSelectionRange(from, from);
    }

    function keypadHandler(event) {
        const button = event.target.closest("button");
        if (!button) return;
        if (button.dataset.action === "backspace") backspaceAtCursor();
        else if (button.dataset.insert) insertAtCursor(button.dataset.insert);
    }

    // keeps the text box focused so the phone keyboard does not flicker
    [keypad, keypadMore].forEach(function (pad) {
        pad.addEventListener("mousedown", function (event) { event.preventDefault(); });
        pad.addEventListener("click", keypadHandler);
    });

    examples.addEventListener("click", function (event) {
        const button = event.target.closest("button");
        if (!button || !button.dataset.example) return;
        functionInput.value = button.dataset.example;
        run(true);
    });

    const HISTORY_KEY = "diffcalc-history";

    function loadHistory() {
        try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch (e) { return []; }
    }

    function saveHistory(text) {
        try {
            const list = loadHistory().filter(function (item) { return item !== text; });
            list.unshift(text);
            localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 6)));
        } catch (e) { /* storage may be blocked: the calculator still works */ }
        renderHistory();
    }

    function renderHistory() {
        historyBox.innerHTML = "";
        loadHistory().forEach(function (item) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = item;
            button.addEventListener("click", function () { functionInput.value = item; run(true); });
            historyBox.appendChild(button);
        });
    }

    functionInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") { event.preventDefault(); run(true); }
    });

    pointInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") { event.preventDefault(); compareBtn.click(); }
    });

    /* ---------- start-up: show a worked example straight away ---------- */

    renderHistory();
    functionInput.value = "x³ − 3x";
    run(false);
})();
