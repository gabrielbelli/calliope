/** What the three parts of the extension say to each other. */
import type { Said, State } from "../core/player.ts";

export const PORT_NAME = "calliope-reader";

/** From the page to the voice, over one port per reading: closing the port stops the voice. */
export type ToVoice =
  | { type: "start"; chunks: Said[] }
  | { type: "toggle" }
  | { type: "skip"; by: number }
  | { type: "rate"; by: number };

export type ToPage =
  | { type: "state"; state: State }
  | { type: "word"; chunk: number; word: number };

/** From the offscreen page, which has no tabs, to the service worker, which has. */
export type ToWorker =
  | { to: "worker"; type: "settings" }
  | { to: "worker"; type: "find" }
  | { to: "worker"; type: "begin"; tab: number; frame: number };

export interface Settings {
  port: number;
  client: string;
}

export interface Found {
  tab: number;
  frame: number;
}

/** What content.ts leaves in the page for the service worker to call. */
export interface PageReader {
  prepare(): boolean;
  begin(): void;
}
