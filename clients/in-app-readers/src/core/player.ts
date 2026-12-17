/** Plays chunks one after another and says which word is in the air. */
import { askJson, refusal, type Ask, type Preferences } from "./proxy.ts";
import { estimateTimings, parseTimings, wavSeconds, type Chunk, type Span } from "./speech.ts";

/** What the player needs of a chunk. */
export type Said = Pick<Chunk, "text" | "language" | "pause" | "sentence">;

export interface State {
  status: "idle" | "loading" | "playing" | "paused";
  /** Of the sentence being read, and how many there are. */
  index: number;
  count: number;
  rate: number;
  /** Why it stopped, when it did not stop because it was finished. */
  problem?: string;
}

export interface Listener {
  onState(state: State): void;
  /** `word` is -1 before the chunk's first word. */
  onWord(chunk: number, word: number): void;
}

/** The capsule's steps, so the two agree. */
export const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const AHEAD = 3;
const RETRY_MS = 1000;

/** The part of HTMLAudioElement this needs, so a test can stand in for it. */
export type Sound = Pick<HTMLAudioElement,
  "src" | "currentTime" | "playbackRate" | "defaultPlaybackRate" | "play" | "pause" | "onended" | "onerror">;

interface Speech {
  url: string;
  timings: Span[];
}

export class Player {
  private chunks: Said[] = [];
  private speeches = new Map<number, Promise<Speech>>();
  private preferences: Preferences = { voices: {}, speed: 1 };
  private index = 0;
  private word = -1;
  private status: State["status"] = "idle";
  private problem: string | undefined;
  /** Bumped by whatever makes the work in flight out of date. */
  private turn = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private timings: Span[] = [];
  private loaded = false;
  private client = "";
  /** So that the end of one reading is never said after the start of the next. */
  private said: Promise<unknown> = Promise.resolve();

  private ask: Ask;
  private listener: Listener;
  private sound: Sound;

  constructor(ask: Ask, listener: Listener, sound: Sound = new Audio()) {
    this.ask = ask;
    this.listener = listener;
    this.sound = sound;
  }

  async start(chunks: Said[], client: string): Promise<void> {
    this.stop();
    const turn = ++this.turn;
    this.chunks = chunks;
    this.index = 0;
    this.set("loading");
    this.client = client;
    try {
      await this.said;
      // Anything else that is reading stops first; then the voices and the speed, as Settings has
      // them now.
      await this.ask("POST", "/integrations/started", { client });
      this.preferences = await askJson<Preferences>(this.ask, "GET", "/preferences");
    } catch {
      if (turn === this.turn) this.fail("Calliope is not running on this Mac");
      return;
    }
    if (turn === this.turn) void this.playAt(0);
  }

  toggle(): void {
    if (this.status === "playing") {
      this.sound.pause();
      this.set("paused");
    } else if (this.status === "paused") {
      if (this.loaded) this.resume();
      else void this.playAt(this.index);
    }
  }

  skip(by: number): void {
    if (this.status === "idle") return;
    const wanted = Math.max(0, Math.min(this.sentences - 1, (this.chunks[this.index]?.sentence ?? 0) + by));
    void this.playAt(this.chunks.findIndex((chunk) => chunk.sentence === wanted));
  }

  changeRate(by: number): void {
    const now = RATES.findIndex((rate) => rate >= this.preferences.speed);
    const speed = RATES[Math.max(0, Math.min(RATES.length - 1, (now === -1 ? RATES.length - 1 : now) + by))] ?? 1;
    this.preferences = { ...this.preferences, speed };
    this.sound.playbackRate = speed;
    this.set(this.status);
    // One speed for the capsule, the menu and here.
    this.ask("POST", "/preferences", { speed }).catch(() => undefined);
  }

  private get sentences(): number {
    return (this.chunks.at(-1)?.sentence ?? -1) + 1;
  }

  stop(): void {
    if (this.status === "idle") return;
    this.silence();
    this.set("idle");
  }

  private silence(): void {
    this.turn++;
    clearInterval(this.timer);
    this.sound.onended = null;
    this.sound.onerror = null;
    this.sound.pause();
    this.loaded = false;
    for (const speech of this.speeches.values()) speech.then(({ url }) => URL.revokeObjectURL(url), () => undefined);
    this.speeches.clear();
  }

  private fail(problem: string): void {
    this.silence();
    this.problem = problem;
    this.set("idle");
    this.problem = undefined;
  }

  private set(status: State["status"]): void {
    if (status === "idle" && this.status !== "idle") {
      this.said = this.ask("POST", "/integrations/finished", { client: this.client }).catch(() => undefined);
    }
    this.status = status;
    this.listener.onState({
      status, index: this.chunks[this.index]?.sentence ?? 0, count: this.sentences, rate: this.preferences.speed,
      ...(this.problem === undefined ? {} : { problem: this.problem }),
    });
  }

  private async playAt(index: number): Promise<void> {
    const turn = ++this.turn;
    clearInterval(this.timer);
    this.sound.onended = null;
    this.sound.pause();
    this.loaded = false;
    this.index = index;
    this.word = -1;
    this.set("loading");
    this.listener.onWord(index, -1);
    const here = (): boolean => turn === this.turn;

    let speech: Speech;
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
      // From here the next one is what is being read: paused in the gap, play starts that.
      this.loaded = false;
      this.index = index + 1;
      const pause = ((this.chunks[index]?.pause ?? 0) * 1000) / this.preferences.speed;
      setTimeout(() => {
        if (here() && this.status !== "paused") void this.playAt(index + 1);
      }, pause);
    };
    this.loaded = true;
    this.resume();
  }

  private resume(): void {
    const turn = this.turn;
    this.set("playing");
    this.sound.play().catch((error: unknown) => {
      // Cut short by the next chunk is not a failure; refused by the browser is.
      if (turn === this.turn && this.status === "playing" && (error as Error).name !== "AbortError") this.set("paused");
    });
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 30);
  }

  private tick(): void {
    const at = this.sound.currentTime;
    const word = this.timings.findLastIndex((timing) => timing.start <= at);
    if (word === this.word) return;
    this.word = word;
    this.listener.onWord(this.index, word);
  }

  /** One after another, in order: the proxy has one voice, and the next chunk is wanted first. */
  private async prefetch(index: number, turn: number): Promise<void> {
    for (const [old, speech] of this.speeches) {
      if (old < index - 1) {
        this.speeches.delete(old);
        speech.then(({ url }) => URL.revokeObjectURL(url), () => undefined);
      }
    }
    for (let next = index + 1; next <= index + AHEAD && next < this.chunks.length; next++) {
      try {
        await this.fetch(next);
      } catch {
        return;   // said when it is its turn to play
      }
      if (turn !== this.turn) return;
    }
  }

  private fetch(index: number): Promise<Speech> {
    const known = this.speeches.get(index);
    if (known) return known;
    const speech = this.synthesise(index).catch(async (error: unknown) => {
      // ONE RETRY, because the common failure is a proxy that is restarting: the daemon does that
      // whenever an engine setting changes.
      if (!(error instanceof Error) || error.name === "Refused") throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      return this.synthesise(index).catch((again: Error) => {
        throw again.name === "Refused" ? again : new Error("Calliope stopped answering");
      });
    });
    this.speeches.set(index, speech);
    speech.catch(() => this.speeches.get(index) === speech && this.speeches.delete(index));
    return speech;
  }

  private async synthesise(index: number): Promise<Speech> {
    const chunk = this.chunks[index];
    if (!chunk) throw new Error("nothing to say");
    const { voices } = this.preferences;
    const [side, voice] = (voices[chunk.language] ?? voices["en"] ?? "mac/af_heart").split("/");
    const answer = await this.ask("POST", "/v1/audio/speech", {
      model: side === "calliope" ? "calliope/kokoro" : "kokoro", voice, input: chunk.text, response_format: "wav",
    });
    if (answer.status !== 200) {
      const error = new Error(refusal(answer));
      error.name = "Refused";
      throw error;
    }
    const timings = parseTimings(answer.header("X-Word-Timings"), chunk.text.split(" ").length)
      ?? estimateTimings(chunk.text, wavSeconds(answer.bytes));
    return { url: URL.createObjectURL(new Blob([answer.bytes], { type: "audio/wav" })), timings };
  }
}
