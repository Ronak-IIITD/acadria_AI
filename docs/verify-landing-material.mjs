// Run against an isolated, already-open landing session; see LANDING_DESIGN.md.
import { execFileSync } from 'node:child_process';

const [browser, session] = process.argv.slice(2);
if (!browser || !session) throw new Error('Usage: node docs/verify-landing-material.mjs <agent-browser> <isolated-session>');
const run = (...args) => execFileSync(browser, ['--session', session, ...args], { encoding: 'utf8' }).trim();
const check = (source) => console.log(run('eval', `(() => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const css = (selector, pseudo) => getComputedStyle(document.querySelector(selector), pseudo);
  ${source}
  return "PASS";
})()`));
const settle = () => run('wait', '--fn', 'document.fonts.status === "loaded" && document.getAnimations().every(a => a.playState === "finished")');

for (const theme of ['light', 'dark']) {
  if (run('eval', 'document.documentElement.classList.contains("dark")') !== String(theme === 'dark')) {
    run('find', 'role', 'button', 'click', '--name', `Switch to ${theme} mode`);
  }
  run('set', 'viewport', '1440', '900');
  run('set', 'media', theme);
  run('eval', 'window.scrollTo({top:0,behavior:"instant"})');
  settle();
  check(`
    assert(css(".landing-header", "::after").content !== "none", "reflective rim missing");
    assert(css(".landing-header").backdropFilter.includes("blur(12px)"), "bounded navbar filter missing");
    assert(css(".landing-glass-action").backdropFilter.includes("blur(8px)"), "lighter CTA filter missing");
    assert(css(".landing-proof").backdropFilter === "none", "do not filter the whole preview");
    assert(css(".landing-preview-chrome", "::before").backdropFilter.includes("blur(10px)"), "chrome filter missing");
    assert(!css(".landing-preview-workspace").backgroundColor.startsWith("rgba"), "workspace must remain opaque");
    assert(!css(".landing-cta").backgroundColor.startsWith("rgba"), "primary CTA must remain solid");
    assert(css(".landing-header", "::after").transitionProperty === "opacity", "do not animate the filter");
  `);
  run('eval', 'document.querySelector(".landing-hero-actions .landing-cta").focus()');
  run('press', 'Tab');
  settle();
  check(`
    assert(document.activeElement.matches(".landing-glass-action:focus-visible"), "secondary action lost keyboard focus");
    assert(css(".landing-glass-action","::before").opacity === "1", "focus highlight missing");
    assert(css(".landing-glass-action").boxShadow.includes("8px"), "focus ring needs an opaque backing over artwork");
  `);
  run('eval', 'document.activeElement.blur()');
  run('eval', `for (const sheet of document.styleSheets) {
    for (let i=sheet.cssRules.length-1;i>=0;i--) {
      const rule=sheet.cssRules[i];
      if (rule instanceof CSSSupportsRule && rule.conditionText.includes("mask-composite")) sheet.deleteRule(i);
    }
  }`);
  check('assert(css(".landing-header","::after").content === "none", "no-mask fallback must omit the masked reflection");');
  run('set', 'media', theme, 'reduced-motion');
  settle();
  check(`
    for (const [selector, pseudo] of [[".landing-header"], [".landing-glass-action"], [".landing-preview-chrome","::before"]]) {
      assert(css(selector,pseudo).backdropFilter === "none", "reduced motion must disable glass processing");
      assert(!css(selector,pseudo).backgroundColor.startsWith("rgba"), "reduced motion needs an opaque fallback");
    }
    assert(parseFloat(css(".landing-header","::after").transitionDuration) <= .001, "reduced motion must settle immediately");
  `);
  run('set', 'media', theme);
  // Remove the real enhancement rules, not just the filter: exercise the no-support defaults.
  run('eval', `for (const sheet of document.styleSheets) {
    for (let i=sheet.cssRules.length-1;i>=0;i--) {
      const rule=sheet.cssRules[i];
      if (rule instanceof CSSSupportsRule && rule.conditionText.includes("backdrop-filter")) sheet.deleteRule(i);
    }
  }`);
  settle();
  check(`
    for (const [selector,pseudo] of [[".landing-header"], [".landing-glass-action"], [".landing-proof"], [".landing-preview-chrome","::before"]]) {
      assert(css(selector,pseudo).backdropFilter === "none", "unsupported glass must have no filter");
      assert(!css(selector,pseudo).backgroundColor.startsWith("rgba"), "unsupported glass needs an opaque fallback");
    }
  `);
  run('reload');
  run('wait', '--text', 'For the endlessly');
  settle();
  console.log(theme + ': supported / reduced motion / removed-support rules passed');
}
