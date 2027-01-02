import assert from "node:assert/strict";
import test from "node:test";
import { claimsAction } from "../lib/zalo-guard.js";

test("a free answer that claims the bot acted is caught", () => {
  for (const answer of [
    "Admin vắng mặt nhưng điều hành từ xa mượt như chạy script! Em đã bốc số xong cho 6 anh em tuần này: • A: số 1",
    "Mình vừa quay số cho cả nhóm rồi nhé",
    "Đã lưu tỉ số trận 3: 21-15",
    "Em đã tạo lịch xong, mọi người xem app nhé",
    "Đã ghi nhận anh có mặt buổi 03/01",
    "Em đã điểm danh giúp anh rồi",
    "Bot đã dời buổi sang chủ nhật",
    "Đã mở chọn số cho buổi này",
  ]) assert.equal(claimsAction(answer), true, answer);
});

test("a free answer about what happened is sent", () => {
  for (const answer of [
    "Quý đã bốc số 3, Hùng số 5.",
    "Còn 2 người chưa bốc số: A, B. Admin nhắc bot «bốc số cho mọi người» để bốc luôn.",
    "Trận 3 tuần trước A + B thắng 21-15.",
    "Buổi tuần này dời sang Chủ nhật 03/01, 07:00 – 09:00.",
    "Bạn muốn bốc số thì nhắn «bốc số» nhé.",
    "Mình chưa làm gì cả: bạn nhắn «bốc số cho mọi người» nhé.",
  ]) assert.equal(claimsAction(answer), false, answer);
});
