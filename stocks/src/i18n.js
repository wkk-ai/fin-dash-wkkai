/* Languages of the stock screener. The text in the code is Portuguese (the source); T() and LZ() look it up in
   I18N (stocks/src/i18n-dict.js) for English and Spanish. A text with no entry stays in Portuguese. */
"use strict";
let LANG = "pt";
const LOCALES = { pt: "pt-BR", en: "en-US", es: "es-ES" };
const LOCALE = () => LOCALES[LANG];
/** Sets the language ("pt-BR", "en-US", "es-ES"); returns true when it changed. */
function setLang(l) {
  const next = String(l || "pt").slice(0, 2).toLowerCase(), was = LANG;
  LANG = LOCALES[next] ? next : "pt";
  return was !== LANG;
}
/** Translate now. {0}, {1}… in the text are replaced by args. */
function T(key, args) {
  const d = LANG === "pt" ? null : I18N[LANG];
  const s = (d && d[key]) ?? key;
  return args ? s.replace(/\{(\d+)\}/g, (_, i) => args[+i]) : s;
}
/** Translate later: for texts stored once in tables at load time. Reads as a string wherever it is used. */
class Lazy extends String {
  toString() { return T(String.prototype.toString.call(this)); }
  valueOf() { return this.toString(); }
  toJSON() { return this.toString(); }
}
const LZ = (key) => new Lazy(key);
const MONTHS = {
  pt: ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
};
/** Sector name as shown. The data keeps the original name (B3 in Portuguese, GICS in English); filters use that. */
const sn = (name) => { if (!name) return ""; const d = SECTORS[name]; return d && d[LANG] ? d[LANG] : name; };
/** The reason behind each signal comes written in Portuguese inside the daily data: same sentences, other language. */
function dt(text) {
  if (!text || LANG === "pt") return text || "";
  let out = String(text);
  for (const [re, to] of DETAILS[LANG]) out = out.replace(re, to);
  // Portuguese writes 23,3%; English writes 23.3%.
  if (LANG === "en") out = out.replace(/(\d),(\d)/g, "$1.$2");
  return out;
}
