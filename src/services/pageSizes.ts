import { parseImageSize, type PageSize } from './readerLayout';

const HEADER_BYTES = 4096;
// JPEGs with embedded colour profiles can keep their dimensions further in.
const LARGE_HEADER_BYTES = 65536;
const PROBE_TIMEOUT_MS = 6000;
const CONCURRENCY = 6;
const MAX_CACHED_SIZES = 3000;

const sizeCache = new Map<string, PageSize>();
const hostsWithoutRanges = new Set<string>();

export function getPageSize(url: string): PageSize | undefined {
  return sizeCache.get(url);
}

export function rememberPageSize(url: string, size: PageSize): void {
  sizeCache.set(url, size);
  if (sizeCache.size > MAX_CACHED_SIZES) {
    sizeCache.delete(sizeCache.keys().next().value as string);
  }
}

function hostOf(url: string): string {
  return url.split('/')[2] ?? url;
}

async function readHeader(
  url: string,
  headers: Record<string, string>,
  byteCount: number
): Promise<Uint8Array | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { ...headers, Range: `bytes=0-${byteCount - 1}` },
      signal: controller.signal,
    });
    // A plain 200 means the server sends whole images, so stop probing that host.
    if (res.status === 200) hostsWithoutRanges.add(hostOf(url));
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Learns page dimensions before the images load. Failures are ignored: onLoad fills the gaps. */
export async function probePageSizes(
  urls: string[],
  headers: Record<string, string>,
  isCancelled: () => boolean = () => false
): Promise<void> {
  const queue = urls.filter((u) => !sizeCache.has(u));
  const worker = async () => {
    for (let url = queue.shift(); url && !isCancelled(); url = queue.shift()) {
      if (hostsWithoutRanges.has(hostOf(url))) continue;
      const head = await readHeader(url, headers, HEADER_BYTES);
      if (!head) continue;
      let size = parseImageSize(head);
      const isJpeg = head[0] === 0xff && head[1] === 0xd8;
      if (!size && isJpeg && !hostsWithoutRanges.has(hostOf(url))) {
        const more = await readHeader(url, headers, LARGE_HEADER_BYTES);
        size = more ? parseImageSize(more) : null;
      }
      if (size) rememberPageSize(url, size);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
}
