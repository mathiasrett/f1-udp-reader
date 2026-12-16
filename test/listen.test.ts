import { createSocket } from "node:dgram";
import { describe, expect, it } from "vitest";
import { listen, type Packet } from "../src/index.js";
import { packet, Writer } from "./build.js";

describe("listen", () => {
  it("decodes packets sent over UDP and reports skipped ones", async () => {
    const got: Packet[] = [];
    const skipped: string[] = [];
    const listener = await listen({ port: 0, address: "127.0.0.1", onPacket: (p) => got.push(p), onSkip: (r) => skipped.push(r.reason) });

    const event = packet(45, 3);
    new Writer(event).ascii("SSTA");
    const sender = createSocket("udp4");
    const send = (data: Buffer) => new Promise<void>((done) => sender.send(data, listener.port, "127.0.0.1", () => done()));
    await send(event);
    await send(packet(1325, 0, { format: 2024 }));
    await expect.poll(() => got.length + skipped.length).toBe(2);

    expect(got[0]).toMatchObject({ type: "event", data: { code: "SSTA" } });
    expect(skipped).toEqual(["unsupported-format"]);
    sender.close();
    await listener.close();
  });

  it("rejects when the port is taken", async () => {
    const first = await listen({ port: 0, address: "127.0.0.1", onPacket: () => {} });
    await expect(listen({ port: first.port, address: "127.0.0.1", onPacket: () => {} })).rejects.toMatchObject({ code: "EADDRINUSE" });
    await first.close();
  });
});
