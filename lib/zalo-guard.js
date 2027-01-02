// The Zalo bot's free answers (lib/club-ask.ts) only talk: every change in the app goes through a command of the webhook.
// An answer that claims the bot did something (drew numbers, saved a score, checked someone in…) is never sent.

/** A free AI answer that says the bot did something in the app (it cannot: only the commands act). */
export function claimsAction(answer) {
  const text = answer.normalize("NFC").toLowerCase();
  return /(?:^|[^a-zà-ỹ])(?:em|mình|bot|tôi|tớ|tui)?\s*(?:đã|vừa|xong)\s+(?:bốc|quay|chọn)\s+số\s+(?:xong\s+)?(?:cho|hộ|giúp)/u.test(text)
    || /(?:bốc|quay|chọn)\s+số\s+xong/u.test(text)
    || /(?:đã|vừa)\s+(?:lưu|ghi|nhập|cập nhật)\s+(?:xong\s+)?(?:tỉ số|tỷ số|điểm|kết quả)/u.test(text)
    || /(?:đã|vừa)\s+(?:tạo|xếp|chốt)\s+(?:xong\s+)?lịch/u.test(text)
    || /(?:đã|vừa)\s+(?:điểm danh|báo vắng)\s+(?:cho|hộ|giúp)/u.test(text)
    || /đã ghi nhận\s+.{1,40}?\s+(?:có mặt|tham gia|báo vắng|vắng)/u.test(text)
    || /(?:đã|vừa)\s+(?:dời|hủy|huỷ)\s+buổi/u.test(text)
    || /(?:đã|vừa)\s+(?:mở|xác nhận)\s+(?:chọn số|điểm danh)/u.test(text);
}

