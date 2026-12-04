/* =========================================================
   DiffCalc - engine.js
   The maths: reading input, simplifying, differentiating,
   formatting answers and evaluating numbers.
   No page (DOM) code here, so it can also run in Node tests.
========================================================= */
"use strict";

/* ---------- 1. Tree nodes ---------- */

function numberNode(value) { return { type: "number", value: value }; }
function variableNode() { return { type: "variable", name: "x" }; }
function binaryNode(operator, left, right) { return { type: "binary", operator: operator, left: left, right: right }; }
function unaryNode(operator, argument) { return { type: "unary", operator: operator, argument: argument }; }
function functionNode(name, argument) { return { type: "function", name: name, argument: argument }; }

function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function isNum(node, value) { return node.type === "number" && node.value === value; }
function has(object, key) { return Object.prototype.hasOwnProperty.call(object, key); }

/* ---------- 2. Supported functions ---------- */

const ONE = function () { return numberNode(1); };
const sq = function (u) { return binaryNode("^", u, numberNode(2)); };
const rec = function (u) { return binaryNode("/", ONE(), u); };

// outer(u) is the derivative of the outside function, written in terms of u.
const FN = {
    sin:  { label: "Sine", eval: Math.sin, formula: "d/dx[sin u] = cos u · u′",
            explain: "The derivative of sin is cos.",
            outer: function (u) { return functionNode("cos", u); } },
    cos:  { label: "Cosine", eval: Math.cos, formula: "d/dx[cos u] = −sin u · u′",
            explain: "The derivative of cos is −sin.",
            outer: function (u) { return unaryNode("-", functionNode("sin", u)); } },
    tan:  { label: "Tangent", eval: Math.tan, formula: "d/dx[tan u] = u′ / cos²u",
            explain: "The derivative of tan is 1 divided by cos squared.",
            outer: function (u) { return rec(sq(functionNode("cos", u))); } },
    sec:  { label: "Secant", eval: function (x) { return 1 / Math.cos(x); }, formula: "d/dx[sec u] = sec u · tan u · u′",
            explain: "The derivative of sec is sec times tan.",
            outer: function (u) { return binaryNode("*", functionNode("sec", u), functionNode("tan", u)); } },
    csc:  { label: "Cosecant", eval: function (x) { return 1 / Math.sin(x); }, formula: "d/dx[csc u] = −csc u · cot u · u′",
            explain: "The derivative of csc is minus csc times cot.",
            outer: function (u) { return unaryNode("-", binaryNode("*", functionNode("csc", u), functionNode("cot", u))); } },
    cot:  { label: "Cotangent", eval: function (x) { return Math.cos(x) / Math.sin(x); }, formula: "d/dx[cot u] = −u′ / sin²u",
            explain: "The derivative of cot is minus 1 over sin squared.",
            outer: function (u) { return unaryNode("-", rec(sq(functionNode("sin", u)))); } },
    asin: { label: "Inverse sine (arcsin)", eval: Math.asin, formula: "d/dx[arcsin u] = u′ / √(1 − u²)",
            explain: "The derivative of arcsin is 1 over the square root of (1 − u²).",
            outer: function (u) { return rec(functionNode("sqrt", binaryNode("-", ONE(), sq(u)))); } },
    acos: { label: "Inverse cosine (arccos)", eval: Math.acos, formula: "d/dx[arccos u] = −u′ / √(1 − u²)",
            explain: "The derivative of arccos is minus 1 over the square root of (1 − u²).",
            outer: function (u) { return unaryNode("-", rec(functionNode("sqrt", binaryNode("-", ONE(), sq(u))))); } },
    atan: { label: "Inverse tangent (arctan)", eval: Math.atan, formula: "d/dx[arctan u] = u′ / (1 + u²)",
            explain: "The derivative of arctan is 1 over (1 + u²).",
            outer: function (u) { return rec(binaryNode("+", ONE(), sq(u))); } },
    sinh: { label: "Hyperbolic sine", eval: Math.sinh, formula: "d/dx[sinh u] = cosh u · u′",
            explain: "The derivative of sinh is cosh.",
            outer: function (u) { return functionNode("cosh", u); } },
    cosh: { label: "Hyperbolic cosine", eval: Math.cosh, formula: "d/dx[cosh u] = sinh u · u′",
            explain: "The derivative of cosh is sinh.",
            outer: function (u) { return functionNode("sinh", u); } },
    tanh: { label: "Hyperbolic tangent", eval: Math.tanh, formula: "d/dx[tanh u] = u′ / cosh²u",
            explain: "The derivative of tanh is 1 over cosh squared.",
            outer: function (u) { return rec(sq(functionNode("cosh", u))); } },
    ln:   { label: "Natural logarithm", eval: Math.log, formula: "d/dx[ln u] = u′ / u",
            explain: "The derivative of ln is 1 over the inside.",
            outer: function (u) { return rec(u); } },
    log:  { label: "Logarithm (base 10)", eval: Math.log10, formula: "d/dx[log u] = u′ / (u · ln 10)",
            explain: "The derivative of log base 10 is 1 over (inside × ln 10).",
            outer: function (u) { return rec(binaryNode("*", u, functionNode("ln", numberNode(10)))); } },
    exp:  { label: "Exponential", eval: Math.exp, formula: "d/dx[eᵘ] = eᵘ · u′",
            explain: "The derivative of e to a power is itself.",
            outer: function (u) { return functionNode("exp", u); } },
    sqrt: { label: "Square root", eval: Math.sqrt, formula: "d/dx[√u] = u′ / (2√u)",
            explain: "The derivative of a square root is 1 over twice the square root.",
            outer: function (u) { return rec(binaryNode("*", numberNode(2), functionNode("sqrt", u))); } },
    abs:  { label: "Absolute value", eval: Math.abs, formula: "d/dx[|u|] = u · u′ / |u|",
            explain: "The derivative of |u| is u divided by |u| (not defined where u = 0).",
            outer: function (u) { return binaryNode("/", u, functionNode("abs", u)); } }
};

const ALIASES = { arcsin: "asin", arccos: "acos", arctan: "atan" };
const CONSTANTS = { pi: Math.PI, e: Math.E };

function isKnownName(word) {
    return word === "x" || has(CONSTANTS, word) || has(FN, word) || has(ALIASES, word);
}

/* ---------- 3. Input cleaning and tokenizer ---------- */

const SUPER_MAP = {
    "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5",
    "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "⁺": "+", "ˣ": "x"
};

// Turns student-friendly symbols (x², ×, ÷, π, √) into plain text the parser understands.
function normalizeInput(text) {
    return String(text)
        .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ˣ]+/g, function (group) {
            return "^(" + Array.from(group).map(function (c) { return SUPER_MAP[c]; }).join("") + ")";
        })
        .replace(/[−–—]/g, "-")
        .replace(/[×·⋅∙]/g, "*")
        .replace(/÷/g, "/")
        .replace(/π/g, "pi")
        .replace(/√/g, "sqrt")
        .replace(/\|([^|]+)\|/g, "abs($1)");
}

// "xcos" -> ["x", "cos"],  "sinx" -> ["sin", "x"],  "2xe" -> ["x", "e"]
function splitWord(word) {
    if (isKnownName(word)) return [word];
    for (let i = 1; i < word.length; i++) {
        const head = word.slice(0, i);
        if (isKnownName(head)) {
            const tail = splitWord(word.slice(i));
            if (tail) return [head].concat(tail);
        }
    }
    return null;
}

function tokenize(expression) {

    expression = normalizeInput(expression).trim();

    const tokens = [];
    const pattern = /\s*(\d+(?:\.\d*)?|\.\d+|[a-zA-Z]+|[()+\-*/^])/gy;
    let position = 0;

    while (position < expression.length) {

        pattern.lastIndex = position;
        const match = pattern.exec(expression);

        if (!match) {
            throw new Error("I do not understand the symbol near: " + expression.slice(position, position + 6));
        }

        const value = match[1];

        if (/^\d/.test(value) || /^\.\d/.test(value)) {
            if (expression[pattern.lastIndex] === ".") {
                throw new Error("Invalid decimal number near: " + expression.slice(position, position + 6));
            }
            tokens.push({ type: "number", value: Number(value) });

        } else if (/^[a-zA-Z]+$/.test(value)) {

            const pieces = splitWord(value.toLowerCase());

            if (!pieces) {
                if (/^[a-zA-Z]$/.test(value)) {
                    throw new Error("'" + value + "' is not supported. DiffCalc differentiates with respect to x only.");
                }
                throw new Error("Unknown name: " + value + ". Try sin, cos, tan, ln, log, exp, sqrt, abs, pi or e.");
            }

            pieces.forEach(function (word) {
                if (word === "x") tokens.push({ type: "variable", value: "x" });
                else if (word === "e") tokens.push({ type: "number", value: Math.E, isE: true });
                else if (word === "pi") tokens.push({ type: "number", value: Math.PI });
                else tokens.push({ type: "function", value: has(ALIASES, word) ? ALIASES[word] : word });
            });

        } else {
            tokens.push({ type: value, value: value });
        }

        position = pattern.lastIndex;
    }

    // sin²(x) arrives as: sin ^ ( 2 ) ( x ). Mark the ")" that closes the power
    // so no hidden multiplication is put between it and the "(" of the argument.
    for (let i = 0; i + 2 < tokens.length; i++) {
        if (tokens[i].type === "function" && tokens[i + 1].type === "^" && tokens[i + 2].type === "(") {
            let depth = 0;
            for (let j = i + 2; j < tokens.length; j++) {
                if (tokens[j].type === "(") depth++;
                if (tokens[j].type === ")") depth--;
                if (depth === 0) { tokens[j].closesPower = true; break; }
            }
        }
    }

    // Implicit multiplication: 3x, 2sin(x), x cos(x), (x+1)(x+2), 3pi
    const expanded = [];

    for (let i = 0; i < tokens.length; i++) {

        const current = tokens[i];
        const previous = expanded[expanded.length - 1];

        if (previous) {
            const endsValue = previous.type === "number" || previous.type === "variable" ||
                              (previous.type === ")" && !previous.closesPower);
            const startsValue = current.type === "variable" || current.type === "(" ||
                                current.type === "function" || current.type === "number";
            if (endsValue && startsValue) expanded.push({ type: "*", value: "*" });
        }

        expanded.push(current);
    }

    return expanded;
}

/* ---------- 4. Parser ---------- */

const TRIG = ["sin", "cos", "tan", "sec", "csc", "cot"];

function parseExpression(tokens) {

    let position = 0;

    function currentToken() { return tokens[position]; }

    function match(type) {
        if (currentToken() && currentToken().type === type) { position++; return true; }
        return false;
    }

    function expect(type) {
        if (!match(type)) throw new Error("Expected '" + type + "'. Check your brackets.");
    }

    function parseAddition() {
        let node = parseMultiplication();
        while (currentToken() && (currentToken().type === "+" || currentToken().type === "-")) {
            const operator = currentToken().type;
            position++;
            node = binaryNode(operator, node, parseMultiplication());
        }
        return node;
    }

    function parseMultiplication() {
        let node = parseUnary();
        while (currentToken() && (currentToken().type === "*" || currentToken().type === "/")) {
            const operator = currentToken().type;
            position++;
            node = binaryNode(operator, node, parseUnary());
        }
        return node;
    }

    function parseUnary() {
        if (match("+")) return unaryNode("+", parseUnary());
        if (match("-")) return unaryNode("-", parseUnary());
        return parsePower();
    }

    function parsePower() {
        const startToken = currentToken();
        const left = parsePrimary();
        if (match("^")) {
            const right = parseUnary();
            // e^u is stored as exp(u), so it is differentiated and shown as eᵘ
            if (startToken && startToken.isE) return functionNode("exp", right);
            return binaryNode("^", left, right);
        }
        return left;
    }

    function parsePrimary() {

        const token = currentToken();

        if (!token) throw new Error("The expression ends too early. Something is missing.");

        if (token.type === "number") { position++; return numberNode(token.value); }
        if (token.type === "variable") { position++; return variableNode(); }

        if (token.type === "function") {

            position++;
            let power = null;

            // sin²(x) is allowed: it means (sin(x))²
            if (match("^")) {
                power = simplify(parseUnary());
                if (power.type === "number" && power.value === -1 && TRIG.indexOf(token.value) !== -1) {
                    throw new Error("For the inverse use arcsin, arccos or arctan. For the reciprocal write 1/" + token.value + "(x).");
                }
            }

            let argument;

            if (match("(")) {
                argument = parseAddition();
                expect(")");
            } else if (currentToken() && currentToken().type === "variable") {
                position++;
                argument = variableNode();
            } else if (power !== null) {
                throw new Error("Write " + token.value + "²(x) with the ² key, or use (" + token.value + "(x))^2.");
            } else {
                throw new Error("Use brackets after " + token.value + ", for example " + token.value + "(2x).");
            }

            const node = functionNode(token.value, argument);
            return power ? binaryNode("^", node, power) : node;
        }

        if (match("(")) {
            const node = parseAddition();
            expect(")");
            return node;
        }

        throw new Error("Unexpected '" + token.value + "'. Check the expression.");
    }

    const tree = parseAddition();

    if (position < tokens.length) {
        throw new Error("Unexpected '" + currentToken().value + "'. Check the expression.");
    }

    return simplify(tree);
}

/* ---------- 5. Simplifier ---------- */

// Splits a node into [numeric coefficient, remaining factor].
function splitCoefficient(node) {

    if (node.type === "number") return [node.value, null];

    if (node.type === "binary" && node.operator === "*") {
        if (node.left.type === "number") return [node.left.value, node.right];
        if (node.right.type === "number") return [node.right.value, node.left];
    }

    return [1, node];
}

function simplify(node) {

    if (node.type === "number" || node.type === "variable") return node;

    if (node.type === "function") {

        const argument = simplify(node.argument);

        if (node.name === "ln" && argument.type === "number") {
            if (argument.value === Math.E) return numberNode(1);
            if (argument.value === 1) return numberNode(0);
        }
        if (node.name === "exp" && isNum(argument, 0)) return numberNode(1);

        return functionNode(node.name, argument);
    }

    if (node.type === "unary") {

        const argument = simplify(node.argument);

        if (argument.type === "number") {
            return numberNode(node.operator === "-" ? -argument.value : argument.value);
        }

        if (node.operator === "+") return argument;

        if (argument.type === "unary" && argument.operator === "-") return argument.argument;

        // -(3 * f) becomes (-3) * f
        if (argument.type === "binary" && argument.operator === "*") {
            const parts = splitCoefficient(argument);
            if (parts[1] && parts[0] !== 1) {
                return simplify(binaryNode("*", numberNode(-parts[0]), parts[1]));
            }
        }

        return unaryNode(node.operator, argument);
    }

    const left = simplify(node.left);
    const right = simplify(node.right);
    const op = node.operator;

    if (left.type === "number" && right.type === "number") {

        const a = left.value;
        const b = right.value;
        let r;

        switch (op) {
            case "+": r = a + b; break;
            case "-": r = a - b; break;
            case "*": r = a * b; break;
            case "/":
                if (b === 0) throw new Error("Division by zero.");
                r = a / b;
                break;
            case "^": r = Math.pow(a, b); break;
        }

        if (!Number.isFinite(r)) throw new Error("The expression is undefined for these values.");

        return numberNode(r);
    }

    // a + (-2 f) reads better as a - 2 f,  and  a - (-2 f) as a + 2 f
    if ((op === "+" || op === "-") && right.type === "binary" && right.operator === "*") {
        const parts = splitCoefficient(right);
        if (parts[1] && parts[0] < 0) {
            return simplify(binaryNode(op === "+" ? "-" : "+", left, binaryNode("*", numberNode(-parts[0]), parts[1])));
        }
    }

    if (op === "+") {
        if (isNum(left, 0)) return right;
        if (isNum(right, 0)) return left;
        if (right.type === "number" && right.value < 0) return simplify(binaryNode("-", left, numberNode(-right.value)));
        if (right.type === "unary" && right.operator === "-") return simplify(binaryNode("-", left, right.argument));
    }

    if (op === "-") {
        if (isNum(right, 0)) return left;
        if (isNum(left, 0)) return simplify(unaryNode("-", right));
        if (right.type === "number" && right.value < 0) return simplify(binaryNode("+", left, numberNode(-right.value)));
        if (right.type === "unary" && right.operator === "-") return simplify(binaryNode("+", left, right.argument));
        if (same(left, right)) return numberNode(0);
    }

    if (op === "*") {

        if (isNum(left, 0) || isNum(right, 0)) return numberNode(0);
        if (isNum(left, 1)) return right;
        if (isNum(right, 1)) return left;

        // pull minus signs to the front
        if (right.type === "unary" && right.operator === "-") {
            return simplify(unaryNode("-", binaryNode("*", left, right.argument)));
        }
        if (left.type === "unary" && left.operator === "-") {
            return simplify(unaryNode("-", binaryNode("*", left.argument, right)));
        }

        // a * (c / b) becomes (a c) / b
        if (right.type === "binary" && right.operator === "/" && right.left.type === "number") {
            return simplify(binaryNode("/", binaryNode("*", left, right.left), right.right));
        }
        if (left.type === "binary" && left.operator === "/" && left.left.type === "number") {
            return simplify(binaryNode("/", binaryNode("*", right, left.left), left.right));
        }

        // f * f becomes f^2
        if (same(left, right)) return binaryNode("^", left, numberNode(2));

        const cl = splitCoefficient(left);
        const cr = splitCoefficient(right);
        const c = cl[0] * cr[0];
        const rest = (cl[1] && cr[1]) ? binaryNode("*", cl[1], cr[1]) : (cl[1] || cr[1]);

        if (c === 0) return numberNode(0);
        if (c === 1) return rest;
        if (c === -1) return unaryNode("-", rest);

        return binaryNode("*", numberNode(c), rest);
    }

    if (op === "/") {

        if (isNum(right, 0)) throw new Error("Division by zero.");
        if (isNum(left, 0)) return numberNode(0);
        if (isNum(right, 1)) return left;
        if (same(left, right)) return numberNode(1);

        // cancel a number sitting in the denominator: 3 / (3x) -> 1 / x
        const cl = splitCoefficient(left);
        const cr = splitCoefficient(right);

        if (cr[0] !== 1 && cr[1]) {
            const ratio = cl[0] / cr[0];
            if (Number.isInteger(ratio)) {
                const top = cl[1] ? binaryNode("*", numberNode(ratio), cl[1]) : numberNode(ratio);
                return simplify(binaryNode("/", top, cr[1]));
            }
            if (cl[0] !== 1 && Number.isInteger(Math.round(1 / ratio * 1e9) / 1e9)) {
                const top = cl[1] ? cl[1] : numberNode(1);
                return simplify(binaryNode("/", top, binaryNode("*", numberNode(Math.round(1 / ratio)), cr[1])));
            }
        }
    }

    if (op === "^") {
        if (isNum(right, 0)) return numberNode(1);
        if (isNum(right, 1)) return left;
        if (isNum(left, 1)) return numberNode(1);

        // (a^m)^n = a^(m n) when n is a whole number
        if (left.type === "binary" && left.operator === "^" &&
            left.right.type === "number" && right.type === "number" && Number.isInteger(right.value)) {
            return simplify(binaryNode("^", left.left, numberNode(left.right.value * right.value)));
        }
    }

    return binaryNode(op, left, right);
}

/* ---------- 6. Formatting (what the student sees) ---------- */

const SUP_CHARS = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻", "−": "⁻" };

function toSuperscript(text) {
    return String(text).replace(/[0-9\-−]/g, function (c) { return SUP_CHARS[c]; });
}

function toFraction(value) {
    for (let d = 1; d <= 12; d++) {
        const n = Math.round(value * d);
        if (Math.abs(value - n / d) < 1e-9) return d === 1 ? String(n) : n + "/" + d;
    }
    return String(Number(value.toPrecision(8)));
}

function sqrtText(node) {
    return node.type === "variable" ? "√x" : "√(" + formatNode(node) + ")";
}

function formatConstant(value) {

    const sign = value < 0 ? "−" : "";
    const a = Math.abs(value);

    if (a === Math.E) return sign + "e";

    const k = Math.round(a / Math.PI);
    if (k >= 1 && k <= 12 && Math.abs(a - k * Math.PI) < 1e-12) {
        return sign + (k === 1 ? "" : k) + "π";
    }

    // exact fractions such as 1/3 are clearer than 0.333333333333
    if (!Number.isInteger(a)) {
        for (let d = 2; d <= 12; d++) {
            const n = Math.round(a * d);
            if (Math.abs(a - n / d) < 1e-9) {
                if ([2, 4, 5, 8, 10].indexOf(d) !== -1) break;   // 0.5, 0.25, 0.2 read fine as decimals
                return sign + "(" + n + "/" + d + ")";
            }
        }
    }

    return sign + String(Number(a.toPrecision(12)));
}

function formatNumber(n) {
    return String(Number(n.toPrecision(8))).replace("-", "−");
}

function precedence(node) {

    if (node.type === "binary") {
        if (node.operator === "+" || node.operator === "-") return 1;
        if (node.operator === "*" || node.operator === "/") return 2;
        if (node.operator === "^") return 3;
    }

    if (node.type === "unary") return 4;
    if (node.type === "number" && node.value < 0) return 4;

    return 5;
}

function formatNode(node) {

    if (node.type === "number") return formatConstant(node.value);

    if (node.type === "variable") return "x";

    if (node.type === "function") {

        const inside = formatNode(node.argument);

        if (node.name === "exp") {
            if (node.argument.type === "variable") return "eˣ";
            if (node.argument.type === "number" && Number.isInteger(node.argument.value)) {
                return "e" + toSuperscript(node.argument.value);
            }
            return "e^(" + inside + ")";
        }
        if (node.name === "sqrt") return sqrtText(node.argument);
        if (node.name === "abs") return "|" + inside + "|";
        if (node.name === "asin") return "arcsin(" + inside + ")";
        if (node.name === "acos") return "arccos(" + inside + ")";
        if (node.name === "atan") return "arctan(" + inside + ")";

        return node.name + "(" + inside + ")";
    }

    if (node.type === "unary") {

        const value = formatNode(node.argument);
        const argPrec = precedence(node.argument);
        const needsBrackets = argPrec < 2 || argPrec === 4;

        return (node.operator === "-" ? "−" : "+") + (needsBrackets ? "(" + value + ")" : value);
    }

    const op = node.operator;
    const childLeftPrec = precedence(node.left);
    const childRightPrec = precedence(node.right);
    const ownPrec = precedence(node);

    let left = formatNode(node.left);
    let right = formatNode(node.right);

    if (childLeftPrec < ownPrec || (op === "^" && childLeftPrec <= 4 && childLeftPrec >= ownPrec)) {
        left = "(" + left + ")";
    }

    if (op === "^") {

        const r = node.right;

        if (r.type === "number" && r.value === 0.5) {
            return sqrtText(node.left);
        }
        if (r.type === "number" && Number.isInteger(r.value) && Math.abs(r.value) < 1e6) {
            return left + toSuperscript(r.value);
        }
        if (r.type === "variable") return left + "ˣ";
        if (r.type === "number") return left + "^(" + toFraction(r.value).replace("-", "−") + ")";

        return left + "^(" + right + ")";
    }

    if (childRightPrec < ownPrec ||
        (childRightPrec === ownPrec && (op === "-" || op === "/")) ||
        (op === "*" && node.right.type === "binary" && node.right.operator === "/")) {
        right = "(" + right + ")";
    }

    if (op === "-") return left + " − " + right;

    // 2 * x^2 -> 2x²,  3 * cos(x) -> 3cos(x)
    if (op === "*") {

        const R = node.right;
        const rightStarts =
            R.type === "variable" || R.type === "function" ||
            (R.type === "binary" && (R.operator === "^" || (R.operator === "*" && R.left.type !== "number")));

        if (node.left.type === "number" &&
            /^−?([0-9.]+π?|π|\(\d+\/\d+\))$/.test(left) && rightStarts && !/^[0-9(]/.test(right.replace(/^\(/, "x"))) {
            return left + right;
        }

        return left + " · " + right;
    }

    return left + " " + op + " " + right;
}

/* ---------- 7. Differentiation (records every rule used) ---------- */

const CHAIN_TEXT = "Chain rule: differentiate the outside function, keep the inside the same, then multiply by the derivative of the inside. ";

const EXPLAIN = {
    neg: "A minus sign in front simply stays. Differentiate what is inside, then keep the minus.",
    sum: "Differentiate each term separately, then add the answers.",
    diff: "Differentiate each term separately, then subtract the answers.",
    constant: "A number multiplying a function stays in front. Differentiate only the function.",
    constdiv: "Dividing by a number is the same as multiplying by its reciprocal, so the number stays.",
    product: "Two functions multiplied: (derivative of the first × the second) + (the first × derivative of the second).",
    quotient: "Top over bottom: (bottom × derivative of top − top × derivative of bottom) ÷ bottom².",
    power: "Bring the power down in front, then reduce the power by 1.",
    powerchain: "Bring the power down, reduce the power by 1, then multiply by the derivative of the inside (chain rule).",
    expbase: "For a number to the power u: keep it, multiply by ln of the number, then by the derivative of the power u.",
    general: "When x is in both the base and the power, use d/dx[uᵛ] = uᵛ (v′ ln u + v u′ / u)."
};

function differentiateNode(node, steps, depth) {

    steps = steps || null;
    depth = depth || 0;

    if (node.type === "number") return numberNode(0);
    if (node.type === "variable") return numberNode(1);

    const step = steps ? { depth: depth, target: node } : null;
    if (step) steps.push(step);

    function d(child) { return differentiateNode(child, steps, depth + 1); }

    function finish(rule, explain, formula, values, raw) {
        const result = simplify(raw);
        if (step) Object.assign(step, { rule: rule, explain: explain, formula: formula, values: values, raw: raw, result: result });
        return result;
    }

    const f = formatNode;

    if (node.type === "unary") {
        const du = d(node.argument);
        return finish("Negative sign rule", EXPLAIN.neg, "d/dx[−f] = −f′",
            "f′ = " + f(du), unaryNode(node.operator, du));
    }

    if (node.type === "function") {

        const info = FN[node.name];
        const u = node.argument;
        const du = d(u);
        const chain = u.type !== "variable";

        return finish(
            info.label + " rule" + (chain ? " with chain rule" : ""),
            (chain ? CHAIN_TEXT : "") + info.explain,
            info.formula,
            chain ? "u = " + f(u) + ",  u′ = " + f(du) : "",
            binaryNode("*", du, info.outer(u))
        );
    }

    const u = node.left;
    const v = node.right;
    const du = d(u);
    const dv = d(v);

    const values = "u = " + f(u) + ",  v = " + f(v) + ",  u′ = " + f(du) + ",  v′ = " + f(dv);

    switch (node.operator) {

        case "+":
            return finish("Sum rule", EXPLAIN.sum, "d/dx[u + v] = u′ + v′", values, binaryNode("+", du, dv));

        case "-":
            return finish("Difference rule", EXPLAIN.diff, "d/dx[u − v] = u′ − v′", values, binaryNode("-", du, dv));

        case "*":
            if (u.type === "number" || v.type === "number") {
                const c = u.type === "number" ? u : v;
                const other = u.type === "number" ? v : u;
                const dOther = u.type === "number" ? dv : du;
                return finish("Constant multiple rule", EXPLAIN.constant, "d/dx[c · f] = c · f′",
                    "c = " + f(c) + ",  f = " + f(other) + ",  f′ = " + f(dOther),
                    binaryNode("*", c, dOther));
            }
            return finish("Product rule", EXPLAIN.product, "d/dx[u · v] = u′v + uv′", values,
                binaryNode("+", binaryNode("*", du, v), binaryNode("*", u, dv)));

        case "/":
            if (v.type === "number") {
                return finish("Constant multiple rule", EXPLAIN.constdiv, "d/dx[f / c] = f′ / c",
                    "c = " + f(v) + ",  f = " + f(u) + ",  f′ = " + f(du),
                    binaryNode("/", du, v));
            }
            return finish("Quotient rule", EXPLAIN.quotient, "d/dx[u / v] = (v u′ − u v′) / v²", values,
                binaryNode("/",
                    binaryNode("-", binaryNode("*", v, du), binaryNode("*", u, dv)),
                    binaryNode("^", v, numberNode(2))));

        case "^": {

            if (v.type === "number") {
                const chain = u.type !== "variable";
                const n = v.value;
                return finish(chain ? "Power rule with chain rule" : "Power rule",
                    chain ? EXPLAIN.powerchain : EXPLAIN.power,
                    "d/dx[uⁿ] = n · uⁿ⁻¹ · u′",
                    "u = " + f(u) + ",  n = " + f(v) + ",  u′ = " + f(du),
                    binaryNode("*", binaryNode("*", numberNode(n), binaryNode("^", u, numberNode(n - 1))), du));
            }

            if (u.type === "number") {
                if (u.value <= 0) throw new Error("The base of a number-to-the-power-of-x must be positive.");
                return finish("Exponential rule (number to a power of x)", EXPLAIN.expbase,
                    "d/dx[aᵘ] = aᵘ · ln(a) · u′",
                    "a = " + f(u) + ",  u = " + f(v) + ",  u′ = " + f(dv),
                    binaryNode("*", binaryNode("*", dv, node), functionNode("ln", u)));
            }

            return finish("General power rule (logarithmic differentiation)", EXPLAIN.general,
                "d/dx[uᵛ] = uᵛ (v′ ln u + v u′ / u)", values,
                binaryNode("*", node,
                    binaryNode("+",
                        binaryNode("*", dv, functionNode("ln", u)),
                        binaryNode("/", binaryNode("*", v, du), u))));
        }
    }

    throw new Error("Unsupported operation.");
}

/* ---------- 8. Tidying polynomial parts ---------- */

// Returns a Map (power of x -> coefficient), or null if the node is not a (Laurent) polynomial.
function polynomialFromNode(node) {

    if (node.type === "number") return new Map([[0, node.value]]);
    if (node.type === "variable") return new Map([[1, 1]]);
    if (node.type === "function") return null;

    if (node.type === "unary") {
        const polynomial = polynomialFromNode(node.argument);
        if (polynomial === null) return null;
        if (node.operator === "-") {
            for (const entry of polynomial) polynomial.set(entry[0], -entry[1]);
        }
        return polynomial;
    }

    const left = polynomialFromNode(node.left);
    const right = polynomialFromNode(node.right);

    if (left === null || right === null) return null;

    const op = node.operator;
    const result = new Map();

    if (op === "+" || op === "-") {
        for (const e of left) result.set(e[0], e[1]);
        const sign = op === "+" ? 1 : -1;
        for (const e of right) result.set(e[0], (result.get(e[0]) || 0) + sign * e[1]);
        return result;
    }

    if (op === "*") {
        for (const a of left) {
            for (const b of right) {
                result.set(a[0] + b[0], (result.get(a[0] + b[0]) || 0) + a[1] * b[1]);
            }
        }
        return result;
    }

    if (op === "/") {
        if (right.size !== 1) return null;
        const divisor = Array.from(right)[0];
        if (divisor[1] === 0) throw new Error("Division by zero.");
        for (const a of left) result.set(a[0] - divisor[0], a[1] / divisor[1]);
        return result;
    }

    if (op === "^") {

        if (right.size !== 1 || !right.has(0)) return null;

        const n = right.get(0);

        if (left.size === 1) {
            const term = Array.from(left)[0];
            const coefficient = Math.pow(term[1], n);
            if (!Number.isFinite(coefficient)) return null;
            result.set(term[0] * n, coefficient);
            return result;
        }

        // A power of a sum such as (3x + 2)^3 is kept factored.
        return null;
    }

    return null;
}

function xPower(power) {
    if (power === 1) return variableNode();
    if (power === 0.5) return functionNode("sqrt", variableNode());
    return binaryNode("^", variableNode(), numberNode(power));
}

function polynomialToNode(polynomial) {

    const terms = Array.from(polynomial.entries())
        .filter(function (t) { return Math.abs(t[1]) > 1e-12; })
        .sort(function (a, b) { return b[0] - a[0]; });

    if (terms.length === 0) return numberNode(0);

    let result = null;

    terms.forEach(function (t) {

        const power = t[0];
        const negative = t[1] < 0;
        const magnitude = Math.abs(t[1]);
        let term;

        if (power === 0) {
            term = numberNode(magnitude);
        } else if (power > 0) {
            term = magnitude === 1 ? xPower(power) : binaryNode("*", numberNode(magnitude), xPower(power));
        } else {
            const inverse = 1 / magnitude;
            if (magnitude < 1 && Math.abs(inverse - Math.round(inverse)) < 1e-9) {
                term = binaryNode("/", numberNode(1), binaryNode("*", numberNode(Math.round(inverse)), xPower(-power)));
            } else {
                term = binaryNode("/", numberNode(magnitude), xPower(-power));
            }
        }

        if (result === null) result = negative ? unaryNode("-", term) : term;
        else result = binaryNode(negative ? "-" : "+", result, term);
    });

    return result;
}

function simplifyPolynomial(node) {

    const polynomial = polynomialFromNode(node);

    if (polynomial !== null) return polynomialToNode(polynomial);

    if (node.type === "function") return functionNode(node.name, simplifyPolynomial(node.argument));
    if (node.type === "unary") return unaryNode(node.operator, simplifyPolynomial(node.argument));

    if (node.type === "binary") {

        // keep a denominator like (x + 2)^2 as it is instead of expanding it
        if (node.operator === "/" && node.right.type === "binary" && node.right.operator === "^") {
            return binaryNode("/", simplifyPolynomial(node.left), node.right);
        }

        return binaryNode(node.operator, simplifyPolynomial(node.left), simplifyPolynomial(node.right));
    }

    return node;
}

// Full clean-up used for every final answer.
function tidy(node) {
    let t = node;
    for (let i = 0; i < 3; i++) t = simplify(simplifyPolynomial(t));
    return t;
}

/* ---------- 9. Main differentiation function ---------- */

// Returns [{order, tree, steps}, ...] for the 1st up to the nth derivative.
function differentiateOrders(tree, order) {

    const out = [];
    let current = tree;

    for (let k = 1; k <= order; k++) {
        const steps = [];
        const derivative = tidy(differentiateNode(current, steps, 0));
        out.push({ order: k, tree: derivative, steps: steps });
        current = derivative;
    }

    return out;
}

function parseText(text) {
    const tokens = tokenize(text);
    if (tokens.length === 0) throw new Error("Please enter a function.");
    return parseExpression(tokens);
}

/* ---------- 10. Evaluating and numerical differentiation ---------- */

function evaluateNode(node, x) {

    if (node.type === "number") return node.value;
    if (node.type === "variable") return x;

    if (node.type === "unary") {
        const a = evaluateNode(node.argument, x);
        return node.operator === "-" ? -a : a;
    }

    if (node.type === "function") return FN[node.name].eval(evaluateNode(node.argument, x));

    const a = evaluateNode(node.left, x);
    const b = evaluateNode(node.right, x);

    switch (node.operator) {
        case "+": return a + b;
        case "-": return a - b;
        case "*": return a * b;
        case "/": return a / b;
        case "^": return Math.pow(a, b);
    }

    throw new Error("Cannot evaluate this expression.");
}

function evaluateAt(node, x) {
    const value = evaluateNode(node, x);
    if (!Number.isFinite(value)) {
        throw new Error("The expression is undefined at x = " + formatNumber(x) + ".");
    }
    return value;
}

// Reads a number such as 2, -1.5 or pi/2.
function parsePoint(text) {
    const tree = parseText(text);
    if (tree.type !== "number") throw new Error("Enter x as a number, for example 2, -1.5 or π/2.");
    return tree.value;
}

// Central difference: f'(a) is approximately (f(a + h) - f(a - h)) / (2h)
function numericalDerivative(tree, a) {
    const h = 1e-5 * Math.max(1, Math.abs(a));
    return { value: (evaluateAt(tree, a + h) - evaluateAt(tree, a - h)) / (2 * h), h: h };
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = {
        tokenize, parseText, parseExpression, differentiateNode, differentiateOrders, tidy,
        formatNode, formatNumber, evaluateNode, evaluateAt, numericalDerivative, parsePoint, normalizeInput
    };
}
