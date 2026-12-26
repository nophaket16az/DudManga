import { KNOWN_STORIES } from './knownStoriesList';

export { KNOWN_STORIES };

/** For each address, the addresses of the same story. */
export type StoriesByAddress = ReadonlyMap<string, readonly string[]>;

export function storiesByAddress(stories: readonly (readonly string[])[]): StoriesByAddress {
  return new Map(stories.flatMap((story) => story.map((address) => [address, story] as const)));
}

let known: StoriesByAddress | null = null;

/** The stories that came with the app, so that nobody has to wait for them to be compared. */
export function getKnownStories(): StoriesByAddress {
  known ??= storiesByAddress(KNOWN_STORIES);
  return known;
}
