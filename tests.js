/* DiffCalc self-test. Run with:  node tests.js
   Every symbolic derivative is compared with a numerical estimate at several points. */
const E = require("./engine.js");

const cases = [
    "5", "x", "x²", "x^3", "x² + 3x + 5", "2x³ − 4x + 1", "−x²", "x^(−2)", "1/x", "3/x²",
    "x²/x", "x³/x³", "√x", "√(x²+1)", "x^(1/2)", "x·(x+2)", "(x+1)(x+2)", "(x²+1)/(x+2)",
    "x/(x+1)", "(3x+2)⁴", "sin(x)", "sin(3x+2)", "cos(x²)", "tan(x)", "tan(x)/x", "sin²(x)",
    "sin(x)^2", "sinx", "xcos(x)", "3xsin(x)", "x·sin(x)·cos(x)", "ln(x)", "ln(x²+1)", "ln(3x)",
    "log(x)", "exp(3x)", "eˣ", "e^(2x)", "x·eˣ", "2^x", "2ˣ", "x^x", "x^(x+1)", "(x²+1)^x",
    "sec(x)", "csc(x)", "cot(x)", "arcsin(x/2)", "arccos(x/2)", "arctan(x)", "sinh(x)", "cosh(2x)",
    "tanh(x)", "|x²−1|", "sin(x)/x", "ln(sin(x)+2)", "e^(sin(x))", "(x+1)^(1/3)", "πx²", "2πx"
];

const points = [0.3, 0.7, 1.2, 1.9, 2.6];
let failures = 0;

function check(text, order) {
    const tree = E.parseText(text);
    const results = E.differentiateOrders(tree, order);
    let base = tree;
    for (let k = 0; k < order; k++) {
        const target = results[k].tree;
        let tested = 0;
        for (const a of points) {
            let numeric, exact;
            try {
                numeric = E.numericalDerivative(base, a).value;
                exact = E.evaluateAt(target, a);
            } catch (e) { continue; }
            tested++;
            const tolerance = 1e-4 * Math.max(1, Math.abs(exact)) * (k + 1) * (k + 1) * 10;
            if (!(Math.abs(numeric - exact) <= tolerance)) {
                failures++;
                console.log("FAIL", text, "order", k + 1, "x =", a, "exact", exact, "numeric", numeric);
                break;
            }
        }
        if (tested === 0 && k === 0) console.log("(no valid test points)", text);
        base = target;
    }
    return E.formatNode(results[0].tree);
}

cases.forEach(function (text) {
    try {
        console.log(text.padEnd(18), "→", check(text, 2));
    } catch (e) {
        failures++;
        console.log("ERROR", text, "-", e.message);
    }
});

// Inputs that must be rejected with a clear message
["sin 2x", "sin^2(x)", "sin^(-1)(x)", "y^2", "x +", "(x+1", "foo(x)", "2x$"].forEach(function (text) {
    try { E.parseText(text); failures++; console.log("SHOULD FAIL:", text); }
    catch (e) { console.log("rejected".padEnd(18), text.padEnd(12), "-", e.message); }
});

console.log(failures === 0 ? "\nAll tests passed." : "\n" + failures + " problem(s).");
process.exit(failures === 0 ? 0 : 1);
