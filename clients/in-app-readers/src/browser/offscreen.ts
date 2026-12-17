/** The voice and the line to Calliope, in a page nobody sees that lasts as long as the browser. */
import { Player } from "../core/player.ts";
import { link, type Ask } from "../core/proxy.ts";
import { PORT_NAME, type Found, type Settings, type ToPage, type ToVoice, type ToWorker } from "./messages.ts";

const worker = <T>(message: ToWorker): Promise<T> => chrome.runtime.sendMessage(message);
// NOT AWAITED HERE: a page can connect the moment this one exists, and a listener added after an
// await would not be there yet.
const settings = worker<Settings>({ to: "worker", type: "settings" });

const ask: Ask = async (method, path, body, signal) => {
  const { port } = await settings;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
    ...(signal === undefined ? {} : { signal }),
  });
  return { status: response.status, header: (name) => response.headers.get(name), bytes: await response.arrayBuffer() };
};

/** The page being read. One at a time: a second one takes over. */
let page: chrome.runtime.Port | null = null;
const tell = (message: ToPage): void => page?.postMessage(message);
const player = new Player(ask, {
  onState: (state) => tell({ type: "state", state }),
  onWord: (chunk, word) => tell({ type: "word", chunk, word }),
});

chrome.runtime.onConnect.addListener((next) => {
  if (next.name !== PORT_NAME) return;
  player.stop();
  page?.disconnect();
  page = next;
  next.onMessage.addListener((message: ToVoice) => {
    if (page !== next) return;
    if (message.type === "start") void settings.then(({ client }) => { if (page === next) void player.start(message.chunks, client); });
    else if (message.type === "toggle") player.toggle();
    else if (message.type === "skip") player.skip(message.by);
    else player.changeRate(message.by);
  });
  // The controls were closed, or the tab was, or it went to another page.
  next.onDisconnect.addListener(() => {
    if (page !== next) return;
    page = null;
    player.stop();
  });
});

/** Which browser this is, as macOS names it: that is how the daemon knows who is in front. */
function bundle(): string {
  if ("brave" in navigator) return "com.brave.Browser";
  const brands = (navigator as { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands ?? [];
  const is = (name: string): boolean => brands.some(({ brand }) => brand === name);
  if (is("Microsoft Edge")) return "com.microsoft.edgemac";
  if (is("Opera")) return "com.operasoftware.Opera";
  return is("Google Chrome") ? "com.google.Chrome" : "org.chromium.Chromium";
}

void settings.then(({ client }) => link({
  ask, client, app: bundle(),
  async prepare() {
    const found = await worker<Found | null>({ to: "worker", type: "find" });
    return found && (() => void worker({ to: "worker", type: "begin", ...found }));
  },
  stop: () => player.stop(),
}, new AbortController().signal));

// CALLIOPE REPLACES THESE FILES WHEN IT IS UPDATED, and the browser goes on running the old ones
// until it restarts. Nothing is being read: take the new ones.
setInterval(async () => {
  const response = await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" }).catch(() => null);
  const there = await response?.json().catch(() => null) as { version: string } | null;
  if (page === null && there && there.version !== chrome.runtime.getManifest().version) chrome.runtime.reload();
}, 30_000);
