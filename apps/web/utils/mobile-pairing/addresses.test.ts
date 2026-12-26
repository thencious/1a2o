import { expect, it } from "vitest";
import { suggestAddresses } from "./addresses";

const address = (ip: string, internal = false) => ({
  family: "IPv4" as const,
  internal,
  address: ip,
  netmask: "255.255.255.0",
  mac: "",
  cidr: null,
});
it("prefers a real Wi-Fi interface without hiding VPN and virtual alternatives", () => {
  expect(
    suggestAddresses({
      Tailscale: [address("100.64.0.5")],
      "vEthernet (WSL)": [address("172.30.0.1")],
      Ethernet: [address("10.1.1.1")],
      "Wi-Fi": [address("192.168.1.2"), address("192.168.1.2")],
    }),
  ).toEqual([
    "http://192.168.1.2:3012",
    "http://10.1.1.1:3012",
    "http://100.64.0.5:3012",
    "http://172.30.0.1:3012",
  ]);
});
it("ignores public, absent, internal and unsupported interfaces", () => {
  expect(
    suggestAddresses({
      offline: undefined,
      other: [
        address("100.128.0.1"),
        address("172.32.0.1"),
        address("10.0.0.1", true),
      ],
    }),
  ).toEqual([]);
});
