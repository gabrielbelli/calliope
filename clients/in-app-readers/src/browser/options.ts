/** The one setting there is: where Calliope listens, for whoever moved it. */
import { DEFAULT_PORT } from "../core/proxy.ts";

const input = document.querySelector<HTMLInputElement>("#port")!;
const status = document.querySelector<HTMLElement>("#status")!;

async function check(port: number): Promise<void> {
  const up = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false);
  status.textContent = up ? "Calliope is answering on this port." : "Nothing is answering on this port. Is Calliope running?";
}

const { port } = await chrome.storage.local.get({ port: DEFAULT_PORT }) as { port: number };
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
