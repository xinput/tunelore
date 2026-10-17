import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

import type { Types } from "mongoose";

import { UserModel } from "../database/Models";

// Loopback, private, link-local, CGNAT, multicast and reserved ranges.
const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

// IPv4-mapped IPv6, dotted ("::ffff:127.0.0.1") or as URLs write it
// ("::ffff:7f00:1"). A ::ffff:0:0/96 rule in the BlockList would also match
// every plain IPv4 address, so these are unwrapped instead.
const MAPPED_DOTTED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;
const MAPPED_HEX = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i;

function mappedV4(address: string): string | null {
  const dotted = MAPPED_DOTTED.exec(address);
  if (dotted) return dotted[1]!;
  const hex = MAPPED_HEX.exec(address);
  if (!hex) return null;
  const hi = parseInt(hex[1]!, 16);
  const lo = parseInt(hex[2]!, 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

export function isPublicAddress(address: string): boolean {
  const v4 = mappedV4(address);
  if (v4) return isPublicAddress(v4);
  const family = isIP(address);
  if (family === 0) return false;
  return !blocked.check(address, family === 4 ? "ipv4" : "ipv6");
}

/** True when every address the URL's host resolves to is public. */
export async function isPublicUrl(raw: string): Promise<boolean> {
  let host: string;
  try {
    host = new URL(raw).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (isIP(host)) return isPublicAddress(host);
  try {
    const addresses = await lookup(host, { all: true });
    return (
      addresses.length > 0 && addresses.every((a) => isPublicAddress(a.address))
    );
  } catch {
    return false;
  }
}

/**
 * Admins may send to a server on the LAN (a self-hosted ntfy). Other users
 * may not: the server would post to internal hosts on their behalf.
 */
export async function mayUsePrivateUrls(
  userId: Types.ObjectId | string,
): Promise<boolean> {
  const user = await UserModel.findById(userId).select({ admin: 1 }).lean();
  return Boolean(user?.admin);
}

/** Null when `url` is allowed for this user, else an error code. */
export async function ntfyUrlError(
  userId: Types.ObjectId | string,
  url: string,
): Promise<string | null> {
  if ((await mayUsePrivateUrls(userId)) || (await isPublicUrl(url))) {
    return null;
  }
  return "NTFY_URL_NOT_PUBLIC";
}
