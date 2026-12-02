import { describe, expect, it } from "vitest";
import { checkUrl, isPublicAddress } from "./classifier";

describe("rule 1: the address must name a host that a public shop can own", () => {
  it("accepts an https address with a host name and no user information", () => {
    const url = checkUrl("https://shop.example:8443/products/socks?color=red");
    expect(url?.hostname).toBe("shop.example");
  });

  it("refuses an address that does not use https", () => {
    expect(checkUrl("http://shop.example/")).toBeNull();
  });

  it("refuses an address with user information", () => {
    expect(checkUrl("https://user:pass@shop.example/")).toBeNull();
  });

  it("refuses a literal IPv4 address in every form the URL parser accepts", () => {
    expect(checkUrl("https://203.0.113.10/")).toBeNull();
    expect(checkUrl("https://0x7f000001/")).toBeNull();
    expect(checkUrl("https://2130706433/")).toBeNull();
    expect(checkUrl("https://127.1/")).toBeNull();
  });

  it("refuses a literal IPv6 address", () => {
    expect(checkUrl("https://[2001:db8::1]/")).toBeNull();
  });

  it("refuses localhost and each name under .localhost, .local, and .internal", () => {
    for (const host of ["localhost", "shop.localhost", "printer.local", "wiki.internal"]) {
      expect(checkUrl(`https://${host}/`), host).toBeNull();
    }
  });

  it("refuses a text that is no address", () => {
    expect(checkUrl("not an address")).toBeNull();
  });
});

describe("rule 2: each address that the name resolves to must be public", () => {
  it("accepts public IPv4 and IPv6 addresses", () => {
    expect(isPublicAddress("203.0.113.10")).toBe(true);
    expect(isPublicAddress("2001:db8::1")).toBe(true);
    expect(isPublicAddress("2a00:1450:4001:81::200e")).toBe(true);
  });

  it("refuses the loopback, private, shared, link-local, benchmark, and reserved IPv4 blocks", () => {
    const refused = [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "100.64.0.1",
      "169.254.169.254",
      "198.18.0.1",
      "198.19.255.255",
      "0.0.0.0",
      "0.1.2.3",
      "240.0.0.1",
      "255.255.255.255",
    ];
    for (const address of refused) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it("accepts the addresses just outside each refused block", () => {
    const accepted = [
      "172.15.255.255",
      "172.32.0.0",
      "100.63.255.255",
      "100.128.0.0",
      "198.17.255.255",
      "198.20.0.0",
      "223.255.255.255",
      "9.255.255.255",
      "11.0.0.0",
    ];
    for (const address of accepted) {
      expect(isPublicAddress(address), address).toBe(true);
    }
  });

  it("refuses the loopback, unique-local, link-local, and unspecified IPv6 addresses", () => {
    const refused = ["::1", "fd00::1", "fdff::1", "fe80::1", "febf::1", "::"];
    for (const address of refused) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it("refuses an IPv6 address that carries a refused IPv4 address at its end", () => {
    const refused = [
      "::ffff:10.0.0.1",
      "::ffff:127.0.0.1",
      "::ffff:a00:1",
      "64:ff9b::192.168.1.1",
      "::10.0.0.1",
    ];
    for (const address of refused) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it("accepts an IPv6 address that carries a public IPv4 address at its end", () => {
    expect(isPublicAddress("::ffff:203.0.113.10")).toBe(true);
  });

  it("refuses an address that it cannot parse", () => {
    expect(isPublicAddress("not-an-address")).toBe(false);
    expect(isPublicAddress("2001:db8:::1")).toBe(false);
    expect(isPublicAddress("1.2.3.4.5")).toBe(false);
  });
});
