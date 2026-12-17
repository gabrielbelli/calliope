import assert from "node:assert/strict";
import { test } from "node:test";
import { Player, type Sound, type State } from "../src/core/player.ts";
import { link, type Answer, type Ask } from "../src/core/proxy.ts";

const answer = (status: number, body: object | ArrayBuffer, headers: Record<string, string> = {}): Answer => ({
  status,
  header: (name) => headers[name] ?? null,
  bytes: body instanceof ArrayBuffer ? body : new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer,
});
const settle = (ms = 5): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const CHUNKS = ["One two.", "Three."].map((text, sentence) => ({ text, language: "pt", pause: 0, sentence }));

function setUp(speech: () => Answer = () => answer(200, new ArrayBuffer(100), { "X-Word-Timings": "[[0,1],[1,2]]" })) {
  const calls: [string, object | undefined][] = [];
  const ask: Ask = async (_method, path, body) => {
    calls.push([path, body]);
    if (path === "/preferences") return answer(200, { voices: { pt: "calliope/pf_dora" }, speed: 1.5 });
    return path === "/v1/audio/speech" ? speech() : answer(200, {});
  };
  const sound: Sound = { src: "", currentTime: 0, playbackRate: 1, defaultPlaybackRate: 1,
                         play: async () => undefined, pause: () => undefined, onended: null, onerror: null };
  const states: State[] = [];
  const words: [number, number][] = [];
  const player = new Player(ask, { onState: (s) => states.push(s), onWord: (c, w) => words.push([c, w]) }, sound);
  const finish = () => (sound.onended as unknown as () => void)();
  return { player, calls, sound, states, words, finish };
}

test("reads chunk after chunk in the chosen voice, then says it is done", async () => {
  const { player, calls, sound, states, words, finish } = setUp();
  await player.start(CHUNKS, "me");
  await settle();
  assert.deepEqual(calls[0], ["/integrations/started", { client: "me" }]);
  assert.deepEqual(calls[2], ["/v1/audio/speech",
    { model: "calliope/kokoro", voice: "pf_dora", input: "One two.", response_format: "wav" }]);
  assert.equal(sound.playbackRate, 1.5);
  sound.currentTime = 1.2;
  await settle(50);
  assert.deepEqual(words, [[0, -1], [0, 1]]);
  finish();
  await settle();
  assert.equal(states.at(-1)?.index, 1);
  finish();
  assert.deepEqual([states.at(-1)?.status, states.at(-1)?.problem], ["idle", undefined]);
});

test("a refusal stops the reading and says why, without asking again", async () => {
  const { player, calls, states } = setUp(() => answer(503, { error: { message: "The voice is off" } }));
  await player.start(CHUNKS, "me");
  await settle();
  assert.deepEqual([states.at(-1)?.status, states.at(-1)?.problem], ["idle", "The voice is off"]);
  assert.equal(calls.filter(([path]) => path === "/v1/audio/speech").length, 1);
});

test("stopped while loading, nothing plays", async () => {
  const { player, states } = setUp();
  const starting = player.start(CHUNKS, "me");
  player.stop();
  await starting;
  await settle();
  assert.equal(states.at(-1)?.status, "idle");
  assert.ok(!states.some((state) => state.status === "playing"));
});

test("paused between two sentences, play goes on with the next", async () => {
  const { player, states, finish } = setUp();
  await player.start([{ ...CHUNKS[0]!, pause: 0.03 }, CHUNKS[1]!], "me");
  await settle();
  finish();
  player.toggle();
  await settle(60);
  assert.equal(states.at(-1)?.status, "paused");
  player.toggle();
  await settle();
  assert.deepEqual([states.at(-1)?.status, states.at(-1)?.index], ["playing", 1]);
  player.stop();
});

test("the line starts the reading only when the proxy says go", async () => {
  for (const go of [true, false]) {
    const ended = new AbortController();
    let started = 0;
    let polls = 0;
    const ask: Ask = async (_method, path) => {
      if (path === "/integrations/answer") return answer(200, { go });
      if (polls++ === 0) return answer(200, { command: "speak", id: 7 });
      await settle(20);
      return answer(200, {});
    };
    const line = link({ ask, app: "a", client: "b", prepare: async () => () => { started++; }, stop: () => undefined }, ended.signal);
    await settle(15);
    ended.abort();
    await line;
    assert.equal(started, go ? 1 : 0);
  }
});

test("paused and resumed within the gap, the finished sentence is not said again", async () => {
  const { player, states, words, finish } = setUp();
  await player.start([{ ...CHUNKS[0]!, pause: 0.2 }, CHUNKS[1]!], "me");
  await settle();
  finish();
  player.toggle();
  player.toggle();
  await settle();
  assert.deepEqual([states.at(-1)?.status, states.at(-1)?.index], ["playing", 1]);
  assert.deepEqual(words.map(([chunk]) => chunk), [0, 1]);
  player.stop();
});

test("a long sentence is one sentence to the counter and to the buttons", async () => {
  const { player, states, words } = setUp();
  const pieces = [0, 0, 1, 2].map((sentence) => ({ text: "Word.", language: "en", pause: 0, sentence }));
  await player.start(pieces, "me");
  await settle();
  player.skip(1);
  await settle();
  assert.deepEqual([states.at(-1)?.index, states.at(-1)?.count, words.at(-1)?.[0]], [1, 3, 2]);
  player.skip(-1);
  await settle();
  assert.equal(words.at(-1)?.[0], 0);
  player.stop();
});
