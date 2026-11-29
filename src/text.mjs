// Text helpers: normalising values, turning HTML into visible text, finding the sentence around a match.

export const NORMALISERS = {
  // Trim, collapse runs of spaces, ignore upper and lower case. Curly quotes count as straight ones,
  // and accents are compared in one fixed form, so "café" typed two ways is the same word.
  text: (s) =>
    s.normalize("NFC").replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, '"')
      .trim().replace(/\s+/g, " ").toLowerCase(),
  // A plain number: "$1,250.00" and "1250" are equal, so are ".5" and "0.5". A comma counts as a thousands
  // separator only when exactly three digits follow it, so "12,00" is left alone and stays different from 1200.
  // Anything that is not a plain number (such as "18k" or "1.200,00") is compared as written.
  number: (s) => {
    let t = s.trim().replace(/^[\s$€£¥+]+/, "").replace(/[,.]+$/, "");
    t = t.replace(/(?<=\d)[,_\s\u00a0\u202f](?=\d{3}(?!\d))/g, "");
    const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(t);
    if (!m || (m[2] === "" && !m[3])) return t;
    const whole = m[2].replace(/^0+(?=\d)/, "") || "0";
    const frac = (m[3] || "").replace(/0+$/, "");
    const out = whole + (frac ? "." + frac : "");
    return out === "0" ? out : m[1] + out;
  },
  // Keep only the digits: "(415) 555-0134" and "415.555.0134" are the same number.
  // An 11-digit number that starts with 1 (the US country code) equals its 10-digit form.
  digits: (s) => {
    const d = s.replace(/\D/g, "");
    return d.length === 11 && d[0] === "1" ? d.slice(1) : d;
  },
};

const ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—",
  hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", copy: "©",
  reg: "®", trade: "™", euro: "€", pound: "£", yen: "¥", cent: "¢",
  times: "×", middot: "·", bull: "•", dollar: "$", percnt: "%", plus: "+", comma: ",",
  period: ".", colon: ":", lpar: "(", rpar: ")", hyphen: "-", ensp: " ", emsp: " ", thinsp: " ",
};
// The Latin-1 names, in code point order from 160 (U+00A0) to 255.
const LATIN1 = ("nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot " +
  "cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute " +
  "Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde " +
  "auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave " +
  "uacute ucirc uuml yacute thorn yuml").split(" ");
LATIN1.forEach((name, i) => { ENTITIES[name] = String.fromCharCode(160 + i); });
ENTITIES.nbsp = " "; // a plain space, so patterns that say "a space" still match
// Browsers also decode these without the closing semicolon ("&nbsp", "&eacute").
const LEGACY = [...LATIN1, "amp", "lt", "gt", "quot"].sort((a, b) => b.length - a.length);
const ENTITY = new RegExp(`&(?:(#[xX][0-9a-fA-F]+|#\\d+);?|([a-zA-Z][a-zA-Z0-9]*);|(${LEGACY.join("|")}))`, "g");

function decodeEntities(text) {
  return text.replace(ENTITY, (whole, num, named, legacy) => {
    if (num) {
      const code = num[1] === "x" || num[1] === "X" ? parseInt(num.slice(2), 16) : parseInt(num.slice(1), 10);
      if (!Number.isFinite(code) || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole;
      // Whitespace and control characters become a plain space so line numbers never move.
      if (code < 32 || code === 160 || code === 0x202f || code === 0x2009) return " ";
      return String.fromCodePoint(code);
    }
    const name = named || legacy;
    return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : whole;
  });
}

// Tags that end a sentence. Every other tag, including custom elements and old ones like <font>, is inline.
const BLOCK = new Set(["address", "article", "aside", "blockquote", "body", "br", "caption", "center", "dd", "details", "dialog", "div", "dl", "dt",
  "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "head", "header", "hgroup", "hr", "html", "iframe", "legend",
  "li", "main", "menu", "nav", "noscript", "ol", "optgroup", "option", "p", "pre", "section", "select", "summary", "table", "tbody", "td", "textarea",
  "tfoot", "th", "thead", "title", "tr", "ul"]);
// The caps keep a page full of unfinished "<a " from costing quadratic time.
const ATTRS = `(?:"[^"]{0,2000}"|'[^']{0,2000}'|[^'">]){0,2000}`;
// Order matters: comments, then script/style/template blocks, then other markup, then ordinary tags.
const MARKUP = new RegExp(
  `<!--[\\s\\S]*?(?:-->|$)` +
    `|<(script|style|template)(?=[\\s/>])${ATTRS}>[\\s\\S]*?(?:<\\/\\1\\s*>|$)` +
    `|<[!?][^>]{0,2000}>` +
    `|<\\/?([a-zA-Z][^\\s>\\/]{0,100})(?![^\\s>\\/])${ATTRS}>`,
  "gi"
);

// Reduce HTML to the text a visitor reads. Removed parts keep their newlines,
// so a line number in the result is the line number in the original file.
export function htmlToText(html) {
  const stripped = html.replace(MARKUP, (whole, block, tag) => {
    const newlines = whole.replace(/[^\n]/g, "");
    if (!block && tag && !BLOCK.has(tag.toLowerCase())) return newlines;
    // A block tag ends the sentence: U+2029 is a paragraph break that /\s/ still counts as space.
    return "\u2029" + newlines;
  });
  return decodeEntities(stripped);
}

// Template files (Liquid, Jinja, Twig, Nunjucks) shown as a visitor reads them: comments and logic tags
// are dropped, then the HTML around them is reduced. Removed parts keep their newlines.
const blank = (m) => m.replace(/[^\n]/g, "");
export function templateToText(src) {
  const t = src
    .replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?(?:\{%-?\s*endcomment\s*-?%\}|$)/g, blank)
    .replace(/\{%-?\s*(javascript|stylesheet|style)\s*-?%\}[\s\S]*?(?:\{%-?\s*end\1\s*-?%\}|$)/g, blank)
    .replace(/\{#[\s\S]{0,20000}?#\}/g, blank)
    .replace(/\{%[\s\S]{0,20000}?%\}/g, blank);
  return htmlToText(t);
}

// Markdown shown as a reader sees it: inline HTML, emphasis marks, backticks and backslash escapes are gone.
// Only characters other than newlines are removed, so line numbers stay right.
export function markdownToText(md) {
  const t = htmlToText(md.replace(/<((?:https?:\/\/|mailto:)[^>\s]+|[^\s<>@]+@[^\s<>]+)>/gi, "$1"))
    .replace(/\\([!-\/:-@\[-`{-~])/g, "$1")
    .replace(/`+/g, "")
    .replace(/~~/g, "")
    .replace(/(^[ \t]*\*(?=[ \t]))|\*+/gm, (m, bullet) => (bullet ? m : ""))
    .replace(/(?<!\w)_+(?=\S)|(?<=\S)_+(?!\w)/g, "");
  return t;
}

// Remove terminal escape sequences and other control characters (tabs and newlines stay).
export function stripControls(text) {
  return text
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g, "")
    .replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "")
    .replace(/\x1b[@-Z\\-_]?/g, "")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, "");
}

export function looksLikeHtml(text) {
  return /<!doctype html|<html[\s>]|<body[\s>]|<head[\s>]/i.test(text.slice(0, 2000));
}

// Where a sentence ends: punctuation, a blank line, a block tag, or a Markdown heading or list item.
const MARK = String.raw`\n(?=[ \t]*(?:#{1,6}\s|[-*+>]\s|\d+[.)]\s|\|))`;
const BREAK_LEFT = new RegExp(String.raw`[.!?]["')\]]*\s|\n\s*\n|\u2029|${MARK}|^[ \t]*#{1,6}[^\n]*\n`, "gm");
const BREAK_RIGHT = new RegExp(String.raw`[.!?]["')\]]*(?=\s|$)|\n\s*\n|\u2029|${MARK}`, "m");

// The sentence (or at most about 160 characters each side) around a match, on one line.
export function sentenceAround(text, start, end, reach = 160) {
  const from = Math.max(0, start - reach);
  const left = text.slice(from, start);
  let cut = 0;
  for (const m of left.matchAll(BREAK_LEFT)) cut = m.index + m[0].length;
  const clippedLeft = cut === 0 && from > 0;
  const rightText = text.slice(end, end + reach);
  const stop = BREAK_RIGHT.exec(rightText);
  const clippedRight = !stop && end + reach < text.length;
  const right = stop ? rightText.slice(0, stop.index + (/^[.!?]/.test(stop[0]) ? stop[0].length : 0)) : rightText;
  const sentence = (left.slice(cut) + text.slice(start, end) + right).replace(/\s+/g, " ").trim();
  return (clippedLeft ? "…" : "") + sentence + (clippedRight ? "…" : "");
}

// Returns a function from a character index to its line number. The newline positions are found once.
export function lineFinder(text) {
  let newlines = null;
  return (index) => {
    if (!newlines) {
      newlines = [];
      for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) newlines.push(i);
    }
    let lo = 0, hi = newlines.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (newlines[mid] < index) lo = mid + 1; else hi = mid;
    }
    return lo + 1;
  };
}

export const lineAt = (text, index) => lineFinder(text)(index);
