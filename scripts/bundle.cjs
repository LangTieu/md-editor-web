'use strict';
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const project = path.resolve(__dirname, '..');
const katexDist = path.dirname(require.resolve('katex/dist/katex.min.css'));
function inlineKatexFonts() {
  const css = fs.readFileSync(path.join(katexDist, 'katex.min.css'), 'utf8');
  let count = 0;
  const result = css.replace(/@font-face\s*\{([^}]*)\}/g, (rule, body) => {
    const match = body.match(/\bsrc:\s*url\((fonts\/KaTeX_[A-Za-z0-9_-]+\.woff2)\)/);
    if (!match) throw new Error('Unexpected KaTeX font-face declaration');
    const file = path.resolve(katexDist, match[1]);
    if (path.dirname(file) !== path.join(katexDist, 'fonts')) throw new Error('Invalid KaTeX font path');
    count++;
    return `@font-face{${body.replace(/\bsrc:[^;}]*/, `src:url(data:font/woff2;base64,${fs.readFileSync(file).toString('base64')}) format("woff2")`)}}`;
  });
  if (!count || /url\(fonts\//.test(result)) throw new Error('KaTeX fonts were not fully embedded');
  return result;
}
const katexCss = { name: 'inline-katex-css', setup(build) {
  build.onResolve({ filter: /^virtual:katex-css$/ }, () => ({ path: 'katex-css', namespace: 'inline-katex' }));
  build.onLoad({ filter: /.*/, namespace: 'inline-katex' }, () => ({ contents: `export default ${JSON.stringify(inlineKatexFonts())};`, loader: 'js' }));
}};
(async () => {
  fs.mkdirSync(path.join(project, 'web/dist'), { recursive: true });
  const result = await esbuild.build({ entryPoints: [path.join(project, 'web/src/renderer.js')], outfile: path.join(project, 'web/dist/renderer.js'), bundle: true, minify: true, loader: { '.css': 'text', '.json': 'json' }, plugins: [katexCss], define: {
    'process.env.GOOGLE_CLIENT_ID': JSON.stringify(process.env.GOOGLE_CLIENT_ID || ''),
    'process.env.PICKER_API_KEY': JSON.stringify(process.env.PICKER_API_KEY || ''),
    'process.env.APP_ID': JSON.stringify(process.env.APP_ID || '')
  }, metafile: true });
  const outputs = Object.keys(result.metafile.outputs);
  const output = outputs.find(f => f.endsWith('/web/dist/renderer.js'));
  const hash = require('node:crypto').createHash('sha256').update(fs.readFileSync(output)).digest('hex').slice(0, 12);
  const hashed = path.join(project, 'web/dist', `renderer.${hash}.js`);
  fs.renameSync(output, hashed);
  const html = fs.readFileSync(path.join(project, 'web/index.html'), 'utf8').replace(/<script[^>]*src="dist\/renderer[^"]+"[^>]*><\/script>/g, '').replace('</body>', `  <script src="dist/${path.basename(hashed)}"></script>\n</body>`);
  fs.writeFileSync(path.join(project, 'web/index.html'), html);
  for (const f of fs.readdirSync(path.join(project, 'web/dist'))) if (f !== path.basename(hashed)) fs.rmSync(path.join(project, 'web/dist', f), { recursive: true, force: true });
})().catch(error => { console.error(error); process.exitCode = 1; });
