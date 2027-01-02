import assert from "node:assert/strict";
import test from "node:test";
import { hasJargon } from "../lib/ai-jargon.js";

test("old-voice texts are found, plain ones and the club's name are not", () => {
  assert.equal(hasJargon("Cả đội được một phen \"fix bug\" mệt nghỉ"), true);
  assert.equal(hasJargon("Tháng này đã deploy thành công"), true);
  assert.equal(hasJargon("dạo này hệ thống ELO chạy mượt"), true);
  assert.equal(hasJargon("Chào anh em IT, buổi thứ Bảy sôi nổi, thắng 21-19 nghẹt thở"), false);
  assert.equal(hasJargon("Vào app mà xem bảng xếp hạng, đội cửa dưới lật kèo đẹp"), false);
  assert.equal(hasJargon("Đập cầu như búa bổ, devil"), false);
});
