import test from "node:test";
import assert from "node:assert/strict";
import { parseZaloCommand } from "../lib/zalo-command.js";

test("«bốc số cho mọi người» opens the draw and draws for everyone; «chốt điểm danh» only opens it", () => {
  for (const text of ["bốc số cho mọi người", "bốc số cho cả nhà đi", "chọn số giúp tất cả", "bot ơi bốc số hộ mọi người nhé"]) {
    const parsed = parseZaloCommand(text);
    assert.equal(parsed.kind, "open_draw", text);
    assert.equal(parsed.drawAll, true, text);
  }
  for (const text of ["chốt điểm danh", "mở chọn số", "xác nhận điểm danh và chọn số"]) {
    const parsed = parseZaloCommand(text);
    assert.equal(parsed.kind, "open_draw", text);
    assert.notEqual(parsed.drawAll, true, text);
  }
  assert.equal(parseZaloCommand("bốc số").kind, "draw");
});
