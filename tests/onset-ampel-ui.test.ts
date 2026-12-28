import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

function rule(selector: string, stylesheet = css): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = stylesheet.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `missing CSS rule for ${selector}`);
  return match[1];
}

function colorToken(theme: string, token: string): string {
  const match = theme.match(new RegExp(`--${token}:\\s*(#[\\da-fA-F]{6})`));
  assert.ok(match, `missing --${token} color token`);
  return match[1];
}

function luminance(hex: string): number {
  const channels = hex.slice(1).match(/.{2}/g)?.map((channel) => parseInt(channel, 16) / 255);
  assert.ok(channels?.length === 3, `invalid RGB color ${hex}`);
  const [r, g, b] = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(foreground: string, background: string): number {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

test("Onset lamp labels retain full-opacity theme text colors in every state", () => {
  const inactive = rule(".onset-traffic-light-step");
  const active = rule('.onset-traffic-light-step[aria-current="true"]');

  assert.match(inactive, /color:\s*var\(--muted\)/);
  assert.doesNotMatch(inactive, /opacity\s*:/);
  assert.match(active, /color:\s*var\(--text\)/);
  assert.match(active, /opacity:\s*1/);
});

test("Onset active and inactive labels meet WCAG AA in both existing themes", () => {
  const themes = [
    [":root", rule(":root")],
    ['html[data-night="true"]', rule('html[data-night="true"]')],
  ] as const;

  for (const [name, theme] of themes) {
    const background = colorToken(theme, "panel");
    for (const token of ["muted", "text"]) {
      const ratio = contrastRatio(colorToken(theme, token), background);
      assert.ok(ratio >= 4.5, `${name} --${token} contrast ${ratio.toFixed(2)}:1`);
    }
  }
});

test("Onset lamp labels wrap only at word boundaries and stack on narrow screens", () => {
  const lamp = rule(".onset-traffic-light-step");
  const mobile = css.match(/@media\s*\(max-width:\s*480px\)\s*\{([^}]*)\}/);

  assert.match(lamp, /overflow-wrap:\s*normal/);
  assert.match(lamp, /word-break:\s*normal/);
  assert.match(lamp, /hyphens:\s*none/);
  assert.ok(mobile, "missing narrow-screen Onset layout rule");
  assert.match(mobile[1], /\.onset-traffic-light\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});
