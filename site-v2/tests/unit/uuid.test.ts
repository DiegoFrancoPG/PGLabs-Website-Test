import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "@/lib/uuid";

const V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("randomUUID", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the browser's own randomUUID when it has one", () => {
    expect(randomUUID()).toMatch(V4);
  });

  it("builds a version 4 UUID where randomUUID is missing (Safari before 15.4)", () => {
    const real = globalThis.crypto;
    vi.stubGlobal("crypto", {
      getRandomValues: real.getRandomValues.bind(real),
    });
    const ids = new Set(Array.from({ length: 200 }, () => randomUUID()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(V4);
  });
});
