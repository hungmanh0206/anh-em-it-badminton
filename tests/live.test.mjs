import assert from "node:assert/strict";
import test from "node:test";
import { reloadOnRejoin } from "../app/ui/live.ts";

test("a channel reloads on every join after the first, never on errors", () => {
  let reloads = 0;
  const status = reloadOnRejoin(() => { reloads += 1; });
  status("SUBSCRIBED");
  assert.equal(reloads, 0);
  status("CHANNEL_ERROR");
  status("TIMED_OUT");
  assert.equal(reloads, 0);
  status("SUBSCRIBED");
  status("SUBSCRIBED");
  assert.equal(reloads, 2);
});
