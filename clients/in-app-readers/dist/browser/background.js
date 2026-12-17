// Built from clients/in-app-readers/src by build.mjs. Parts are MIT: see LICENSE-THIRD-PARTY.

// src/core/proxy.ts
var DEFAULT_PORT = 47815;

// src/browser/background.ts
var MENU = "read-selection";
var KEEP = "keep-offscreen";
var creating = null;
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen.createDocument({
    url: "offscreen.html",
    // NOT AUDIO_PLAYBACK, though it plays: a page with that reason is closed after 30 seconds of
    // silence, and this one also waits for the hotkey.
    reasons: [chrome.offscreen.Reason.BLOBS],
    justification: "Plays speech from Calliope on this Mac and waits for its keyboard shortcut."
  }).finally(() => {
    creating = null;
  });
  await creating;
}
async function settings() {
  const saved = await chrome.storage.local.get({ port: DEFAULT_PORT, client: "" });
  const found = saved;
  if (found.client === "") {
    found.client = crypto.randomUUID();
    await chrome.storage.local.set({ client: found.client });
  }
  return found;
}
async function find(tab) {
  if (tab?.id === void 0) return null;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["content.js"], injectImmediately: true });
    const frames = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      injectImmediately: true,
      // a frame that is still loading holds up nothing
      func: () => ({ ready: globalThis.calliopeReader?.prepare() ?? false, focused: document.hasFocus() })
    });
    const ready = frames.filter((frame2) => frame2.result?.ready);
    const frame = ready.findLast(({ result }) => result?.focused) ?? ready[0];
    return frame ? { tab: tab.id, frame: frame.frameId } : null;
  } catch {
    return null;
  }
}
async function begin({ tab, frame }) {
  await ensureOffscreen();
  await chrome.scripting.executeScript({
    target: { tabId: tab, frameIds: [frame] },
    injectImmediately: true,
    func: () => globalThis.calliopeReader?.begin()
  });
}
async function tabInFront() {
  const window = await chrome.windows.getLastFocused({ populate: true });
  return window.focused ? window.tabs?.find((tab) => tab.active) : void 0;
}
async function read(tab) {
  const found = await find(tab);
  if (found) return begin(found);
  await chrome.action.setBadgeBackgroundColor({ color: "#7a3e33" });
  await chrome.action.setBadgeText({ text: "?" });
  await chrome.action.setTitle({ title: "Select some text in the page first" });
  setTimeout(() => {
    void chrome.action.setBadgeText({ text: "" });
    void chrome.action.setTitle({ title: "" });
  }, 3e3);
}
chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.to !== "worker") return false;
  if (message.type === "settings") void settings().then(reply);
  else if (message.type === "find") void tabInFront().then(find).catch(() => null).then(reply);
  else void begin(message).then(() => reply(true), () => reply(false));
  return true;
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
chrome.storage.onChanged.addListener((changes) => {
  if (changes["port"]) void chrome.offscreen.closeDocument().catch(() => void 0).then(ensureOffscreen);
});
void ensureOffscreen();
