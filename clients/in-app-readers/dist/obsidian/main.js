// Built from clients/in-app-readers/src by build.mjs. Parts are MIT: see LICENSE-THIRD-PARTY.
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/obsidian/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => CalliopePlugin
});
module.exports = __toCommonJS(main_exports);
var import_view2 = require("@codemirror/view");
var import_obsidian = require("obsidian");
var import_node_http = require("node:http");

// src/core/proxy.ts
var DEFAULT_PORT = 47815;
async function askJson(ask, method, path, body, signal) {
  const answer2 = await ask(method, path, body, signal);
  if (answer2.status !== 200) throw new Error(refusal(answer2));
  return JSON.parse(new TextDecoder().decode(answer2.bytes));
}
function refusal(answer2) {
  try {
    const { error } = JSON.parse(new TextDecoder().decode(answer2.bytes));
    return error.message;
  } catch {
    return `Calliope answered ${answer2.status}`;
  }
}
async function link(host, signal) {
  const query = new URLSearchParams({ app: host.app, client: host.client });
  let wait = 1e3;
  while (!signal.aborted) {
    try {
      const command = await askJson(
        host.ask,
        "GET",
        `/integrations/next?${query}`,
        void 0,
        signal
      );
      wait = 1e3;
      if (command.command === "stop") host.stop();
      else if (command.command === "speak") void answer(host, command.id).catch(() => void 0);
    } catch {
      if (signal.aborted) return;
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, 15e3);
    }
  }
}
async function answer(host, id) {
  const begin = await host.prepare().catch(() => null);
  const { go } = await askJson(
    host.ask,
    "POST",
    "/integrations/answer",
    { id, client: host.client, taken: begin !== null }
  );
  if (go) begin?.();
}

// src/vendor/language.ts
var SCRIPTS = [
  { letters: /\p{Script=Latin}/gu, resolve: (text) => scored(text, LATIN) },
  { letters: /\p{Script=Cyrillic}/gu, resolve: cyrillic },
  { letters: /\p{Script=Arabic}/gu, resolve: arabic },
  { letters: /\p{Script=Devanagari}/gu, resolve: (text) => scored(text, DEVANAGARI) ?? "hi" },
  { letters: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu, resolve: (text) => /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? "ja" : "zh" },
  { letters: /\p{Script=Hangul}/gu, resolve: () => "ko" },
  { letters: /\p{Script=Greek}/gu, resolve: () => "el" },
  { letters: /\p{Script=Hebrew}/gu, resolve: () => "he" },
  { letters: /\p{Script=Bengali}/gu, resolve: () => "bn" },
  { letters: /\p{Script=Gujarati}/gu, resolve: () => "gu" },
  { letters: /\p{Script=Tamil}/gu, resolve: () => "ta" },
  { letters: /\p{Script=Telugu}/gu, resolve: () => "te" },
  { letters: /\p{Script=Thai}/gu, resolve: () => "th" },
  { letters: /\p{Script=Georgian}/gu, resolve: () => "ka" },
  { letters: /\p{Script=Myanmar}/gu, resolve: () => "my" }
];
function detectLanguage(text) {
  let best = null;
  for (const script of SCRIPTS) {
    const count = text.match(script.letters)?.length ?? 0;
    if (count > (best?.count ?? 0)) best = { count, resolve: script.resolve };
  }
  return best ? best.resolve(text) : null;
}
function cyrillic(text) {
  if (/[әғқңөұүһ]/i.test(text)) return "kk";
  if (/[јљњђћџ]/i.test(text)) return "sr";
  if (/ў/i.test(text)) return "be";
  if (/[їєґ]/i.test(text)) return "uk";
  if (/і/i.test(text)) return /и/i.test(text) ? "uk" : "be";
  return "ru";
}
function arabic(text) {
  if (/[ٹڈڑںے]/.test(text)) return "ur";
  if (/[پچژگ]/.test(text)) return "fa";
  return "ar";
}
var SIBLINGS = [["da", "no"]];
function scored(text, markers) {
  const index = markerIndex(markers);
  const score = /* @__PURE__ */ new Map();
  const distinct = /* @__PURE__ */ new Map();
  const add = (languages, marker) => {
    if (!languages) return;
    for (const language of languages) {
      score.set(language, (score.get(language) ?? 0) + 1 / languages.length);
      const seen = distinct.get(language) ?? /* @__PURE__ */ new Set();
      seen.add(marker);
      distinct.set(language, seen);
    }
  };
  const lower = text.normalize("NFC").toLowerCase();
  for (const word of lower.match(/[\p{L}\p{M}]+/gu) ?? []) add(index.words.get(word), word);
  for (const ch of lower) add(index.letters.get(ch), ch);
  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]);
  const [first, second, third] = ranked;
  if (!first || first[1] < 2 || (distinct.get(first[0])?.size ?? 0) < 2) return null;
  const siblings = second !== void 0 && SIBLINGS.some((pair) => pair.includes(first[0]) && pair.includes(second[0]));
  const runnerUp = (siblings ? third : second)?.[1] ?? 0;
  return first[1] - runnerUp >= 1 && first[1] >= 1.2 * runnerUp ? first[0] : null;
}
var indexes = /* @__PURE__ */ new WeakMap();
function markerIndex(markers) {
  let index = indexes.get(markers);
  if (index) return index;
  const words = /* @__PURE__ */ new Map();
  for (const [language, list] of Object.entries(markers.words)) {
    for (const word of list.split(/\s+/)) {
      if (word !== "") words.set(word, [...words.get(word) ?? [], language]);
    }
  }
  const letters = /* @__PURE__ */ new Map();
  for (const [list, languages] of markers.letters) {
    for (const ch of list) letters.set(ch, [...letters.get(ch) ?? [], ...languages.split(" ")]);
  }
  index = { words, letters };
  indexes.set(markers, index);
  return index;
}
var LATIN = {
  words: {
    en: "the of and to in is that it for was on are as with be at this from or had by not but what all were we when your can there an which do how their if will up other about out many then them these so some would make like him into time has more see no way could people my than first been who its now find long day did get come may part you he she they have",
    es: "el la los las de que y en un una es por con para no se su al lo como m\xE1s pero sus le ya o este s\xED porque esta entre cuando muy sin sobre tambi\xE9n me hasta hay donde desde todo nos durante todos uno les ni contra otros ese eso ante ellos esto antes algunos qu\xE9 unos yo otro otras otra \xE9l tanto esa estos mucho nada muchos cual poco ella estar estas algo nosotros est\xE1 est\xE1n mientras aunque aqu\xED all\xED cada siempre nunca a\xFAn seg\xFAn hacia usted ustedes puede pueden puedes era eran fue fueron son ser\xEDa hab\xEDa han ha he hemos",
    pt: "o a os as de que e do da em um para \xE9 com n\xE3o uma no se na por mais dos como mas foi ao ele das tem \xE0 seu sua ou ser quando muito h\xE1 nos j\xE1 est\xE1 eu tamb\xE9m s\xF3 pelo pela at\xE9 isso ela entre era depois sem mesmo aos ter seus quem nas me esse eles est\xE3o voc\xEA tinha foram essa num nem suas meu \xE0s minha t\xEAm numa pelos elas seja qual ser\xE1 n\xF3s tenho lhe deles essas esses pelas este dele",
    fr: "le la les de des du que qui et \xE0 en un une est pour dans ce cette il elle ils elles ne pas sur avec au aux son sa ses leur mais ou o\xF9 par plus je tu nous vous se sont \xE9t\xE9 \xEAtre avoir fait l d qu j c n s cela ces votre notre comme tout tous tr\xE8s aussi bien m\xEAme encore sans sous apr\xE8s avant entre chez pendant peut peuvent",
    de: "der die das und ist nicht ein eine zu ich sich mit auf f\xFCr von den dem des im in auch es an als wie aber nur noch oder wenn kann wir sie er bei nach aus durch man hat wird sind werden \xFCber einen einem einer dieser diese dieses was so schon dann wurde zum zur vom beim ihr ihre ihrem seine seiner mich dich uns euch w\xE4hrend kannst k\xF6nnen",
    it: "il la lo gli le di che e a in un una per con non \xE8 sono si da come ma pi\xF9 al del della dei delle nel nella anche questo questa ci se ha hanno era essere stato alla allo agli dal dalla sul sulla col coi per\xF2 quindi perch\xE9 molto tutto tutti ogni cui loro noi voi io lui lei suo sua ed ad puoi pu\xF2 mentre viene cos\xEC dove sempre ancora gi\xE0 poi senza tra fra nei negli nelle degli dello mi ti ne",
    nl: "de het een en van ik je niet dat die is in op te zijn met voor er maar om aan ook als dan nog wel naar bij uit over zo hij ze wat hebben worden kan al ja deze dit geen veel moet door tegen jullie u mijn jouw haar hun ons onze wij we heeft werd wordt",
    sv: "och att det \xE4r en ett jag som inte p\xE5 f\xF6r med av till han hon den de har var om kan ska vi h\xE4r sig vad man du mig dig sin sitt sina mycket d\xE4r n\xE4r eller men fr\xE5n ocks\xE5 bara nu detta dessa denna hade blev vara varit vilket",
    da: "og at det er en et jeg som ikke p\xE5 for med af til han hun den de har var om kan skal vi her sig hvad man du mig dig sin sit sine meget der n\xE5r eller men fra ogs\xE5 bare nu dette denne disse havde blev bliver v\xE6re v\xE6ret hvilket efter noget nogle nogen kun mellem uden hvordan hvorfor hvor end mens",
    no: "og at det er en et jeg som ikke p\xE5 for med av til han hun den de har var om kan skal vi her seg hva man du meg deg sin sitt sine mye der n\xE5r eller men fra ogs\xE5 bare n\xE5 dette denne disse hadde ble blir v\xE6re v\xE6rt hvilket etter noe noen mellom uten hvordan hvorfor hvor enn mens",
    fi: "ja on ei ett\xE4 se oli h\xE4n mutta kun ovat my\xF6s niin tai ole vain sen kuin h\xE4nen joka olla mit\xE4 t\xE4m\xE4 nyt sit\xE4 jos kaikki min\xE4 sin\xE4 me te he olen olet olemme ollut jo viel\xE4 sitten t\xE4ss\xE4 siin\xE4 kanssa ilman jotta koska vaikka kuten sek\xE4 eli jota jossa jonka jolla jotka mik\xE4 miten miss\xE4 voi voit voidaan pit\xE4\xE4 tulee t\xE4m\xE4n n\xE4in siis aina usein paljon hyvin parhaillaan",
    hu: "a az \xE9s hogy nem is egy meg van de csak ha m\xE1r el mint volt ki vagy m\xE9g azt ezt ez mi itt mert \xEDgy lehet \u0151k \xE9n te ti aki ami amely ahol amikor mindig minden nagyon",
    pl: "i w z na si\u0119 nie \u017Ce do jest to jak o co a po tak od ale przez przy dla jego jej tym czy ju\u017C tylko s\u0105 by\u0142 by\u0142a by\u0107 mo\u017Ce bardzo kt\xF3ry kt\xF3ra kt\xF3re ich nas was oraz lub gdy te\u017C tak\u017Ce",
    cs: "a v se na je \u017Ee to z s do jak ale za od po pro jsou byl byla bylo b\xFDt jsem jsi jsme tak jako kdy\u017E u\u017E tak\xE9 nebo kter\xFD kter\xE1 kter\xE9 jeho jej\xED jejich n\xE1s v\xE1s velmi je\u0161t\u011B jen",
    sk: "a v sa na je \u017Ee to z s do ako ale za od po pre s\xFA bol bola bolo by\u0165 som si sme tak ke\u010F u\u017E tie\u017E alebo ktor\xFD ktor\xE1 ktor\xE9 jeho jej ich n\xE1s v\xE1s ve\u013Emi e\u0161te len",
    sl: "in je v se na da so za ne z s ki pa tudi bi kot ali po do kar bo \u0161e od ker lahko ima biti sem si smo ste jih njih zelo",
    hr: "i je u se na da su za ne s od do kao ali koji koja koje ili bio bila biti sam si smo sa \u0161to \u0161ta tko ko ovo ovaj ova ovu samo vrlo jo\u0161 kako gdje kada",
    ro: "\u0219i \xEEn de la cu pe este sunt pentru nu se ce care un o mai din sau dar c\u0103 au fost fi fiind acest aceast\u0103 aceasta acesta eu tu el ea noi voi ei ele foarte dup\u0103 p\xE2n\u0103 \xEEntre prin",
    tr: "ve bir bu da de i\xE7in ile \xE7ok daha olarak var ne gibi ben sen o biz siz onlar ama de\u011Fil mi en kadar sonra her \u015Fey hi\xE7 b\xFCt\xFCn ancak veya ya yok oldu olan \u015Fu fakat \xE7\xFCnk\xFC yani e\u011Fer ise ki m\u0131 mu m\xFC nas\u0131l neden nerede hangi az pek t\xFCm baz\u0131 kendi bana sana ona bize size beni seni onu bizi sizi benim senin onun bizim sizin evet hay\u0131r \u015Fimdi burada orada art\u0131k hep yine zaten belki olur anda",
    id: "dan yang di untuk dengan ini itu dari tidak adalah pada akan ke juga ada saya kami mereka bisa karena kita anda dia sudah telah belum bahwa oleh sebagai sangat lebih harus dapat",
    tl: "ang ng sa na at ay mga ko mo siya ako ikaw kami kayo sila ito iyon hindi din rin kung para may lang naman po ba daw ngayon dahil pero kasi",
    ca: "el la els les de que i en un una \xE9s per amb no es del al com m\xE9s per\xF2 seu seva seus seves aquest aquesta aix\xF2 ja hi ho tamb\xE9 s\xF3n va ser est\xE0 l d qu mentre pots pot poden dels als pel pels fins sense sobre entre quan on qu\xE8 qui quin quina tot tots tota totes cap cada molt menys nom\xE9s encara sempre mai ara aqu\xED all\xE0 aix\xED doncs perqu\xE8 si sin\xF3 jo ell ella nosaltres vosaltres ells elles em et ens us li era eren estan ha han he hem heu",
    la: "et in est non ad cum sed ut quod qui quae quam de ex atque enim esse sunt erat autem nec per hoc haec id ab pro sine inter omnia omnes",
    vi: "v\xE0 c\u1EE7a l\xE0 c\xF3 kh\xF4ng \u0111\u01B0\u1EE3c trong m\u1ED9t nh\u1EEFng cho ng\u01B0\u1EDDi n\xE0y \u0111\xE3 v\u1EDBi c\xE1c \u0111\u1EC3 t\xF4i b\u1EA1n anh ch\u1ECB nh\u01B0 khi th\xEC m\xE0 \u0111\xF3 v\u1EC1 t\u1EEB ra nh\u01B0ng c\xF2n n\u1EBFu"
  },
  letters: [
    ["\xF1\xBF\xA1", "es"],
    ["\xE3\xF5", "pt"],
    ["\u0153", "fr"],
    ["\xDF", "de"],
    ["\xE5", "sv da no"],
    ["\xF8\xE6", "da no"],
    ["\u0151\u0171", "hu"],
    ["\u0142\u0105\u0119\u015B\u017A\u017C\u0144", "pl"],
    ["\u0159\u011B\u016F", "cs"],
    ["\u013E\u013A\u0155", "sk"],
    ["\u011F\u0131", "tr"],
    ["\u0219\u021B\u0163", "ro"],
    ["\u015F", "tr ro"],
    ["\u01A1\u01B0\u1EA1\u1EA3\u1EA5\u1EA7\u1EA9\u1EAB\u1EAD\u1EAF\u1EB1\u1EB3\u1EB5\u1EB7\u1EB9\u1EBB\u1EBD\u1EBF\u1EC1\u1EC3\u1EC5\u1EC7\u1EC9\u1ECB\u1ECD\u1ECF\u1ED1\u1ED3\u1ED5\u1ED7\u1ED9\u1EDB\u1EDD\u1EDF\u1EE1\u1EE3\u1EE5\u1EE7\u1EE9\u1EEB\u1EED\u1EEF\u1EF1\u1EF3\u1EF5\u1EF7\u1EF9", "vi"],
    ["\xB7", "ca"],
    ["\xE4", "de fi sv sk"],
    ["\xF6", "de fi sv hu tr"],
    ["\xFC", "de hu tr"],
    ["\xE7", "fr pt ca tr"],
    ["\u0107", "pl hr"],
    ["\u017E\u0161\u010D", "cs sk sl hr"],
    ["\u0103", "ro vi"],
    ["\xE2\xEA", "fr pt vi"],
    ["\xEE", "fr ro"],
    ["\xF4", "fr pt sk vi"],
    ["\xE8", "fr it ca"],
    ["\xEC\xF2", "it ca"],
    ["\xE0", "fr it ca pt"],
    ["\xE9", "fr es pt ca it hu"],
    ["\xED\xF3\xFA\xE1", "es pt ca hu cs sk"],
    ["\xFD", "cs sk vi"],
    ["\u0111", "vi hr"]
  ]
};
var DEVANAGARI = {
  words: {
    hi: "\u0939\u0948 \u0939\u0948\u0902 \u0915\u093E \u0915\u0940 \u0915\u0947 \u092E\u0947\u0902 \u0914\u0930 \u0915\u094B \u092F\u0939 \u0925\u093E \u0925\u0947 \u0925\u0940 \u0928\u0939\u0940\u0902 \u0938\u0947 \u092A\u0930 \u092D\u0940 \u0928\u0947 \u0939\u094B \u0915\u0930 \u0939\u092E \u0935\u0939 \u0907\u0938 \u0909\u0938 \u0924\u094B \u091C\u094B \u090F\u0915 \u0932\u093F\u090F \u0917\u092F\u093E \u0915\u093F\u092F\u093E \u0915\u0939\u093E \u0915\u0941\u091B \u0905\u092A\u0928\u0947",
    mr: "\u0906\u0939\u0947 \u0906\u0939\u0947\u0924 \u0906\u0923\u093F \u0928\u093E\u0939\u0940 \u092E\u0927\u094D\u092F\u0947 \u091A\u0940 \u091A\u093E \u091A\u0947 \u0939\u094B\u0924\u0947 \u0939\u094B\u0924\u093E \u0915\u0930\u0942\u0928 \u092E\u094D\u0939\u0923\u0942\u0928 \u0905\u0938\u0947 \u092F\u093E \u0924\u094D\u092F\u093E \u0924\u094B \u0924\u0940 \u0924\u0947 \u092E\u0940 \u0906\u092E\u094D\u0939\u0940 \u0924\u0941\u092E\u094D\u0939\u0940 \u0915\u0947\u0932\u0947 \u0915\u0947\u0932\u0940 \u091D\u093E\u0932\u0947 \u091D\u093E\u0932\u0940 \u0915\u093F\u0902\u0935\u093E \u092A\u0923"
  },
  letters: [["\u0933", "mr"]]
};

// src/core/speech.ts
var LIMIT = 140;
var ABBREVIATION = /(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|Dra|Sr|Sra|Prof|St|vs|etc|Inc|Ltd|No|Fig|approx|e\.g|i\.e|p\.ex)\.\s*$/i;
var URL_WORD = /^[(<["'“]*(?:https?:\/\/|www\.)\S+$/;
var SAID = /[\p{L}\p{N}]/u;
var ENDS = /[.!?:;,…。！？]["'”’»)\]]*$/;
function toChunks(passages, hint) {
  const languages = languagesOf(passages, hint);
  const chunks = [];
  let sentence = 0;
  passages.forEach((passage, index) => {
    const language = languages[index] ?? "en";
    const own = sentences(passage.text, language).flatMap((span) => {
      const pieces = cut(passage.text, span, index, language).map((piece) => ({ ...piece, sentence }));
      if (pieces.length > 0) sentence++;
      return pieces;
    });
    const last = own.at(-1);
    if (last) {
      last.text = last.text.replace(/,$/, "");
      if (!ENDS.test(last.text)) last.text += ".";
      last.pause = passage.pause ?? 0;
    }
    chunks.push(...own);
  });
  return chunks;
}
function sentenceSpan(chunks, index) {
  const own = chunks.filter((chunk) => chunk.sentence === chunks[index]?.sentence);
  const first = own[0]?.words[0];
  const last = own.at(-1)?.words.at(-1);
  return first && last ? { start: first.start, end: last.end } : null;
}
function sentences(text, language) {
  const spans = [];
  let joined = false;
  for (const { index, segment } of new Intl.Segmenter(language, { granularity: "sentence" }).segment(text)) {
    const last = spans.at(-1);
    if (joined && last) last.end = index + segment.length;
    else spans.push({ start: index, end: index + segment.length });
    joined = ABBREVIATION.test(segment);
  }
  return spans;
}
function cut(text, sentence, passage, language) {
  const out = [];
  let words = [];
  let length = 0;
  const flush2 = () => {
    const said = words.map((w) => text.slice(w.start, w.end)).join(" ");
    if (SAID.test(said)) out.push({ text: said, words, passage, language, pause: 0 });
    words = [];
    length = 0;
  };
  for (const match of text.slice(sentence.start, sentence.end).matchAll(/\S+/g)) {
    if (URL_WORD.test(match[0])) continue;
    const start = sentence.start + match.index;
    words.push({ start, end: start + match[0].length });
    length += match[0].length + 1;
    if (length >= LIMIT || length >= LIMIT / 2 && /[,;:]$/.test(match[0])) flush2();
  }
  flush2();
  return out;
}
function languagesOf(passages, hint) {
  const told = passages.map(({ text }) => text.length < 40 ? null : detectLanguage(text));
  const whole = detectLanguage(passages.map(({ text }) => text).join("\n")) ?? hint?.match(/^[a-z]{2,3}(?=[-_]|$)/i)?.[0].toLowerCase() ?? "en";
  return told.map((own, index) => own ?? told.slice(index + 1).find((language) => language !== null) ?? told.slice(0, index).findLast((language) => language !== null) ?? whole);
}
function parseTimings(header, count) {
  try {
    const pairs = JSON.parse(header ?? "");
    if (!Array.isArray(pairs) || pairs.length !== count) return null;
    return pairs.map(([start, end]) => ({ start, end }));
  } catch {
    return null;
  }
}
function estimateTimings(text, seconds) {
  const weights = text.split(" ").map((word) => word.length + (/[.,;:!?]$/.test(word) ? 4 : 1));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let at = 0;
  return weights.map((weight) => {
    const start = at / total * seconds;
    at += weight;
    return { start, end: at / total * seconds };
  });
}
function wavSeconds(bytes) {
  const perSecond = bytes.byteLength > 44 ? new DataView(bytes).getUint32(28, true) : 0;
  return perSecond > 0 ? (bytes.byteLength - 44) / perSecond : 0;
}

// src/core/player.ts
var RATES = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
var AHEAD = 3;
var RETRY_MS = 1e3;
var Player = class {
  chunks = [];
  speeches = /* @__PURE__ */ new Map();
  preferences = { voices: {}, speed: 1 };
  index = 0;
  word = -1;
  status = "idle";
  problem;
  /** Bumped by whatever makes the work in flight out of date. */
  turn = 0;
  timer;
  timings = [];
  loaded = false;
  client = "";
  /** So that the end of one reading is never said after the start of the next. */
  said = Promise.resolve();
  ask;
  listener;
  sound;
  constructor(ask, listener, sound = new Audio()) {
    this.ask = ask;
    this.listener = listener;
    this.sound = sound;
  }
  async start(chunks, client) {
    this.stop();
    const turn = ++this.turn;
    this.chunks = chunks;
    this.index = 0;
    this.set("loading");
    this.client = client;
    try {
      await this.said;
      await this.ask("POST", "/integrations/started", { client });
      this.preferences = await askJson(this.ask, "GET", "/preferences");
    } catch {
      if (turn === this.turn) this.fail("Calliope is not running on this Mac");
      return;
    }
    if (turn === this.turn) void this.playAt(0);
  }
  toggle() {
    if (this.status === "playing") {
      this.sound.pause();
      this.set("paused");
    } else if (this.status === "paused") {
      if (this.loaded) this.resume();
      else void this.playAt(this.index);
    }
  }
  skip(by) {
    if (this.status === "idle") return;
    const wanted = Math.max(0, Math.min(this.sentences - 1, (this.chunks[this.index]?.sentence ?? 0) + by));
    void this.playAt(this.chunks.findIndex((chunk) => chunk.sentence === wanted));
  }
  changeRate(by) {
    const now = RATES.findIndex((rate) => rate >= this.preferences.speed);
    const speed = RATES[Math.max(0, Math.min(RATES.length - 1, (now === -1 ? RATES.length - 1 : now) + by))] ?? 1;
    this.preferences = { ...this.preferences, speed };
    this.sound.playbackRate = speed;
    this.set(this.status);
    this.ask("POST", "/preferences", { speed }).catch(() => void 0);
  }
  get sentences() {
    return (this.chunks.at(-1)?.sentence ?? -1) + 1;
  }
  stop() {
    if (this.status === "idle") return;
    this.silence();
    this.set("idle");
  }
  silence() {
    this.turn++;
    clearInterval(this.timer);
    this.sound.onended = null;
    this.sound.onerror = null;
    this.sound.pause();
    this.loaded = false;
    for (const speech of this.speeches.values()) speech.then(({ url }) => URL.revokeObjectURL(url), () => void 0);
    this.speeches.clear();
  }
  fail(problem) {
    this.silence();
    this.problem = problem;
    this.set("idle");
    this.problem = void 0;
  }
  set(status) {
    if (status === "idle" && this.status !== "idle") {
      this.said = this.ask("POST", "/integrations/finished", { client: this.client }).catch(() => void 0);
    }
    this.status = status;
    this.listener.onState({
      status,
      index: this.chunks[this.index]?.sentence ?? 0,
      count: this.sentences,
      rate: this.preferences.speed,
      ...this.problem === void 0 ? {} : { problem: this.problem }
    });
  }
  async playAt(index) {
    const turn = ++this.turn;
    clearInterval(this.timer);
    this.sound.onended = null;
    this.sound.pause();
    this.loaded = false;
    this.index = index;
    this.word = -1;
    this.set("loading");
    this.listener.onWord(index, -1);
    const here = () => turn === this.turn;
    let speech;
    try {
      speech = await this.fetch(index);
    } catch (error) {
      if (here()) this.fail(error instanceof Error ? error.message : String(error));
      return;
    }
    if (!here()) return;
    void this.prefetch(index, turn);
    this.timings = speech.timings;
    this.sound.src = speech.url;
    this.sound.defaultPlaybackRate = this.preferences.speed;
    this.sound.playbackRate = this.preferences.speed;
    this.sound.onerror = () => here() && this.fail("The audio could not be played");
    this.sound.onended = () => {
      if (!here()) return;
      clearInterval(this.timer);
      if (index + 1 >= this.chunks.length) return this.stop();
      this.loaded = false;
      this.index = index + 1;
      const pause = (this.chunks[index]?.pause ?? 0) * 1e3 / this.preferences.speed;
      setTimeout(() => {
        if (here() && this.status !== "paused") void this.playAt(index + 1);
      }, pause);
    };
    this.loaded = true;
    this.resume();
  }
  resume() {
    const turn = this.turn;
    this.set("playing");
    this.sound.play().catch((error) => {
      if (turn === this.turn && this.status === "playing" && error.name !== "AbortError") this.set("paused");
    });
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 30);
  }
  tick() {
    const at = this.sound.currentTime;
    const word = this.timings.findLastIndex((timing) => timing.start <= at);
    if (word === this.word) return;
    this.word = word;
    this.listener.onWord(this.index, word);
  }
  /** One after another, in order: the proxy has one voice, and the next chunk is wanted first. */
  async prefetch(index, turn) {
    for (const [old, speech] of this.speeches) {
      if (old < index - 1) {
        this.speeches.delete(old);
        speech.then(({ url }) => URL.revokeObjectURL(url), () => void 0);
      }
    }
    for (let next = index + 1; next <= index + AHEAD && next < this.chunks.length; next++) {
      try {
        await this.fetch(next);
      } catch {
        return;
      }
      if (turn !== this.turn) return;
    }
  }
  fetch(index) {
    const known = this.speeches.get(index);
    if (known) return known;
    const speech = this.synthesise(index).catch(async (error) => {
      if (!(error instanceof Error) || error.name === "Refused") throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      return this.synthesise(index).catch((again) => {
        throw again.name === "Refused" ? again : new Error("Calliope stopped answering");
      });
    });
    this.speeches.set(index, speech);
    speech.catch(() => this.speeches.get(index) === speech && this.speeches.delete(index));
    return speech;
  }
  async synthesise(index) {
    const chunk = this.chunks[index];
    if (!chunk) throw new Error("nothing to say");
    const { voices } = this.preferences;
    const [side, voice] = (voices[chunk.language] ?? voices["en"] ?? "mac/af_heart").split("/");
    const answer2 = await this.ask("POST", "/v1/audio/speech", {
      model: side === "calliope" ? "calliope/kokoro" : "kokoro",
      voice,
      input: chunk.text,
      response_format: "wav"
    });
    if (answer2.status !== 200) {
      const error = new Error(refusal(answer2));
      error.name = "Refused";
      throw error;
    }
    const timings = parseTimings(answer2.header("X-Word-Timings"), chunk.text.split(" ").length) ?? estimateTimings(chunk.text, wavSeconds(answer2.bytes));
    return { url: URL.createObjectURL(new Blob([answer2.bytes], { type: "audio/wav" })), timings };
  }
};

// src/core/bar.ts
var BAR_CLEARANCE_PX = 96;
var CSS = `
:host { all: initial; position: fixed; left: 0; right: 0; bottom: 24px; z-index: 2147483647;
  display: flex; justify-content: center; pointer-events: none; }
/* Clear of Obsidian's status bar, which floats over the corner of the note. */
:host([data-inside]) { position: absolute; bottom: 36px; z-index: 30; }
.bar { pointer-events: auto; display: flex; align-items: center; height: 44px; padding: 0 6px 0 14px;
  box-sizing: border-box; max-width: calc(100% - 24px); border-radius: 22px; color: #ebe5da;
  background: #1b1512; border: 1px solid #423d33; box-shadow: 0 6px 20px rgba(0,0,0,.35);
  font: 500 12px/1 system-ui, sans-serif; font-variant-numeric: tabular-nums; user-select: none; }
.mark { width: 22px; height: 22px; flex: none; margin-right: 8px; }
.lamp { fill: #7a3e33; transition: fill .2s; }
.bar[data-status=playing] .lamp { fill: #ff4438; }
.bar[data-status=loading] .lamp { animation: breathe 1.1s ease-in-out infinite alternate; }
@keyframes breathe { to { fill: #ff4438; } }
.place { min-width: 44px; color: #b3a69e; white-space: nowrap; }
.place.problem { padding-right: 10px; color: #ebe5da; overflow: hidden; text-overflow: ellipsis; }
.rate { min-width: 40px; text-align: center; font-size: 13px; }
button { all: unset; display: grid; place-items: center; width: 32px; height: 32px; flex: none;
  border-radius: 16px; cursor: pointer; color: #ebe5da; }
button:hover { background: #3a302a; }
button:active { background: #120c0a; }
button:focus-visible { outline: 2px solid #ebe5da; outline-offset: -2px; }
button:disabled { color: #6d635c; cursor: default; background: none; }
button svg { width: 18px; height: 18px; fill: currentColor; stroke: currentColor; stroke-width: 0; }
button svg.line { fill: none; stroke-width: 2; stroke-linecap: round; }
hr { width: 1px; height: 18px; margin: 0 6px; border: 0; background: #423d33; flex: none; }
[hidden] { display: none !important; }
@media (prefers-reduced-motion: reduce) { .lamp { transition: none; animation: none !important; } }
@media (forced-colors: active) { .bar { border-color: CanvasText; } }
`;
var ICONS = {
  play: "M8 5.2v13.6c0 .8.9 1.3 1.6.8l10-6.8c.6-.4.6-1.2 0-1.6l-10-6.8C8.9 3.9 8 4.4 8 5.2z",
  pause: "M7 4.5h3v15H7zM14 4.5h3v15h-3z",
  back: "M12 6.2v11.6L4 12zM20 6.2v11.6L12 12z",
  forward: "M4 6.2v11.6L12 12zM12 6.2v11.6L20 12z",
  minus: "M6 12h12",
  plus: "M6 12h12M12 6v12",
  close: "M7 7l10 10M17 7L7 17"
};
var LINES = /* @__PURE__ */ new Set(["minus", "plus", "close"]);
var SVG = "http://www.w3.org/2000/svg";
function createBar(parent, actions, inside = false) {
  const doc = parent.ownerDocument;
  const win = doc.defaultView ?? window;
  const host = doc.createElement("div");
  host.className = "calliope-bar";
  if (inside) host.dataset["inside"] = "";
  const root = host.attachShadow({ mode: "open" });
  const sheet = new win.CSSStyleSheet();
  sheet.replaceSync(CSS);
  root.adoptedStyleSheets = [sheet];
  const bar = doc.createElement("div");
  bar.className = "bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Calliope");
  root.append(bar);
  const svg = (viewBox) => {
    const el = doc.createElementNS(SVG, "svg");
    el.setAttribute("viewBox", viewBox);
    el.setAttribute("aria-hidden", "true");
    return el;
  };
  const shape = (name2, attributes) => {
    const el = doc.createElementNS(SVG, name2);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    return el;
  };
  const draw = (button2, icon) => {
    const el = svg("0 0 24 24");
    if (LINES.has(icon)) el.setAttribute("class", "line");
    el.append(shape("path", { d: ICONS[icon] }));
    button2.replaceChildren(el);
  };
  const button = (icon, label, run) => {
    const el = doc.createElement("button");
    el.type = "button";
    name(el, label);
    draw(el, icon);
    el.addEventListener("mousedown", (event) => event.preventDefault());
    el.addEventListener("click", (event) => {
      event.stopPropagation();
      run();
    });
    return el;
  };
  const name = (el, label) => {
    el.setAttribute("aria-label", label);
    el.title = label;
  };
  const text = (className) => {
    const el = doc.createElement("span");
    el.className = className;
    return el;
  };
  const mark = svg("4 7 24 20");
  mark.setAttribute("class", "mark");
  mark.append(
    shape("path", {
      d: "M6 19.5C10.5 19.5 11.8 24.5 16 24.5S21.5 19.5 26 19.5",
      fill: "none",
      stroke: "#ebe5da",
      "stroke-width": "2.2",
      "stroke-linecap": "round"
    }),
    shape("circle", { cx: "16", cy: "12.5", r: "3.8", class: "lamp" })
  );
  const place = text("place");
  const rate = text("rate");
  const back = button("back", "Previous sentence", () => actions.skip(-1));
  const toggle = button("pause", "Pause", actions.toggle);
  const forward = button("forward", "Next sentence", () => actions.skip(1));
  const slower = button("minus", "Slower", () => actions.changeRate(-1));
  const faster = button("plus", "Faster", () => actions.changeRate(1));
  const close = button("close", "Stop", actions.stop);
  const rule = () => doc.createElement("hr");
  const controls = [back, toggle, forward, rule(), slower, rate, faster, rule()];
  bar.append(mark, place, ...controls, close);
  parent.append(host);
  let shown = "pause";
  return {
    update(state) {
      bar.dataset["status"] = state.status;
      const failed = state.problem !== void 0;
      place.textContent = state.problem ?? `${state.index + 1}/${state.count}`;
      place.classList.toggle("problem", failed);
      if (failed) place.setAttribute("role", "alert");
      for (const control of controls) control.hidden = failed;
      const icon = state.status === "paused" ? "play" : "pause";
      if (icon !== shown) {
        shown = icon;
        draw(toggle, icon);
        name(toggle, icon === "play" ? "Resume" : "Pause");
      }
      toggle.setAttribute("aria-disabled", String(state.status === "loading"));
      rate.textContent = `${state.rate}\xD7`;
      slower.disabled = state.rate <= (RATES[0] ?? 0);
      faster.disabled = state.rate >= (RATES.at(-1) ?? 0);
    },
    remove: () => host.remove()
  };
}

// src/core/scroll.ts
var KEYS = /* @__PURE__ */ new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);
function onManualScroll(target, run) {
  const key = (event) => {
    if (KEYS.has(event.key)) run();
  };
  const press = (event) => {
    const box = "document" in target ? target.document.documentElement : target;
    const left = "document" in target ? 0 : target.getBoundingClientRect().left;
    if (event.clientX >= left + box.clientWidth) run();
  };
  const passive = { passive: true };
  target.addEventListener("wheel", run, passive);
  target.addEventListener("touchmove", run, passive);
  target.addEventListener("keydown", key, passive);
  target.addEventListener("pointerdown", press, passive);
  return () => {
    target.removeEventListener("wheel", run);
    target.removeEventListener("touchmove", run);
    target.removeEventListener("keydown", key);
    target.removeEventListener("pointerdown", press);
  };
}
function scrollToRange(range, behavior) {
  const start = range.startContainer.parentElement;
  const win = start?.ownerDocument.defaultView;
  if (!start || !win) return;
  if (start.getBoundingClientRect().height < win.innerHeight / 2) {
    start.scrollIntoView({ block: "center", behavior });
    return;
  }
  let box = start;
  while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(win.getComputedStyle(box).overflowY))) {
    box = box.parentElement;
  }
  const page = start.ownerDocument.scrollingElement;
  const inner = box && box !== page && box !== start.ownerDocument.body ? box : null;
  const middle = inner ? inner.getBoundingClientRect().top + inner.clientHeight / 2 : win.innerHeight / 2;
  (inner ?? page)?.scrollBy({ top: range.getBoundingClientRect().top - middle, behavior });
}

// src/vendor/highlight.ts
var import_state = require("@codemirror/state");
var import_view = require("@codemirror/view");
var paint = import_state.StateEffect.define();
var track = import_state.StateEffect.define();
var sentenceMark = import_view.Decoration.mark({ class: "calliope-sentence" });
var wordMark = import_view.Decoration.mark({ class: "calliope-word" });
var field = import_state.StateField.define({
  create: () => ({ decorations: import_view.Decoration.none, tracking: false, edits: null }),
  update(value, transaction) {
    let { decorations, tracking, edits } = value;
    if (transaction.docChanged) {
      decorations = decorations.map(transaction.changes);
      if (tracking) edits = edits ? edits.composeDesc(transaction.changes.desc) : transaction.changes.desc;
    }
    for (const effect of transaction.effects) {
      if (effect.is(track)) {
        tracking = effect.value;
        edits = null;
      } else if (effect.is(paint)) {
        decorations = toDecorations(effect.value, transaction.state.doc.length);
      }
    }
    return { decorations, tracking, edits };
  },
  provide: (self) => import_view.EditorView.decorations.from(self, (value) => value.decorations)
});
function toDecorations(highlight, length) {
  if (!highlight) return import_view.Decoration.none;
  const inside = (range) => range !== null && range.from < range.to && range.to <= length;
  const ranges = [];
  if (inside(highlight.sentence)) ranges.push(sentenceMark.range(highlight.sentence.from, highlight.sentence.to));
  if (inside(highlight.word)) ranges.push(wordMark.range(highlight.word.from, highlight.word.to));
  return import_view.Decoration.set(ranges, true);
}
var highlightExtension = field;
function canHighlight(view) {
  return view.state.field(field, false) !== void 0;
}
function toCurrent(view, range) {
  if (!range) return null;
  const edits = view.state.field(field, false)?.edits;
  if (!edits) return range;
  return { from: edits.mapPos(range.from, 1), to: edits.mapPos(range.to, -1) };
}
function startTracking(view) {
  view.dispatch({ effects: track.of(true) });
}
function stopTracking(view) {
  view.dispatch({ effects: [track.of(false), paint.of(null)] });
}
function showHighlight(view, highlight) {
  const current = highlight && { sentence: toCurrent(view, highlight.sentence), word: toCurrent(view, highlight.word) };
  view.dispatch({ effects: paint.of(current) });
}

// src/vendor/align.ts
var MAX_SKIP = 400;
var WORD_CHARACTER = /[\p{L}\p{N}\p{M}]/u;
var PIECE = /[\p{L}\p{N}\p{M}]+|[^\s\p{L}\p{N}\p{M}]/gu;
function findWord(shown, word, from) {
  let found = shown.indexOf(word, from);
  while (found !== -1 && found - from <= MAX_SKIP) {
    const before = found === 0 ? "" : shown[found - 1] ?? "";
    const after = shown[found + word.length] ?? "";
    if (!WORD_CHARACTER.test(before) && !WORD_CHARACTER.test(after)) return found;
    found = shown.indexOf(word, found + 1);
  }
  return -1;
}
function findMark(shown, mark, from) {
  let next = from;
  while (next < shown.length && /\s/.test(shown[next] ?? "")) next++;
  return shown.startsWith(mark, next) ? next : -1;
}
function alignSpoken(spoken, shown) {
  const at = new Int32Array(spoken.length).fill(-1);
  const fold = spoken.toLowerCase().length === spoken.length && shown.toLowerCase().length === shown.length;
  const needles = fold ? spoken.toLowerCase() : spoken;
  const haystack = fold ? shown.toLowerCase() : shown;
  let pointer = 0;
  for (const piece of needles.matchAll(PIECE)) {
    const text = piece[0];
    const found = WORD_CHARACTER.test(text) ? findWord(haystack, text, pointer) : findMark(haystack, text, pointer);
    if (found === -1) continue;
    for (let k = 0; k < text.length; k++) at[piece.index + k] = found + k;
    pointer = found + text.length;
  }
  return at;
}
function sectionSpoken(passages, from, to) {
  const out = { text: "", source: [] };
  for (const passage of passages) {
    const start = passage.map[0];
    if (start === void 0 || start < from || start >= to) continue;
    if (out.text !== "") {
      out.text += " ";
      out.source.push(-1);
    }
    out.text += passage.text;
    out.source.push(...passage.map);
  }
  return out;
}
function offsetAtShown(spoken, at, index) {
  let before = -1;
  let after = -1;
  for (let i = 0; i < spoken.source.length; i++) {
    const offset = spoken.source[i] ?? -1;
    const shown = at[i] ?? -1;
    if (offset === -1 || shown === -1) continue;
    if (shown <= index) before = offset;
    else if (after === -1) after = offset;
  }
  if (before !== -1) return before;
  return after === -1 ? null : after;
}
function shownSpan(spoken, at, range) {
  let first = -1;
  let last = -1;
  for (let i = 0; i < spoken.source.length; i++) {
    const offset = spoken.source[i] ?? -1;
    const shown = at[i] ?? -1;
    if (offset < range.from || offset >= range.to || shown === -1) continue;
    if (first === -1) first = shown;
    last = shown;
  }
  return first === -1 ? null : { from: first, to: last + 1 };
}

// src/vendor/text.ts
var SPEECH_LIMIT = 2e3;
function chunkRanges(text, limit = SPEECH_LIMIT) {
  if (text.length <= limit) return text === "" ? [] : [{ start: 0, end: text.length }];
  const ranges = [];
  let start = 0;
  while (text.length - start > limit) {
    const window2 = text.slice(start, start + limit + 1);
    let cut2 = lastBoundary(window2, /[.!?]["')\]]?\s/g);
    if (cut2 <= 0) cut2 = lastBoundary(window2, /\s/g);
    if (cut2 <= 0) cut2 = limit;
    ranges.push({ start, end: start + cut2 });
    start += cut2;
  }
  if (start < text.length) ranges.push({ start, end: text.length });
  return ranges;
}
function lastBoundary(window2, pattern) {
  let cut2 = -1;
  for (const match of window2.matchAll(pattern)) cut2 = match.index + match[0].length;
  return cut2;
}

// src/vendor/speakable.ts
var PASSAGE_LIMIT = Infinity;
function toPassages(source, limit = PASSAGE_LIMIT) {
  const skip = skipFlags(source);
  const reader = { source, skip, limit, block: { text: "", map: [], block: 0 }, out: [], inTable: false, inList: false };
  let lineStart = 0;
  while (lineStart <= source.length) {
    const lineEnd = endOfLine(source, lineStart);
    const nextEnd = lineEnd < source.length ? endOfLine(source, lineEnd + 1) : lineEnd;
    readLine(reader, lineStart, lineEnd, source.slice(lineEnd + 1, nextEnd));
    lineStart = lineEnd + 1;
  }
  flush(reader);
  return reader.out;
}
function endOfLine(source, from) {
  const newline = source.indexOf("\n", from);
  return newline === -1 ? source.length : newline;
}
function flush(reader) {
  const whole = trimPassage(reader.block);
  reader.block = { text: "", map: [], block: whole.block + 1 };
  for (const range of chunkRanges(whole.text, reader.limit)) {
    const piece = trimPassage(slicePassage(whole, range.start, range.end));
    if (piece.text !== "") reader.out.push(piece);
  }
}
var QUOTE_PREFIX = /^[ \t]*(?:>[ \t]?)+/;
var CALLOUT = /^\[!([\w-]+)\][+-]?[ \t]*/;
var HEADING = /^[ \t]{0,3}#{1,6}[ \t]+/;
var HEADING_CLOSE = /[ \t]+#+[ \t]*$/;
var RULE = /^[ \t]*(?:([-*_])(?:[ \t]*\1){2,}|=+)[ \t]*$/;
var TABLE_DELIMITER = /^[ \t]*\|?(?:[ \t]*:?-+:?[ \t]*\|)+(?:[ \t]*:?-+:?[ \t]*)?$/;
var CELL_PIPE = /(?<!\\)\|/g;
var INDENTED = /^(?: {4}|\t)/;
var LINK_DEFINITION = /^[ \t]{0,3}\[[^\]^][^\]]*\]:[ \t]+\S/;
var FOOTNOTE_DEFINITION = /^[ \t]{0,3}\[\^[^\]]+\]:[ \t]*/;
var LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[.\][ \t]+)?/;
var BLOCK_ID = /[ \t]\^[A-Za-z0-9-]+[ \t]*$/;
function readLine(reader, lineStart, lineEnd, nextLine) {
  const { source, skip } = reader;
  if (isBlank(source, skip, lineStart, lineEnd)) {
    flush(reader);
    reader.inTable = false;
    return;
  }
  const whole = source.slice(lineStart, lineEnd);
  const row = whole.replace(QUOTE_PREFIX, "");
  if (reader.inTable && !row.includes("|")) reader.inTable = false;
  if (!reader.inTable && row.includes("|") && TABLE_DELIMITER.test(nextLine.replace(QUOTE_PREFIX, ""))) {
    reader.inTable = true;
  }
  if (reader.inTable) {
    flush(reader);
    if (!TABLE_DELIMITER.test(row)) {
      const rowStart = lineStart + (whole.length - row.length);
      let cellStart = rowStart;
      for (const pipe of row.matchAll(CELL_PIPE)) {
        const at = rowStart + pipe.index;
        speakInline(source, skip, cellStart, at, reader.block);
        emit(reader.block, " ", at);
        cellStart = at + 1;
      }
      speakInline(source, skip, cellStart, lineEnd, reader.block);
      flush(reader);
    }
    return;
  }
  const item = LIST_ITEM.test(whole);
  if (INDENTED.test(whole) && reader.block.text === "" && !reader.inList && !item) return;
  if (item) reader.inList = true;
  else if (!isSpace(whole[0])) reader.inList = false;
  let from = lineStart;
  let to = lineEnd;
  const rest = () => source.slice(from, to);
  let alone = false;
  let starts = false;
  const quote = QUOTE_PREFIX.exec(rest());
  if (quote) {
    from += quote[0].length;
    const callout = CALLOUT.exec(rest());
    if (callout) {
      const titled = rest().slice(callout[0].length).trim() !== "";
      if (titled) from += callout[0].length;
      else {
        from += 2;
        to = from + (callout[1]?.length ?? 0);
      }
      alone = true;
    }
  }
  if (!alone) {
    const line = rest();
    if (RULE.test(line) || LINK_DEFINITION.test(line)) {
      flush(reader);
      return;
    }
    const heading = HEADING.exec(line);
    const opener = heading ? null : FOOTNOTE_DEFINITION.exec(line) ?? LIST_ITEM.exec(line);
    if (heading) {
      from += heading[0].length;
      to -= HEADING_CLOSE.exec(rest())?.[0].length ?? 0;
      alone = true;
    } else if (opener) {
      from += opener[0].length;
      starts = true;
    }
  }
  to -= BLOCK_ID.exec(rest())?.[0].length ?? 0;
  if (alone || starts) flush(reader);
  else if (reader.block.text !== "") emit(reader.block, " ", lineStart - 1);
  speakInline(source, skip, from, to, reader.block);
  if (alone) flush(reader);
}
function isBlank(source, skip, from, to) {
  for (let i = from; i < to; i++) {
    if (skip[i] === 0 && !isSpace(source[i])) return false;
  }
  return true;
}
function isSpace(ch) {
  return ch === void 0 || ch === " " || ch === "	" || ch === "\n" || ch === "\r" || ch === "\xA0";
}
function emit(block, ch, sourceOffset) {
  if (isSpace(ch)) {
    if (block.text === "" || block.text.endsWith(" ")) return;
    block.text += " ";
  } else {
    block.text += ch;
  }
  block.map.push(sourceOffset);
}
function slicePassage(passage, start, end) {
  return { ...passage, text: passage.text.slice(start, end), map: passage.map.slice(start, end) };
}
function trimPassage(passage) {
  const start = passage.text.length - passage.text.trimStart().length;
  const end = passage.text.trimEnd().length;
  return start === 0 && end === passage.text.length ? passage : slicePassage(passage, start, Math.max(start, end));
}
var FENCE_OPEN = /^[ \t]*(?:>[ \t]?)*[ \t]*(`{3,}|~{3,})/;
var FENCE_CLOSE = /^[ \t]*(?:>[ \t]?)*[ \t]*(`{3,}|~{3,})[ \t]*$/;
var FRONTMATTER_END = /^(?:---|\.\.\.)[ \t]*$/;
function skipFlags(source) {
  const skip = new Uint8Array(source.length);
  const lines = source.split("\n");
  let frontmatter = lines[0]?.trimEnd() === "---" && lines.slice(1).some((line) => FRONTMATTER_END.test(line));
  let fence = null;
  let offset = 0;
  lines.forEach((line, index) => {
    const end = offset + line.length;
    if (frontmatter) {
      skip.fill(1, offset, end);
      if (index > 0 && FRONTMATTER_END.test(line)) frontmatter = false;
    } else if (fence !== null) {
      skip.fill(1, offset, end);
      const close = FENCE_CLOSE.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = null;
    } else {
      const open = FENCE_OPEN.exec(line)?.[1];
      if (open) {
        fence = open;
        skip.fill(1, offset, end);
      }
    }
    offset = end + 1;
  });
  for (const pattern of [/\$\$[\s\S]*?\$\$/g, /%%[\s\S]*?%%/g, /<!--[\s\S]*?-->/g]) {
    for (const match of source.matchAll(pattern)) {
      if (skip[match.index] === 0) skip.fill(1, match.index, match.index + match[0].length);
    }
  }
  return skip;
}
var ESCAPABLE = /[!-/:-@[-`{-~]/;
var IMAGE = /!\[(?:\\.|[^\]\\])*\]\((?:\\.|[^)\\])*\)|!\[\[[^\]\n]*\]\]/y;
var WIKILINK = /\[\[([^\]\n]+?)\]\]/y;
var FOOTNOTE_MARKER = /\[\^[^\]\s]+\]/y;
var LINK = /\[((?:\\.|[^\]\\])*)\]\((?:\\.|[^)\\])*\)/y;
var REFERENCE_LINK = /\[((?:\\.|[^\]\\])*)\]\[[^\]\n]*\]/y;
var AUTOLINK = /<(?:https?:\/\/|mailto:)[^>\s]+>/y;
var HTML_TAG = /<\/?[A-Za-z][^>\n]*>/y;
var URL2 = /https?:\/\/[^\s<>]+/y;
var INLINE_MATH = /\$(?!\s)[^$\n]*?(?<!\s)\$(?!\d)/y;
function matchAt(pattern, source, at, limit) {
  pattern.lastIndex = at;
  const match = pattern.exec(source);
  return match && at + match[0].length <= limit ? match : null;
}
function speakInline(source, skip, from, to, block) {
  let i = from;
  while (i < to) {
    if (skip[i] === 1) {
      i++;
      continue;
    }
    const ch = source[i] ?? "";
    const prev = i > from ? source[i - 1] : void 0;
    const next = i + 1 < to ? source[i + 1] : void 0;
    if (ch === "\\" && next !== void 0 && ESCAPABLE.test(next)) {
      emit(block, next, i + 1);
      i += 2;
      continue;
    }
    if (ch === "`") {
      const run = runLength(source, i, to, "`");
      const close = source.indexOf("`".repeat(run), i + run);
      if (close !== -1 && close + run <= to) {
        for (let j = i + run; j < close; j++) emit(block, source[j] ?? "", j);
        i = close + run;
      } else {
        i += run;
      }
      continue;
    }
    if (ch === "!" && next === "[") {
      const image = matchAt(IMAGE, source, i, to);
      if (image) {
        i += image[0].length;
        continue;
      }
    }
    if (ch === "[") {
      const wikilink = matchAt(WIKILINK, source, i, to);
      if (wikilink) {
        const [start, end] = wikilinkText(wikilink[1] ?? "", i + 2);
        for (let j = start; j < end; j++) emit(block, source[j] ?? "", j);
        i += wikilink[0].length;
        continue;
      }
      const marker = matchAt(FOOTNOTE_MARKER, source, i, to);
      if (marker) {
        i += marker[0].length;
        continue;
      }
      const link2 = matchAt(LINK, source, i, to) ?? matchAt(REFERENCE_LINK, source, i, to);
      if (link2) {
        speakInline(source, skip, i + 1, i + 1 + (link2[1]?.length ?? 0), block);
        i += link2[0].length;
        continue;
      }
    }
    if (ch === "<") {
      const tag = matchAt(AUTOLINK, source, i, to) ?? matchAt(HTML_TAG, source, i, to);
      if (tag) {
        i += tag[0].length;
        continue;
      }
    }
    if (ch === "h" && (prev === void 0 || !/\w/.test(prev))) {
      URL2.lastIndex = i;
      const url = URL2.exec(source)?.[0].slice(0, to - i);
      if (url) {
        i += url.replace(/[.,;:!?)\]'"]+$/, "").length;
        continue;
      }
    }
    if (ch === "$") {
      const math = matchAt(INLINE_MATH, source, i, to);
      if (math) {
        i += math[0].length;
        continue;
      }
    }
    if (ch === "*" || ch === "_" || ch === "~" || ch === "=") {
      const run = runLength(source, i, to, ch);
      const after = i + run < to ? source[i + run] : void 0;
      if (isDelimiter(ch, run, prev, after)) {
        i += run;
        continue;
      }
    }
    if (ch === "#" && isSpace(prev) && next !== void 0 && /[\p{L}_]/u.test(next)) {
      i++;
      continue;
    }
    emit(block, ch, i);
    i++;
  }
}
function runLength(source, at, limit, ch) {
  let end = at;
  while (end < limit && source[end] === ch) end++;
  return end - at;
}
function isDelimiter(ch, run, prev, after) {
  if ((ch === "~" || ch === "=") && run !== 2) return false;
  if (isSpace(prev) && isSpace(after)) return false;
  if (ch === "_" && prev !== void 0 && after !== void 0 && /\w/.test(prev) && /\w/.test(after)) return false;
  return true;
}
function wikilinkText(inner, innerStart) {
  const pipe = inner.indexOf("|");
  if (pipe !== -1) return [innerStart + pipe + 1, innerStart + inner.length];
  const hash = inner.indexOf("#");
  if (hash === -1) return [innerStart, innerStart + inner.length];
  if (hash > 0) return [innerStart, innerStart + hash];
  const heading = inner.startsWith("#^") ? inner.length : 1;
  return [innerStart + heading, innerStart + inner.length];
}
function sourceRange(passage, start, end) {
  const from = passage.map[start];
  const last = passage.map[end - 1];
  if (from === void 0 || last === void 0 || end <= start) return null;
  return { from, to: last + 1 };
}
function spokenOffsetAt(passage, position) {
  let low = 0;
  let high = passage.map.length;
  while (low < high) {
    const mid = low + high >> 1;
    if ((passage.map[mid] ?? 0) < position) low = mid + 1;
    else high = mid;
  }
  return low;
}
function passageIndexAt(passages, position) {
  return passages.findIndex((p) => (p.map[p.map.length - 1] ?? -1) >= position);
}
function clipPassages(passages, from, to) {
  const out = [];
  for (const passage of passages) {
    const start = spokenOffsetAt(passage, from);
    const end = spokenOffsetAt(passage, to);
    if (end <= start) continue;
    const piece = trimPassage(slicePassage(passage, start, end));
    if (piece.text !== "") out.push(piece);
  }
  return out;
}

// src/vendor/reading.ts
var SENTENCE = "calliope-sentence";
var WORD = "calliope-word";
var NOT_READ = ".internal-embed, .footnote-ref, .math, .copy-code-button, .collapse-indicator";
var BLOCK = "p, li, h1, h2, h3, h4, h5, h6, td, th, dt, dd, div";
function createReadingPainter(follow) {
  const contexts = /* @__PURE__ */ new WeakMap();
  let read = null;
  let painted = null;
  let scroller = null;
  let unwatch = null;
  let following = true;
  let rerendered = false;
  const onScroll = () => {
    following = false;
  };
  function reading(text) {
    if (read?.text !== text) {
      const lineStarts = [0];
      for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) lineStarts.push(at + 1);
      read = { text, passages: toPassages(text), lineStarts };
    }
    return read;
  }
  function sectionOf(el) {
    const info = contexts.get(el)?.getSectionInfo(el);
    if (!info) return null;
    const { lineStarts } = reading(info.text);
    const from = lineStarts[info.lineStart] ?? info.text.length;
    const to = lineStarts[info.lineEnd + 1] ?? info.text.length;
    return { el, text: info.text, from, to };
  }
  function sectionAt(sections, position) {
    for (const el of sections) {
      const section = sectionOf(el);
      if (section && position >= section.from && position < section.to) return section;
    }
    return null;
  }
  function sectionsIn(container) {
    const sizer = container.querySelector(".markdown-preview-sizer");
    return Array.from(sizer?.querySelectorAll(":scope > div") ?? []);
  }
  function watch(next) {
    if (next === scroller) return;
    unwatch?.();
    scroller = next;
    unwatch = scroller && onManualScroll(scroller, onScroll);
  }
  function unpaint() {
    painted?.delete(SENTENCE);
    painted?.delete(WORD);
    painted = null;
  }
  return {
    process(el, context) {
      contexts.set(el, context);
    },
    paint(view, highlight, moved) {
      const container = view.previewMode.containerEl;
      const win = container.ownerDocument.defaultView;
      if (!win || !("highlights" in win.CSS)) return;
      const registry = win.CSS.highlights;
      if (painted !== registry) unpaint();
      watch(container.querySelector(".markdown-preview-view"));
      const anchor = highlight.sentence ?? highlight.word;
      const sections = sectionsIn(container);
      const section = anchor && sectionAt(sections, anchor.from);
      if (!anchor || !section) {
        unpaint();
        if (!anchor) return;
        if (!rerendered && sections.length > 0 && !sections.some((el) => contexts.has(el))) {
          rerendered = true;
          view.previewMode.rerender(true);
        } else if (moved && following && follow()) {
          view.previewMode.applyScroll(view.editor.offsetToPos(anchor.from).line);
        }
        return;
      }
      const spoken = sectionSpoken(reading(section.text).passages, section.from, section.to);
      const shown = shownText(section.el);
      const at = alignSpoken(spoken.text, shown.text);
      const rangeOf = (range) => {
        const span = range && shownSpan(spoken, at, range);
        return span && domRange(shown, span);
      };
      const sentence = rangeOf(highlight.sentence);
      const word = rangeOf(highlight.word);
      painted = registry;
      if (sentence) registry.set(SENTENCE, new win.Highlight(sentence));
      else registry.delete(SENTENCE);
      if (word) {
        const above = new win.Highlight(word);
        above.priority = 1;
        registry.set(WORD, above);
      } else registry.delete(WORD);
      if (!moved || !sentence || !scroller || !follow()) return;
      const line = sentence.getBoundingClientRect();
      const box = scroller.getBoundingClientRect();
      const onScreen = line.top >= box.top && line.bottom <= box.bottom - BAR_CLEARANCE_PX;
      if (onScreen) following = true;
      else if (following) scrollToRange(sentence, "instant");
    },
    positionAt(view, node, offset) {
      const container = view.previewMode.containerEl;
      const caret = { node, offset };
      const el = sectionsIn(container).find((candidate) => candidate.contains(caret.node));
      const section = el && sectionOf(el);
      if (!section) return null;
      const shown = shownText(section.el);
      const nodeIndex = shown.nodes.indexOf(caret.node);
      if (nodeIndex === -1) return null;
      const spoken = sectionSpoken(reading(section.text).passages, section.from, section.to);
      const at = alignSpoken(spoken.text, shown.text);
      return offsetAtShown(spoken, at, (shown.starts[nodeIndex] ?? 0) + caret.offset);
    },
    clear() {
      unpaint();
      watch(null);
      following = true;
      rerendered = false;
    }
  };
}
function shownText(section) {
  const shown = { text: "", nodes: [], starts: [] };
  const walker = section.ownerDocument.createTreeWalker(section, NodeFilter.SHOW_TEXT);
  let lastBlock = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest(NOT_READ)) continue;
    const block = parent.closest(BLOCK);
    if (block !== lastBlock && shown.text !== "") shown.text += "\n";
    lastBlock = block;
    shown.nodes.push(node);
    shown.starts.push(shown.text.length);
    shown.text += node.nodeValue ?? "";
  }
  return shown;
}
function domRange(shown, span) {
  const start = nodeAt(shown, span.from);
  const end = nodeAt(shown, span.to - 1);
  if (!start || !end) return null;
  const range = start.node.ownerDocument.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset + 1);
  return range;
}
function nodeAt(shown, index) {
  for (let i = shown.nodes.length - 1; i >= 0; i--) {
    const node = shown.nodes[i];
    const start = shown.starts[i];
    if (!node || start === void 0 || start > index) continue;
    const offset = index - start;
    return offset < node.length ? { node, offset } : null;
  }
  return null;
}

// src/obsidian/mark.ts
var TOKENS = [
  /(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g,
  /!?\[\[[^\]\n]*\]\]/g,
  /!?\[(?:[^\[\]]|\[[^\]]*\])*\](?:\((?:[^()\s]|\([^()]*\))*(?:\s+["'][^"'\n]*["'])?\)|\[[^\]\n]*\])/g,
  /(\*\*\*|\*\*|~~|(?<!\w)___|(?<!\w)__)(?=\S)[^\n]*?\S\1/g,
  /(?<![*\w])\*(?![*\s])[^*\n]*[^*\s]\*(?!\*)/g,
  /(?<![_\w])_(?![_\s])[^_\n]*[^_\s]_(?![_\w])/g,
  /<(\w+)[^>\n]*>[^\n]*?<\/\1>/g,
  /\$[^$\n]+\$/g
];
function placeHighlight(note, from, to) {
  const start = note.lastIndexOf("\n\n", from) + 1;
  const after = note.indexOf("\n\n", to);
  const text = note.slice(start, after === -1 ? note.length : after);
  const tokens = TOKENS.flatMap((token) => [...text.matchAll(token)].map((match) => ({ from: start + match.index, to: start + match.index + match[0].length })));
  for (let moved = true; moved; ) {
    moved = false;
    for (const token of tokens) {
      if (from > token.from && from < token.to) {
        from = token.from;
        moved = true;
      }
      if (to > token.from && to < token.to) {
        to = token.to;
        moved = true;
      }
    }
  }
  const sentence = note.slice(from, to);
  if (sentence.includes("==") || note.slice(from - 2, from) === "==" && note.slice(to, to + 2) === "==") {
    return "This sentence is already highlighted.";
  }
  const line = note.slice(note.lastIndexOf("\n", from - 1) + 1, from) + sentence;
  if (/(?<!\\)\|/.test(line.replace(/\[\[[^\]\n]*\]\]/g, ""))) return "A table's row cannot be highlighted.";
  return { from, to };
}

// src/obsidian/main.ts
var HEADING2 = /^[ \t]*(?:>[ \t]?)*#{1,6}[ \t]/;
var LIST_ITEM2 = /^[ \t]*(?:>[ \t]?)*(?:[-*+]|\d{1,9}[.)])[ \t]/;
function editorViewOf(editor) {
  const cm = "cm" in editor ? editor.cm : null;
  return cm instanceof import_view2.EditorView ? cm : null;
}
var CalliopePlugin = class extends import_obsidian.Plugin {
  settings = { port: DEFAULT_PORT };
  session = null;
  line = new AbortController();
  client = crypto.randomUUID();
  painter = createReadingPainter(() => true);
  player;
  // NODE'S HTTP AND NOT fetch, WHICH THE PROXY WOULD REFUSE: fetch sends Origin app://obsidian.md,
  // and the proxy turns away anything that looks like a page. A plugin is a local program.
  ask = (method, path, body, signal) => new Promise((resolve, reject) => {
    const payload = body === void 0 ? void 0 : Buffer.from(JSON.stringify(body));
    const call = (0, import_node_http.request)({
      host: "127.0.0.1",
      port: this.settings.port,
      method,
      path,
      ...signal === void 0 ? {} : { signal },
      headers: payload ? { "Content-Type": "application/json", "Content-Length": payload.length } : {}
    }, (response) => {
      const parts = [];
      response.on("data", (part) => parts.push(part));
      response.on("error", reject);
      response.on("end", () => {
        const all = new Uint8Array(Buffer.concat(parts));
        resolve({
          status: response.statusCode ?? 0,
          header: (name) => [response.headers[name.toLowerCase()]].flat()[0] ?? null,
          bytes: all.buffer
        });
      });
    });
    call.on("error", reject);
    call.end(payload);
  });
  async onload() {
    this.settings = { ...this.settings, ...await this.loadData() };
    this.player = new Player(this.ask, {
      onState: (state) => this.onState(state),
      onWord: (chunk, word) => this.paint(chunk, word, word === -1)
    });
    this.registerEditorExtension(highlightExtension);
    this.registerMarkdownPostProcessor((el, context) => this.painter.process(el, context));
    this.addSettingTab(new CalliopeSettings(this.app, this));
    this.addRibbonIcon("audio-lines", "Read aloud with Calliope", () => this.read());
    this.addCommands();
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, info) => {
      if (!(info instanceof import_obsidian.MarkdownView)) return;
      const selected = editor.somethingSelected();
      menu.addItem((item) => item.setTitle(selected ? "Read selection aloud" : "Read aloud from here").setIcon("audio-lines").onClick(() => selected ? this.read() : this.readFromCursor(info)));
    }));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.onLayout()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.onLayout()));
    this.connect();
  }
  onunload() {
    this.line.abort();
    this.player.stop();
    this.end();
  }
  connect() {
    this.line.abort();
    this.line = new AbortController();
    void link({
      ask: this.ask,
      app: "md.obsidian",
      client: this.client,
      prepare: async () => {
        const view = this.viewInFront();
        const selection = view && this.selectionIn(view);
        return selection && this.prepare(view, selection);
      },
      stop: () => this.player.stop()
    }, this.line.signal);
  }
  reachable() {
    return this.ask("GET", "/health").then(({ status }) => status === 200, () => false);
  }
  addCommands() {
    const playing = (id, name, run) => {
      this.addCommand({
        id,
        name,
        checkCallback: (checking) => {
          if (!this.session) return false;
          if (!checking) run();
          return true;
        }
      });
    };
    this.addCommand({ id: "read", name: "Read selection or note aloud", callback: () => this.read() });
    this.addCommand({
      id: "read-from-cursor",
      name: "Read aloud from cursor",
      editorCallback: (_editor, context) => {
        if (context instanceof import_obsidian.MarkdownView) this.readFromCursor(context);
      }
    });
    playing("toggle", "Pause or resume", () => this.player.toggle());
    playing("next", "Next sentence", () => this.player.skip(1));
    playing("previous", "Previous sentence", () => this.player.skip(-1));
    playing("faster", "Faster", () => this.player.changeRate(1));
    playing("slower", "Slower", () => this.player.changeRate(-1));
    playing("stop", "Stop", () => this.player.stop());
    playing("highlight", "Highlight the sentence being read", () => this.keepHighlight());
  }
  // ---- what to read -------------------------------------------------------------
  /** The note in the window being looked at, or null when Obsidian is not it. */
  viewInFront() {
    const view = this.app.workspace.getActiveViewOfType(import_obsidian.MarkdownView);
    return view?.containerEl.ownerDocument.hasFocus() ? view : null;
  }
  /** The selection in `view`, as a range of the note. */
  selectionIn(view) {
    if (view.getMode() === "source") {
      const { editor } = view;
      if (!editor.somethingSelected()) return null;
      return { from: editor.posToOffset(editor.getCursor("from")), to: editor.posToOffset(editor.getCursor("to")) };
    }
    const selection = view.containerEl.ownerDocument.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    const { containerEl } = view.previewMode;
    if (!containerEl.contains(range.commonAncestorContainer)) return null;
    const walker = containerEl.ownerDocument.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
    let from = null;
    let to = null;
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      if (node.nodeType !== Node.TEXT_NODE || !range.intersectsNode(node)) continue;
      const text = node;
      const start = text === range.startContainer ? range.startOffset : 0;
      const end = text === range.endContainer ? range.endOffset : text.length;
      const selected = text.data.slice(start, end);
      if (selected.trim() === "") continue;
      from ??= this.painter.positionAt(view, text, start + selected.search(/\S/));
      const last = this.painter.positionAt(view, text, end - 1);
      if (last !== null) to = last + 1;
    }
    return from !== null && to !== null && from < to ? { from, to } : null;
  }
  read() {
    const view = this.app.workspace.getActiveViewOfType(import_obsidian.MarkdownView);
    if (!view) return void new import_obsidian.Notice("Open a note to read it aloud.");
    this.begin(view, this.selectionIn(view) ?? { from: 0, to: Infinity });
  }
  readFromCursor(view) {
    const { editor } = view;
    this.begin(view, { from: editor.posToOffset(editor.getCursor("from")), to: Infinity }, true);
  }
  begin(view, range, wholeSentence = false) {
    const start = this.prepare(view, range, wholeSentence);
    if (start) start();
    else new import_obsidian.Notice("There is nothing to read aloud here.");
  }
  /** Everything up to the sound, so that an empty selection can still be declined. */
  prepare(view, range, wholeSentence = false) {
    const editor = editorViewOf(view.editor);
    if (!editor || !canHighlight(editor)) return null;
    const source = editor.state.doc.toString();
    const all = toPassages(source);
    let passages = clipPassages(all, range.from, range.to);
    let chunks = this.chunksOf(passages, source);
    if (wholeSentence) {
      const first = passageIndexAt(all, range.from);
      passages = first === -1 ? [] : all.slice(first);
      const offset = passages[0] ? spokenOffsetAt(passages[0], range.from) : 0;
      chunks = this.chunksOf(passages, source).filter((chunk) => chunk.passage > 0 || (chunk.words.at(-1)?.end ?? 0) > offset);
    }
    return chunks.length === 0 ? null : () => this.start(view, editor, passages, chunks);
  }
  chunksOf(passages, source) {
    return toChunks(passages.map(({ text, map }) => {
      const line = source.slice(source.lastIndexOf("\n", (map[0] ?? 0) - 1) + 1, (map[0] ?? 0) + 1);
      return { text, pause: HEADING2.test(line) ? 0.35 : LIST_ITEM2.test(line) ? 0.1 : 0 };
    }));
  }
  // ---- reading --------------------------------------------------------------------
  start(view, editor, passages, chunks) {
    this.player.stop();
    this.end();
    const session = {
      view,
      editor,
      passages,
      chunks,
      path: view.file?.path ?? "",
      bar: createBar(view.contentEl, {
        toggle: () => this.player.toggle(),
        skip: (by) => this.player.skip(by),
        changeRate: (by) => this.player.changeRate(by),
        stop: () => {
          this.player.stop();
          this.end();
        }
      }, true),
      at: { chunk: 0, word: -1 },
      following: true,
      unwatch: onManualScroll(editor.scrollDOM, () => {
        session.following = false;
      })
    };
    this.session = session;
    startTracking(editor);
    if (view.getMode() === "preview") view.containerEl.ownerDocument.getSelection()?.removeAllRanges();
    else editor.dispatch({ selection: { anchor: editor.state.selection.main.from } });
    void this.player.start(chunks, this.client);
  }
  end() {
    const { session } = this;
    if (!session) return;
    this.session = null;
    session.bar.remove();
    session.unwatch();
    if (session.editor.dom.isConnected) stopTracking(session.editor);
    this.painter.clear();
  }
  onState(state) {
    const { session } = this;
    if (!session) return;
    if (state.status === "idle") {
      this.end();
      if (state.problem !== void 0) new import_obsidian.Notice(`Calliope: ${state.problem}`, 1e4);
    } else session.bar.update(state);
  }
  /** The note range of a chunk's sentence, and of one of its words, as the note was read. */
  rangesOf(session, at) {
    const chunk = session.chunks[at.chunk];
    const passage = chunk && session.passages[chunk.passage];
    const whole = sentenceSpan(session.chunks, at.chunk);
    if (!passage || !whole) return { sentence: null, word: null };
    const word = chunk.words[at.word];
    return {
      sentence: sourceRange(passage, whole.start, whole.end),
      word: word ? sourceRange(passage, word.start, word.end) : null
    };
  }
  paint(chunk, word, moved) {
    const { session } = this;
    if (!session?.editor.dom.isConnected) return;
    const { editor, view } = session;
    session.at = { chunk, word };
    const ranges = this.rangesOf(session, session.at);
    showHighlight(editor, ranges);
    const now = { sentence: toCurrent(editor, ranges.sentence), word: toCurrent(editor, ranges.word) };
    if (view.getMode() === "preview") return this.painter.paint(view, now, moved);
    this.painter.clear();
    const place = now.word ?? now.sentence;
    if (!place) return;
    const line = editor.coordsAtPos(place.from);
    const box = editor.scrollDOM.getBoundingClientRect();
    if (line && line.top >= box.top && line.bottom <= box.bottom - BAR_CLEARANCE_PX) session.following = true;
    else if (session.following) editor.dispatch({ effects: import_view2.EditorView.scrollIntoView(place.from, { y: "center" }) });
  }
  /** Switching between the editor and Reading view is a layout change; so is closing the note. */
  onLayout() {
    const { session } = this;
    if (!session) return;
    if (session.view.file?.path !== session.path || !session.editor.dom.isConnected) this.player.stop();
    else this.paint(session.at.chunk, session.at.word, true);
  }
  /** Keeps the sentence being read as a ==highlight== in the note. */
  keepHighlight() {
    const { session } = this;
    if (!session) return;
    const { editor } = session;
    const range = toCurrent(editor, this.rangesOf(session, session.at).sentence);
    if (!range || range.from >= range.to) return;
    const place = placeHighlight(editor.state.doc.toString(), range.from, range.to);
    if (typeof place === "string") return void new import_obsidian.Notice(place);
    editor.dispatch({ changes: [{ from: place.from, insert: "==" }, { from: place.to, insert: "==" }] });
    this.paint(session.at.chunk, session.at.word, false);
  }
};
var CalliopeSettings = class extends import_obsidian.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  plugin;
  display() {
    this.show();
    void this.plugin.reachable().then((up) => this.show(up));
  }
  show(up) {
    const { containerEl, plugin } = this;
    containerEl.empty();
    new import_obsidian.Setting(containerEl).setName("Connection").setDesc(up === void 0 ? "Checking\u2026" : up ? "Calliope is answering on this Mac." : "Calliope is not answering. Is it running?").addButton((button) => button.setButtonText("Check again").onClick(() => {
      plugin.connect();
      this.display();
    }));
    new import_obsidian.Setting(containerEl).setName("Port").setDesc("The same number as in Calliope, under Settings, Local API. Voices and speed are set in Calliope too.").addText((text) => text.setValue(String(plugin.settings.port)).onChange(async (value) => {
      const port = Number(value);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) return;
      plugin.settings.port = port;
      await plugin.saveData(plugin.settings);
      plugin.connect();
    }));
  }
};
