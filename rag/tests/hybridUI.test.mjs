import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import postcss from 'postcss';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const css = postcss.parse(read('src/theme-hybrid.css'));
const light = {}, dark = {};
css.walkRules(rule => {
  const palette = rule.selector === ':root' ? light : rule.selector === "html[data-theme='dark']" ? dark : null;
  if (palette) rule.walkDecls(/^--/, d => { palette[d.prop] = d.value; });
});
const luminance = hex => {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const channels = hex.slice(1).match(/../g).map(x => parseInt(x, 16) / 255)
    .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
};
const ratio = (a, b) => {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
};
for (const [mode, palette] of Object.entries({ light, dark })) {
  test(mode + ': normal text, controls and status contrast', () => {
    const check = (a,b,min) => assert.ok(ratio(palette[a],palette[b]) >= min,
      `${mode} ${a} vs ${b}: ${ratio(palette[a],palette[b]).toFixed(2)} < ${min}`);
    for (const surface of ['--canvas','--surface','--surface-nav','--surface-raised','--surface-hover','--soft']) {
      check('--ink', surface, 4.5);
      check('--muted', surface, 4.5);
      check('--blue', surface, 4.5);
    }
    check('--control-line', '--surface-raised', 3);
    check('--on-primary', '--primary-start', 4.5);
    check('--on-primary', '--primary-end', 4.5);
    for (const status of ['success','warning','danger']) check('--'+status,'--'+status+'-bg',4.5);
  });
}
test('redesign loads after legacy CSS and covers all shared color tokens', () => {
  const main = read('src/main.tsx');
  assert.ok(main.indexOf("import './styles.css'") < main.indexOf("import './theme-hybrid.css'"));
  for (const name of Object.keys(dark)) assert.ok(name in light, name);
  const used = [...read('src/theme-hybrid.css').matchAll(/var\((--[\w-]+)/g)].map(m => m[1]);
  const declared = new Set();
  css.walkDecls(/^--/, d => declared.add(d.prop));
  for (const name of used) assert.ok(declared.has(name), name);
});
test('saved records and dashboard metadata use theme-aware separated rows', () => {
  const rules = {};
  css.walkRules(r => { rules[r.selector] = Object.fromEntries(r.nodes.filter(n => n.type === 'decl').map(d => [d.prop,d.value])); });
  assert.equal(rules['.saved-record'].background,'var(--surface-raised)');
  assert.equal(rules['.saved-record'].color,'var(--ink)');
  assert.equal(rules['.saved-record-copy small'].display,'block');
  assert.equal(rules['.activity-copy b,.activity-copy small'].display,'block');
  assert.equal(rules['.activity-copy small'].color,'var(--muted)');
  assert.match(read('src/pages/Tools.tsx'), /className="saved-record"[\s\S]*?className="saved-record-copy"/);
  assert.match(read('src/pages/Dashboard.tsx'), /className="activity-copy"/);
});
test('responsive and keyboard/reduced-motion styles are present', () => {
  const source = read('src/theme-hybrid.css');
  assert.match(source, /:focus-visible\s*\{/);
  assert.match(source, /prefers-reduced-motion:reduce/);
  assert.match(source, /max-width:800px/);
  assert.match(source, /max-width:560px/);
  assert.match(read('src/pages/Tools.tsx'), /aria-pressed=\{t\.difficulty === level\}/);
});

test('login branding is not rotated or squeezed, and input chrome is owned by its wrapper', () => {
  const rules = {};
  css.walkRules(r => { rules[r.selector] = Object.fromEntries(r.nodes.filter(n => n.type === 'decl').map(d => [d.prop,d.value])); });
  assert.equal(rules['.auth-book'].transform, 'none');
  assert.equal(rules['.auth-book'].width, 'min(260px,100%)');
  const input = rules['.auth-card .auth-form .field .input-wrap > input'];
  assert.equal(input.border, '0');
  assert.equal(input['min-height'], '0');
  assert.equal(input['box-shadow'], 'none');
  assert.equal(rules['.input-wrap:focus-within'].outline, '2px solid var(--accent-border)');
});
