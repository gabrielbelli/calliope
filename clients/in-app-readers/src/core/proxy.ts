/**
 * Calliope's proxy on this Mac (clients/macos-player/server/server.py), and the line it calls us on.
 *
 * How a request is made is the host's: the extension has fetch, Obsidian has node's http, which
 * sends no Origin. Everything else is the same in both.
 */
export interface Answer {
  status: number;
  header(name: string): string | null;
  bytes: ArrayBuffer;
}

export type Ask = (method: "GET" | "POST", path: string, body?: object, signal?: AbortSignal) => Promise<Answer>;

export interface Preferences {
  /** "mac/af_heart" or "calliope/pf_dora", by language code. */
  voices: Record<string, string>;
  speed: number;
}

export const DEFAULT_PORT = 47815;

export async function askJson<T>(ask: Ask, method: "GET" | "POST", path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const answer = await ask(method, path, body, signal);
  if (answer.status !== 200) throw new Error(refusal(answer));
  return JSON.parse(new TextDecoder().decode(answer.bytes)) as T;
}

/** What the proxy said when it refused, in its own words. */
export function refusal(answer: Answer): string {
  try {
    const { error } = JSON.parse(new TextDecoder().decode(answer.bytes)) as { error: { message: string } };
    return error.message;
  } catch {
    return `Calliope answered ${answer.status}`;
  }
}

export interface LinkHost {
  ask: Ask;
  /** The application this runs in, by bundle identifier: what the daemon sees in front. */
  app: string;
  client: string;
  /** Is there a selection here to read? Returns what starts it, or null. */
  prepare(): Promise<(() => void) | null>;
  stop(): void;
}

/**
 * Wait for Calliope to ask for the selection, for as long as `signal` lives.
 *
 * The hotkey belongs to the daemon and nothing outside can start a conversation with an extension,
 * so this asks, and the proxy answers when there is something to do.
 */
export async function link(host: LinkHost, signal: AbortSignal): Promise<void> {
  const query = new URLSearchParams({ app: host.app, client: host.client });
  let wait = 1000;
  while (!signal.aborted) {
    try {
      const command = await askJson<{ command?: string; id?: number }>(
        host.ask, "GET", `/integrations/next?${query}`, undefined, signal);
      wait = 1000;
      if (command.command === "stop") host.stop();
      // Not awaited: the next poll must be up while this one is answered.
      else if (command.command === "speak") void answer(host, command.id).catch(() => undefined);
    } catch {
      if (signal.aborted) return;
      // Calliope is not running. Ask rarely: it costs nothing to find it a few seconds late.
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, 15000);
    }
  }
}

async function answer(host: LinkHost, id: number | undefined): Promise<void> {
  const begin = await host.prepare().catch(() => null);
  const { go } = await askJson<{ go: boolean }>(
    host.ask, "POST", "/integrations/answer", { id, client: host.client, taken: begin !== null });
  if (go) begin?.();
}
