// The colour tokens in src/styles/app.css, checked for contrast in both themes. A text colour that drops
// below WCAG AA on a surface it is used on fails here, before anyone has to squint at a screenshot.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Rgb = [number, number, number];

/** OKLCH (L 0..1, C, H degrees) to linear sRGB, by Björn Ottosson's OKLab matrices. */
function oklchToLinear(l: number, c: number, h: number): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

/** WCAG relative luminance; channels clamped to the sRGB gamut. */
function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((x) => Math.min(1, Math.max(0, x))) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(x: Rgb, y: Rgb): number {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The opaque `--name: oklch(L C H)` declarations of one rule. */
function tokens(css: string, selector: string): Map<string, Rgb> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no rule ${selector}`);
  const block = css.slice(start, css.indexOf("\n}", start));
  const out = new Map<string, Rgb>();
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/g)) {
    out.set(m[1]!, oklchToLinear(Number(m[2]), Number(m[3]), Number(m[4])));
  }
  return out;
}

const css = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
const themes = { light: tokens(css, ":root"), dark: tokens(css, '[data-theme="dark"]') };

/** [foreground, background, minimum ratio] */
const pairs: [string, string, number][] = [
  // text on every surface it sits on
  ...["sunken", "canvas", "surface", "raised", "wash"].flatMap((bg): [string, string, number][] => [
    ["ink", bg, 7],
    ["ink-2", bg, 4.5],
    ["ink-3", bg, 4.5],
    ["accent-text", bg, 4.5],
    ["ok", bg, 4.5],
    ["warn", bg, 4.5],
    ["bad", bg, 4.5],
    ["ember", bg, 4.5],
    ["tide", bg, 4.5],
  ]),
  // filled buttons
  ["accent-ink", "accent", 4.5],
  ["accent-ink", "accent-hover", 4.5],
  ["accent-ink", "bad-fill", 4.5],
  // tags and notices: the role colour on its own tint
  ["accent-text", "accent-soft", 4.5],
  ["ink", "accent-soft", 7],
  ["ok", "ok-soft", 4.5],
  ["warn", "warn-soft", 4.5],
  ["bad", "bad-soft", 4.5],
  ["ember", "ember-soft", 4.5],
  ["tide", "tide-soft", 4.5],
  // non-text: control borders and the focus ring (WCAG 1.4.11)
  ["line-strong", "surface", 3],
  ["line-strong", "sunken", 3],
  ["accent-text", "canvas", 3],
  ["ink-4", "surface", 3],
];

describe.each(Object.entries(themes))("%s theme", (_name, t) => {
  it("defines the same roles as the other theme", () => {
    expect([...t.keys()].sort()).toEqual([...themes.light.keys()].sort());
  });

  it.each(pairs)("%s on %s is at least %s:1", (fg, bg, min) => {
    const f = t.get(fg);
    const b = t.get(bg);
    expect(f, `--${fg}`).toBeDefined();
    expect(b, `--${bg}`).toBeDefined();
    expect(contrast(f!, b!)).toBeGreaterThanOrEqual(min);
  });

  it("keeps the two sides apart from each other and from the accent", () => {
    // Told apart by hue, and never by colour alone in the interface; this only guards against a later
    // edit making them the same colour.
    const [ember, tide, accent] = ["ember", "tide", "accent-text"].map((k) => t.get(k)!);
    const distance = (x: Rgb, y: Rgb) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
    expect(distance(ember!, tide!)).toBeGreaterThan(0.2);
    expect(distance(ember!, accent!)).toBeGreaterThan(0.2);
    expect(distance(tide!, accent!)).toBeGreaterThan(0.12);
  });
});
