import type { NetworkInterfaceInfo } from "node:os";

// Windows often enumerates a VPN or VM before the actual LAN adapter.
export function suggestAddresses(
  interfaces: Record<string, NetworkInterfaceInfo[] | undefined>,
) {
  const priorities = new Map<string, number>();
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const { address, family, internal } of addresses ?? []) {
      if (family !== "IPv4" || internal) continue;
      const vpn = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(address);
      if (!vpn && !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address))
        continue;
      const priority =
        /vethernet|docker|virtualbox|vmware|vbox|^br-|^veth/i.test(name)
          ? 3
          : vpn || /tailscale|wireguard|vpn|^tun|^tap/i.test(name)
            ? 2
            : /wi-?fi|wireless|^wl/i.test(name)
              ? 0
              : 1;
      priorities.set(address, Math.min(priority, priorities.get(address) ?? 3));
    }
  }
  return [...priorities]
    .sort((a, b) => a[1] - b[1])
    .map(([ip]) => `http://${ip}:3012`);
}
