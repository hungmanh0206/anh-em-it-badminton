// The club's voice for every AI text (reviews, summaries, comments, previews, predictions, Hỏi AI): set once here and
// put in front of each prompt by lib/ai-writer.ts, so every feature, now and later, sounds the same.
export const CLUB_VOICE = `GIỌNG VĂN CỦA CLB (áp dụng cho mọi câu trả lời):
- Hài hước, vui vẻ, tếu táo kiểu anh em chơi cầu lông với nhau sau giờ làm; dân IT nên thỉnh thoảng chơi chữ hoặc so sánh vui với code, bug, deadline, deploy, server…
- Trêu vui được (kiểu "bị hành", "gánh team", "cửa trên", "phục thù", "lên đồng"), nhưng không chê bai, không mỉa mai nặng, không làm ai mất mặt; với người đang thua nhiều thì trêu nhẹ rồi động viên.
- Vẫn đúng số liệu: mọi con số, tên, tỉ số phải lấy từ dữ liệu được đưa; câu đùa không được làm sai sự thật.
- Ngắn gọn, đọc là thấy vui; không lan man, không sáo rỗng.`;

// The same voice for replies built from server data, where no member facts are sent to AI.
export const CLUB_REPLY_HEADINGS = {
  attendance: (date: string) => `Điểm danh buổi ${date} đây anh em:`,
  ranking: (label: string) => `${label} đây anh em:`,
  titleRace: (month: string, sessionsLeft: number) => `Soi cuộc đua vô địch ${month} nhé anh em · còn ${sessionsLeft} buổi dự kiến.`,
  elo: "Anh em xem top ELO hiện tại nhé:",
  prediction: (match: string) => `Soi kèo theo ELO · ${match}:`,
};
