// Built from clients/in-app-readers/src by build.mjs. Parts are MIT: see LICENSE-THIRD-PARTY.

// src/core/proxy.ts
async function askJson(ask2, method, path, body, signal) {
  const answer2 = await ask2(method, path, body, signal);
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

// src/core/speech.ts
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
  constructor(ask2, listener, sound = new Audio()) {
    this.ask = ask2;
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

// src/browser/messages.ts
var PORT_NAME = "calliope-reader";

// src/browser/offscreen.ts
var worker = (message) => chrome.runtime.sendMessage(message);
var settings = worker({ to: "worker", type: "settings" });
var ask = async (method, path, body, signal) => {
  const { port } = await settings;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    ...body === void 0 ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } },
    ...signal === void 0 ? {} : { signal }
  });
  return { status: response.status, header: (name) => response.headers.get(name), bytes: await response.arrayBuffer() };
};
var page = null;
var tell = (message) => page?.postMessage(message);
var player = new Player(ask, {
  onState: (state) => tell({ type: "state", state }),
  onWord: (chunk, word) => tell({ type: "word", chunk, word })
});
chrome.runtime.onConnect.addListener((next) => {
  if (next.name !== PORT_NAME) return;
  player.stop();
  page?.disconnect();
  page = next;
  next.onMessage.addListener((message) => {
    if (page !== next) return;
    if (message.type === "start") void settings.then(({ client }) => {
      if (page === next) void player.start(message.chunks, client);
    });
    else if (message.type === "toggle") player.toggle();
    else if (message.type === "skip") player.skip(message.by);
    else player.changeRate(message.by);
  });
  next.onDisconnect.addListener(() => {
    if (page !== next) return;
    page = null;
    player.stop();
  });
});
function bundle() {
  if ("brave" in navigator) return "com.brave.Browser";
  const brands = navigator.userAgentData?.brands ?? [];
  const is = (name) => brands.some(({ brand }) => brand === name);
  if (is("Microsoft Edge")) return "com.microsoft.edgemac";
  if (is("Opera")) return "com.operasoftware.Opera";
  return is("Google Chrome") ? "com.google.Chrome" : "org.chromium.Chromium";
}
void settings.then(({ client }) => link({
  ask,
  client,
  app: bundle(),
  async prepare() {
    const found = await worker({ to: "worker", type: "find" });
    return found && (() => void worker({ to: "worker", type: "begin", ...found }));
  },
  stop: () => player.stop()
}, new AbortController().signal));
setInterval(async () => {
  const response = await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" }).catch(() => null);
  const there = await response?.json().catch(() => null);
  if (page === null && there && there.version !== chrome.runtime.getManifest().version) chrome.runtime.reload();
}, 3e4);
