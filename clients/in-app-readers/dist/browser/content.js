// Built from clients/in-app-readers/src by build.mjs. Parts are MIT: see LICENSE-THIRD-PARTY.
"use strict";
(() => {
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
    const flush = () => {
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
      if (length >= LIMIT || length >= LIMIT / 2 && /[,;:]$/.test(match[0])) flush();
    }
    flush();
    return out;
  }
  function languagesOf(passages, hint) {
    const told = passages.map(({ text }) => text.length < 40 ? null : detectLanguage(text));
    const whole = detectLanguage(passages.map(({ text }) => text).join("\n")) ?? hint?.match(/^[a-z]{2,3}(?=[-_]|$)/i)?.[0].toLowerCase() ?? "en";
    return told.map((own, index) => own ?? told.slice(index + 1).find((language) => language !== null) ?? told.slice(0, index).findLast((language) => language !== null) ?? whole);
  }

  // src/core/player.ts
  var RATES = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

  // src/core/bar.ts
  var BAR_CLEARANCE_PX = 96;
  var CSS2 = `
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
    sheet.replaceSync(CSS2);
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

  // src/browser/collect.ts
  var NEVER = "rt, rp, script, style, noscript, template, svg, math, canvas, video, audio, button, select, textarea, input, [aria-hidden=true]:not(.katex-html), .calliope-bar";
  var CODE = "pre";
  function collect(range) {
    const spoken = walk(range, true);
    const { passages, places } = spoken.passages.length > 0 ? spoken : walk(range, false);
    const from = range.startContainer.parentElement;
    const home = [from?.closest("dialog:modal"), document.fullscreenElement].find((el) => el instanceof HTMLElement && el.contains(from));
    return {
      home: home instanceof HTMLElement ? home : document.documentElement,
      passages,
      range(passage, span) {
        const own = (places[passage] ?? []).slice(span.start, span.end).filter((place) => place !== null);
        const first = own[0];
        const last = own.at(-1);
        if (!first?.node.isConnected || !last?.node.isConnected) return null;
        if (first.offset > first.node.length || last.offset + 1 > last.node.length) return null;
        const out = first.node.ownerDocument.createRange();
        out.setStart(first.node, first.offset);
        out.setEnd(last.node, last.offset + 1);
        return out;
      }
    };
  }
  function walk(range, skipCode) {
    const passages = [];
    const places = [];
    let text = "";
    let at = [];
    let block = null;
    const blocks = /* @__PURE__ */ new Map();
    const emit = (ch, place) => {
      if (/\s/.test(ch)) {
        if (text === "" || text.endsWith(" ")) return;
        ch = " ";
      }
      text += ch;
      at.push(place);
    };
    const flush = () => {
      const length = text.trimEnd().length;
      if (/[\p{L}\p{N}]/u.test(text)) {
        passages.push({ text: text.slice(0, length), pause: pauseAfter(block) });
        places.push(at.slice(0, length));
      }
      text = "";
      at = [];
    };
    const root = range.commonAncestorContainer;
    const doc = root.ownerDocument ?? document;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) => {
      if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
      if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
      if (node.matches(NEVER) || skipCode && node.matches(CODE) || isReference(node)) return NodeFilter.FILTER_REJECT;
      if (!node.checkVisibility({ visibilityProperty: true }) && getComputedStyle(node).display !== "contents") {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    });
    if (root.parentElement?.closest(skipCode ? `${NEVER}, ${CODE}` : NEVER)) return { passages, places };
    for (let node = walker.currentNode; node; node = walker.nextNode()) {
      if (node instanceof Element) {
        if (node.localName === "br") emit(" ", null);
        continue;
      }
      if (!(node instanceof Text) || !node.parentElement) continue;
      const owner = blockOf(node.parentElement, blocks);
      if (owner !== block) {
        const row = owner.closest("tr");
        if (row && row === block?.closest("tr") && text !== "") {
          text = text.trimEnd();
          at.length = text.length;
          if (!/[.,;:!?]$/.test(text)) emit(",", null);
          emit(" ", null);
        } else flush();
        block = owner;
      }
      const from = node === range.startContainer ? range.startOffset : 0;
      const to = node === range.endContainer ? range.endOffset : node.length;
      for (let i = from; i < to; i++) emit(node.data[i] ?? "", { node, offset: i });
    }
    flush();
    return { passages, places };
  }
  function pauseAfter(block) {
    if (block?.closest("h1, h2, h3, h4, h5, h6, [role=heading]")) return 0.35;
    return block?.closest("li") ? 0.1 : 0;
  }
  function isReference(el) {
    return el.localName === "sup" && /^\s*\[[\w\s]{1,8}\]\s*$/.test(el.textContent ?? "");
  }
  function blockOf(el, known) {
    const found = known.get(el);
    if (found) return found;
    const inline = /^(inline|contents|ruby)/.test(getComputedStyle(el).display);
    const block = inline && el.parentElement ? blockOf(el.parentElement, known) : el;
    known.set(el, block);
    return block;
  }

  // src/browser/messages.ts
  var PORT_NAME = "calliope-reader";

  // src/browser/content.ts
  var SENTENCE = "calliope-sentence";
  var WORD = "calliope-word";
  var PAINT = `
::highlight(${SENTENCE}) { background-color: rgba(255, 176, 58, .28); }
::highlight(${WORD}) { background-color: rgba(255, 176, 58, .5);
  text-decoration: underline 2px #ff4438; }
`;
  var SMALLEST = { width: 340, height: 160 };
  var Reading = class {
    ready = null;
    end = null;
    prepare() {
      this.ready = null;
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
      if (innerWidth < SMALLEST.width || innerHeight < SMALLEST.height) return false;
      const source = collect(selection.getRangeAt(0));
      const chunks = toChunks(source.passages, document.documentElement.lang);
      if (chunks.length === 0) return false;
      this.ready = { source, chunks };
      return true;
    }
    begin() {
      if (!this.ready) return;
      this.end?.();
      const { source, chunks } = this.ready;
      this.ready = null;
      document.getSelection()?.removeAllRanges();
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(PAINT);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      const port = chrome.runtime.connect({ name: PORT_NAME });
      const send = (message) => port.postMessage(message);
      const bar = createBar(source.home, {
        toggle: () => send({ type: "toggle" }),
        skip: (by) => send({ type: "skip", by }),
        changeRate: (by) => send({ type: "rate", by }),
        stop: () => end()
      });
      let following = true;
      const unwatch = onManualScroll(window, () => {
        following = false;
      });
      const unpaint = () => {
        CSS.highlights.delete(SENTENCE);
        CSS.highlights.delete(WORD);
      };
      const end = () => {
        if (this.end !== end) return;
        this.end = null;
        port.disconnect();
        bar.remove();
        unpaint();
        unwatch();
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== sheet);
      };
      this.end = end;
      const paint = (index, word) => {
        const chunk = chunks[index];
        const whole = sentenceSpan(chunks, index);
        if (!chunk || !whole) return;
        const sentence = source.range(chunk.passage, whole);
        if (sentence) CSS.highlights.set(SENTENCE, new Highlight(sentence));
        else CSS.highlights.delete(SENTENCE);
        const spoken = chunk.words[word];
        const range = spoken ? source.range(chunk.passage, spoken) : null;
        if (range) {
          const above = new Highlight(range);
          above.priority = 1;
          CSS.highlights.set(WORD, above);
        } else CSS.highlights.delete(WORD);
        const place = range ?? sentence;
        if (place && (word <= 0 || range)) follow(place);
      };
      const follow = (place) => {
        const box = place.getBoundingClientRect();
        if (box.height === 0) return;
        if (box.top >= 0 && box.bottom <= innerHeight - BAR_CLEARANCE_PX) following = true;
        else if (following) {
          scrollToRange(place, matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");
        }
      };
      port.onMessage.addListener((message) => {
        if (message.type === "word") return paint(message.chunk, message.word);
        const { state } = message;
        bar.update(state);
        if (state.status !== "idle") return;
        if (state.problem === void 0) end();
        else {
          unpaint();
          setTimeout(end, 12e3);
        }
      });
      port.onDisconnect.addListener(end);
      send({ type: "start", chunks: chunks.map(({ text, language, pause, sentence }) => ({ text, language, pause, sentence })) });
    }
  };
  globalThis.calliopeReader ??= new Reading();
})();
