import katex from 'katex';
import texmath from 'markdown-it-texmath';

const mathAttribute = 'data-md-math-id';
const mathOptions = {
  throwOnError: false,
  strict: 'ignore',
  trust: false,
  maxExpand: 500,
  maxSize: 50,
  output: 'htmlAndMathml'
};

const singleDollar = /\$((?:\\[^\r\n]|[^$\\\r\n])+)\$/y;
const currencyProse = /^\d+(?:[.,]\d+)*(?:[ \t]+\p{L}|[,.!?;:，。！？；：、](?!\d))/u;
const endOfLine = /[ \t]*(?=\n|$)/y;

function matchSingleDollar(source, start, limit) {
  if (source[start + 1] === '$') return null;
  singleDollar.lastIndex = start;
  const match = singleDollar.exec(source);
  if (!match || singleDollar.lastIndex > limit || /^\s|\s$/.test(match[1])) return null;
  return texmath.$_post(source, false, singleDollar.lastIndex - 1) ? match : null;
}

function parseSingleDollar(state, silent) {
  const { src, pos, posMax } = state;
  if (src[pos] !== '$' || !texmath.$_pre(src, false, pos)) return false;
  const match = matchSingleDollar(src, pos, posMax);
  if (!match) return false;
  const end = pos + match[0].length;
  // A price followed by prose must not consume a later formula's opening dollar.
  if (currencyProse.test(match[1]) && matchSingleDollar(src, end - 1, posMax)) return false;
  if (!silent) {
    const token = state.push('math_inline', 'math', 0);
    token.content = match[1];
    token.markup = '$';
  }
  state.pos = end;
  return true;
}

function atEndOfLine(source, _outerSpace, end) {
  endOfLine.lastIndex = end + 1;
  return endOfLine.test(source);
}

function originalFormula(token) {
  const opening = token.block ? token.tag : token.markup;
  const closing = opening === '\\(' ? '\\)' : opening === '\\[' ? '\\]' : opening;
  const number = token.type === 'math_block_eqno' && token.info ? ` (${token.info})` : '';
  return `${opening}${token.content}${closing}${number}`;
}

export function createMathContext() {
  const random = new Uint32Array(4);
  globalThis.crypto.getRandomValues(random);
  const nonce = Array.from(random, value => value.toString(16).padStart(8, '0')).join('');
  return { nonce, entries: new Map() };
}

export function installMath(md) {
  const delimiters = texmath.mergeDelimiters(['brackets', 'dollars']);
  for (const rule of delimiters.inline) {
    const parse = rule.tag === '$' ? parseSingleDollar : texmath.inline(rule);
    md.inline.ruler.before('escape', rule.name, parse);
  }
  for (const rule of delimiters.block) {
    // A block rule advances past its closing line, including any trailing text.
    const parse = texmath.block({ ...rule, post: atEndOfLine });
    md.block.ruler.before('fence', rule.name, parse);
  }

  const names = [...texmath.inlineRuleNames, ...texmath.blockRuleNames];
  for (const name of names) {
    md.renderer.rules[name] = (tokens, index, _options, env) => {
      const token = tokens[index];
      const context = env.mathContext;
      if (!context) return md.utils.escapeHtml(originalFormula(token));
      const id = `${context.nonce}-${context.entries.size}`;
      const display = token.block || token.type === 'math_inline_double';
      context.entries.set(id, {
        source: originalFormula(token),
        tex: token.content,
        display,
        number: token.type === 'math_block_eqno' ? token.info : ''
      });
      const line = token.block && token.map ? ` data-line="${token.map[0]}"` : '';
      const tag = token.block ? 'div' : 'span';
      const css = display ? ' class="md-math-display"' : ' class="md-math-inline"';
      return `<${tag}${css}${line} ${mathAttribute}="${id}"></${tag}>${token.block ? '\n' : ''}`;
    };
  }
}

export function hydrateMath(fragment, context, purifier) {
  fragment.querySelectorAll(`[${mathAttribute}]`).forEach(element => {
    const id = element.getAttribute(mathAttribute);
    const formula = context.entries.get(id);
    element.removeAttribute(mathAttribute);
    if (!formula) return;
    if (element.closest('code, pre')) {
      element.replaceWith(document.createTextNode(formula.source));
      return;
    }

    try {
      const html = katex.renderToString(formula.tex, { ...mathOptions, displayMode: formula.display });
      element.appendChild(purifier.sanitize(html, { RETURN_DOM_FRAGMENT: true }));
      element.setAttribute('role', 'math');
      element.setAttribute('aria-label', formula.tex);
      if (formula.number) {
        const number = document.createElement('span');
        number.className = 'md-math-number';
        number.textContent = `(${formula.number})`;
        element.appendChild(number);
      }
    } catch (_) {
      element.classList.add('md-math-error');
      element.textContent = formula.source;
    }
  });
}
