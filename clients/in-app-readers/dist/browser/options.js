// Built from clients/in-app-readers/src by build.mjs. Parts are MIT: see LICENSE-THIRD-PARTY.

// src/core/proxy.ts
var DEFAULT_PORT = 47815;

// src/browser/options.ts
var input = document.querySelector("#port");
var status = document.querySelector("#status");
async function check(port2) {
  const up = await fetch(`http://127.0.0.1:${port2}/health`).then((r) => r.ok, () => false);
  status.textContent = up ? "Calliope is answering on this port." : "Nothing is answering on this port. Is Calliope running?";
}
var { port } = await chrome.storage.local.get({ port: DEFAULT_PORT });
input.value = String(port);
void check(port);
input.addEventListener("change", () => {
  const value = input.valueAsNumber;
  if (!input.checkValidity() || !Number.isInteger(value)) {
    status.textContent = "A port is a number from 1024 to 65535.";
    return;
  }
  void chrome.storage.local.set({ port: value }).then(() => check(value));
});
