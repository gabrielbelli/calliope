/**
 * The service worker: finds the selection in the tab in front, and keeps the offscreen page alive.
 *
 * It holds nothing itself, because Chromium stops it after 30 idle seconds. What has to last --
 * the line to Calliope and the voice -- lives in the offscreen page.
 */
import { DEFAULT_PORT } from "../core/proxy.ts";
import type { Found, Settings, ToWorker } from "./messages.ts";

const MENU = "read-selection";
const KEEP = "keep-offscreen";

let creating: Promise<void> | null = null;

async function ensureOffscreen(): Promise<void> {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen.createDocument({
    url: "offscreen.html",
    // NOT AUDIO_PLAYBACK, though it plays: a page with that reason is closed after 30 seconds of
    // silence, and this one also waits for the hotkey.
    reasons: [chrome.offscreen.Reason.BLOBS],
    justification: "Plays speech from Calliope on this Mac and waits for its keyboard shortcut.",
  }).finally(() => { creating = null; });
  await creating;
}

async function settings(): Promise<Settings> {
  const saved = await chrome.storage.local.get({ port: DEFAULT_PORT, client: "" });
  const found = saved as unknown as Settings;
  if (found.client === "") {
    found.client = crypto.randomUUID();
    await chrome.storage.local.set({ client: found.client });
  }
  return found;
}

/** The frame of `tab` with a selection in it to read, if a page that may be read has one. */
async function find(tab: chrome.tabs.Tab | undefined): Promise<Found | null> {
  if (tab?.id === undefined) return null;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["content.js"], injectImmediately: true });
    const frames = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      injectImmediately: true,   // a frame that is still loading holds up nothing
      func: () => ({ ready: globalThis.calliopeReader?.prepare() ?? false, focused: document.hasFocus() }),
    });
    const ready = frames.filter((frame) => frame.result?.ready);
    // A frame deeper in is focused along with the ones around it; the last one is the innermost.
    const frame = ready.findLast(({ result }) => result?.focused) ?? ready[0];
    return frame ? { tab: tab.id, frame: frame.frameId } : null;
  } catch {
    return null;   // the browser's own pages, its store, a PDF: nothing may read those
  }
}

async function begin({ tab, frame }: Found): Promise<void> {
  await ensureOffscreen();
  await chrome.scripting.executeScript({
    target: { tabId: tab, frameIds: [frame] },
    injectImmediately: true,
    func: () => globalThis.calliopeReader?.begin(),
  });
}

/** The tab being looked at -- only when this browser is the window in front, and this profile's. */
async function tabInFront(): Promise<chrome.tabs.Tab | undefined> {
  const window = await chrome.windows.getLastFocused({ populate: true });
  return window.focused ? window.tabs?.find((tab) => tab.active) : undefined;
}

async function read(tab: chrome.tabs.Tab | undefined): Promise<void> {
  const found = await find(tab);
  if (found) return begin(found);
  await chrome.action.setBadgeBackgroundColor({ color: "#7a3e33" });
  await chrome.action.setBadgeText({ text: "?" });
  await chrome.action.setTitle({ title: "Select some text in the page first" });
  setTimeout(() => {
    void chrome.action.setBadgeText({ text: "" });
    void chrome.action.setTitle({ title: "" });
  }, 3000);
}

chrome.runtime.onMessage.addListener((message: ToWorker, _sender, reply) => {
  if (message.to !== "worker") return false;
  if (message.type === "settings") void settings().then(reply);
  else if (message.type === "find") void tabInFront().then(find).catch(() => null).then(reply);
  else void begin(message).then(() => reply(true), () => reply(false));
  return true;   // answered later
});

chrome.contextMenus.onClicked.addListener((_info, tab) => void read(tab));
chrome.action.onClicked.addListener((tab) => void read(tab));
chrome.alarms.onAlarm.addListener(() => void ensureOffscreen());
chrome.runtime.onStartup.addListener(() => void ensureOffscreen());
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU, title: "Read aloud with Calliope", contexts: ["selection"] });
  void chrome.alarms.create(KEEP, { periodInMinutes: 1 });
  void ensureOffscreen();
});
// A new port is a new line: the offscreen page reads it when it starts.
chrome.storage.onChanged.addListener((changes) => {
  if (changes["port"]) void chrome.offscreen.closeDocument().catch(() => undefined).then(ensureOffscreen);
});
void ensureOffscreen();
