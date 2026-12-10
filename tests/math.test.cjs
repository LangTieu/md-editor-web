'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');
const MarkdownIt = require('markdown-it');
const createDOMPurify = require('dompurify');
const { JSDOM } = require('jsdom');

const project = path.resolve(__dirname, '..');
const entry = path.join(project, 'web', 'src', 'math.js');
const compiled = esbuild.buildSync({
  entryPoints: [entry],
  bundle: true,
  packages: 'external',
  platform: 'node',
  format: 'cjs',
  write: false
}).outputFiles[0].text;
const loaded = new Module(entry, module);
loaded.filename = entry;
loaded.paths = Module._nodeModulePaths(path.dirname(entry));
loaded._compile(compiled, entry);
const { createMathContext, hydrateMath, installMath } = loaded.exports;

const window = new JSDOM('', { url: 'https://md-editor.local/' }).window;
globalThis.document = window.document;
const purifier = createDOMPurify(window);
const md = new MarkdownIt({ html: true, linkify: true });
installMath(md);

function render(source) {
  const mathContext = createMathContext();
  const fragment = purifier.sanitize(md.render(source, { mathContext }), {
    ADD_ATTR: ['data-line', 'target'],
    RETURN_DOM_FRAGMENT: true
  });
  hydrateMath(fragment, mathContext, purifier);
  const root = window.document.createElement('div');
  root.appendChild(fragment);
  return root;
}

test('renders a fraction, a summation, and subscripts in a table', () => {
  const source = String.raw`加权平均

\[
\bar{x}=\frac{\sum_{i=1}^{n}w_i x_i}{\sum_{i=1}^{n}w_i}
\]

| 符号 | 含义 |
| --- | --- |
| \(x_i\) | 样本的权重 \(w_i\) |
| \(n\) | 样本数量 |

\(\max(0,\text{组均值}-z_{ij})\)`;
  const root = render(source);
  assert.equal(root.querySelectorAll('.md-math-display .katex').length, 1);
  assert.equal(root.querySelectorAll('table .md-math-inline .katex').length, 3);
  assert.equal(root.querySelectorAll('.md-math-inline .katex').length, 4);
  assert.match(root.textContent, /组均值/);
  assert.ok(root.querySelector('.md-math-display[data-line]'));
});

test('supports bracket and dollar inline and block delimiters', () => {
  const source = String.raw`Inline \(x_i^2\) and $y_j^3$.

\[
\frac{1}{2}
\]

$$
\sum_{i=1}^{n} i
$$`;
  const root = render(source);
  assert.equal(root.querySelectorAll('.md-math-inline .katex').length, 2);
  assert.equal(root.querySelectorAll('.md-math-display .katex').length, 2);
});

test('renders a numbered display formula without losing its number', () => {
  const root = render(String.raw`\[
x_1^2
\] (9-6)`);
  assert.equal(root.querySelectorAll('.md-math-display .katex').length, 1);
  assert.equal(root.querySelector('.md-math-number').textContent, '(9-6)');
});

test('leaves code, escaped delimiters and ordinary prices as text', () => {
  const source = [
    '`\\(a_i\\)`', '',
    '```md', '\\[b_i^2\\]', '```', '',
    '<code>\\(c_i\\)</code>', '',
    '<pre>\\(d_i\\)</pre>', '',
    String.raw`Escaped \\(e_i\\) and \$x_i\$.`, '',
    'Prices are $5 and $10.'
  ].join('\n');
  const root = render(source);
  assert.equal(root.querySelectorAll('.katex').length, 0);
  assert.match(root.textContent, /\\\(a_i\\\)/);
  assert.match(root.textContent, /\\\(c_i\\\)/);
  assert.match(root.textContent, /\$5 and \$10/);
});

test('preserves dollar amounts before a real inline formula in the example document', () => {
  const source = fs.readFileSync(path.join(__dirname, 'fixtures', '公式 测试.md'), 'utf8');
  const root = render(source);
  assert.equal(root.querySelectorAll('.md-math-inline .katex').length, 11);
  assert.equal(root.querySelectorAll('.md-math-display .katex').length, 2);
  assert.match(root.textContent, /\$5 和 \$10 不是公式/);
  assert.ok(root.querySelector('.md-math-inline[aria-label="x^2+y_i"] .katex'));
});

test('accepts numeric formulas and escaped dollar signs inside inline math', () => {
  const root = render(String.raw`$2$ and $2 x$ and $x+\$y$`);
  const examples = [...root.querySelectorAll('.md-math-inline')];
  assert.deepEqual(examples.map(node => node.getAttribute('aria-label')), ['2', '2 x', String.raw`x+\$y`]);
});

test('preserves text on the same line after a display delimiter', () => {
  const root = render(String.raw`$$x^2$$ with prose

\[x^2\] another line`);
  assert.ok(root.querySelector('.md-math-display .katex'));
  assert.match(root.textContent, /with prose/);
  assert.match(root.textContent, /another line/);
});

test('rejects unsafe TeX commands and untrusted HTML scripts', () => {
  const source = String.raw`\(\href{javascript:alert(1)}{bad}\)

<script>globalThis.stolen = true</script>

<span data-md-math-id="forged">safe text</span>`;
  const root = render(source);
  assert.equal(root.querySelector('script'), null);
  assert.equal(root.querySelector('a[href^="javascript:"]'), null);
  assert.equal(root.querySelector('[data-md-math-id]'), null);
  assert.match(root.textContent, /safe text/);
});

test('keeps malformed math visible without breaking surrounding content', () => {
  const root = render(String.raw`Before \(\notARealCommand{x}\) after.`);
  assert.ok(root.querySelector('.katex'));
  assert.match(root.textContent, /notARealCommand/);
  assert.match(root.textContent, /Before/);
  assert.match(root.textContent, /after/);
});
