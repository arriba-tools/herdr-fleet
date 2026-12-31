import { exec } from "herdr";
import { PREVIEWS } from "./actions.js";
import { isThread, parseThreads, threadsQuery } from "./view.js";

const FRESH_MS = 60000, BATCH = 10;
const known = new Map(); // page → { at, title, state }
export const threadAt = (page) => known.get(page);

// Reads the title and state of the pull requests and issues among these links.
export async function readThreads(links) {
  const pages = links.map((link) => link.page).filter((page) => isThread(page) && Date.now() - (known.get(page)?.at ?? 0) > FRESH_MS);
  const batches = [];
  for (let i = 0; i < pages.length; i += BATCH) batches.push(pages.slice(i, i + BATCH));
  await Promise.all(batches.map(readSome));
}

async function readSome(pages) {
  // gh fails when one can't be read, but still prints the rest.
  const r = await exec("gh", ["api", "graphql", "-f", `query=${threadsQuery(pages)}`], { timeout: 20000 }).catch(() => null);
  parseThreads(r?.stdout, pages)?.forEach((thread, i) => known.set(pages[i], { at: Date.now(), ...thread }));
  PREVIEWS.turn++;
}
