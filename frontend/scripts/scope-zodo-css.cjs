/*
 * One-off build helper: scopes the reference design CSS (zodo-reference-design.css)
 * under a single root class `.zodo-crm-v2` so it can never leak onto pages that
 * keep their existing design (login, public marketing, Dashboard, Lead Sources).
 *
 * - Uses postcss (already a transitive dependency) so @media/@supports/@keyframes
 *   are handled by a real parser, not regex.
 * - The reference file's global reset block (`*`, `html, body`, `a`, `ul`, `button`)
 *   is intentionally DROPPED: Tailwind's preflight already resets these globally,
 *   and re-applying them (even scoped) would outrank Tailwind utility classes and
 *   destroy spacing/borders across the redesigned pages.
 * - `html`/`body` typography+background is re-emitted as a single low-risk
 *   container rule on `.zodo-crm-v2` (inherited by children, does not beat utilities).
 * - Selectors inside @keyframes/@font-face/@property are left untouched.
 */
const fs = require("fs");
const path = require("path");
const postcss = require("postcss");

const ROOT = ".zodo-crm-v2";
const SRC = path.resolve(__dirname, "../src/styles/zodo-reference-design.css");
const OUT = path.resolve(__dirname, "../src/styles/zodo-reference-scoped.css");

// Top-level bare-element rules we drop (they are pure resets handled by Tailwind preflight).
const DROP_TOP_BARE = new Set(["*", "a", "ul", "button", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "figure", "img", "p"]);

/**
 * Prefix every selector in a comma-separated selector list with the root class.
 * Handles descendant/child/compound selectors by anchoring them under ROOT.
 */
function prefixSelector(sel) {
  const trimmed = sel.trim();
  if (!trimmed) return trimmed;

  // Split comma lists at top level (no commas inside :not()/attribute/parens here in practice,
  // but guard against functional pseudo-class commas).
  return splitSelectors(trimmed)
    .map((one) => prefixOne(one.trim()))
    .filter(Boolean)
    .join(",\n  ");
}

function splitSelectors(list) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of list) {
    if (ch === "(" || ch === "[" || ch === ":") depth += ch === ":" ? 0 : 1;
    else if (ch === ")" || ch === "]") depth -= 1;
    if (ch === "," && depth <= 0) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function prefixOne(sel) {
  if (!sel) return sel;

  // :root / html / body / html,body -> DROP entirely. Their layout declarations
  // (height:100%, overflow:auto, background) would create nested scroll containers
  // and shift layout when applied to the wrapper. Typography is provided by the
  // minimal base rule emitted below instead.
  if (/^(html\s*,\s*)?body$/.test(sel) || sel === "html" || sel === ":root" || sel === "html,body") {
    return null;
  }

  // Already references ROOT (idempotent) -> keep.
  if (sel === ROOT || sel.startsWith(ROOT + " ") || sel.startsWith(ROOT + ">") || sel.startsWith(ROOT + ".")) {
    return sel;
  }

  return `${ROOT} ${sel}`;
}

const root = postcss.parse(fs.readFileSync(SRC, "utf8"), { from: SRC });

root.walkRules((rule) => {
  const parentName = rule.parent && rule.parent.name;
  // Leave at-rule internals (keyframes 0%/from/to, font-face descriptors) untouched.
  if (parentName && /keyframes|font-face|property/i.test(parentName)) return;

  const selectors = splitSelectors(rule.selector);
  const isTopLevel = rule.parent === root;

  const mapped = selectors.map((raw) => {
    const s = raw.trim();
    // Drop pure global reset element rules at top level.
    if (isTopLevel && DROP_TOP_BARE.has(s)) return null;
    return prefixOne(s);
  });

  const kept = mapped.filter(Boolean);
  if (kept.length === 0) {
    rule.remove();
    return;
  }
  rule.selector = kept.join(", ");
});

// Emit header + a single safe base container rule, then the scoped tree.
const header =
  "/* AUTO-GENERATED — do not edit by hand.\n" +
  " * Source: zodo-reference-design.css scoped under `.zodo-crm-v2` by scripts/scope-zodo-css.cjs\n" +
  " * Only elements inside a `.zodo-crm-v2` root receive these styles. */\n";

const baseRule =
  ROOT +
  " {\n  font-family: 'Inter', ui-sans-serif, system-ui, sans-serif;\n  -webkit-font-smoothing: antialiased;\n  -moz-osx-font-smoothing: grayscale;\n  text-rendering: optimizeLegibility;\n}\n\n";

fs.writeFileSync(OUT, header + "\n" + baseRule + root.toString(), "utf8");

// quick stats
let ruleCount = 0;
postcss.parse(fs.readFileSync(OUT, "utf8")).walkRules(() => (ruleCount += 1));
console.log("Scoped CSS written to:", OUT);
console.log("Total rules in output:", ruleCount);
