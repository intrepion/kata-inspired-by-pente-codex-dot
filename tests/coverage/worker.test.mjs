import { test } from "node:test";
import assert from "node:assert/strict";
import { CENTER, fresh, legal, play,           } from "../../src/game.ts";

test("AI worker replies with a legal move or null for a finished game", async () => {
  const posted                       = [];
  const worker                                                                                              = {
    postMessage(move) { posted.push(move); },
  };
  Object.defineProperty(globalThis, "self", { configurable: true, value: worker });
  try {
    await import("../../src/worker.ts");
    assert.equal(typeof worker.onmessage, "function");
    worker.onmessage ({ data: structuredClone(fresh()) });
    const next = play(fresh(), CENTER);
    worker.onmessage ({ data: structuredClone(next) });
    worker.onmessage ({ data: { ...next, reason: "draw" } });
    assert.equal(posted.length, 3);
    assert.equal(posted[0], CENTER);
    assert.notEqual(posted[1], null);
    assert.equal(legal(next, posted[1] ), true);
    assert.equal(posted[2], null);
  } finally {
    Reflect.deleteProperty(globalThis, "self");
  }
});
