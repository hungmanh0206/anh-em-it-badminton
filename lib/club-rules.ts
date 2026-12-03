// The club's rules in plain text, for the AI that answers members' questions (lib/club-ask.ts). Mirrors the Thể lệ page
// (Rules in app/page.tsx) and the ELO guide (EloGuideModal); keep them in step when either changes.
import { ELO_INITIAL_RATING, ELO_K_FACTOR, ELO_LEVEL_ONE_SIZE, ELO_SCALE, ELO_SPLIT_GAP } from "@/lib/elo/constants";
import { LEVEL_RULES_FROM, LEVEL_TWO_FIRST_SLOT } from "@/lib/draw-reassign";

const fromLabel = LEVEL_RULES_FROM.split("-").reverse().join("/");

export const CLUB_RULES = `THỂ LỆ CLB CẦU LÔNG ANH EM IT
- Chơi đánh đôi (2 vs 2) mỗi thứ Bảy; mỗi người đánh đúng 4 trận một buổi; tối đa 12 người một buổi; lịch chỉ tạo khi có từ 5 người.
- Quy trình mỗi buổi: 1) Điểm danh tham gia / không tham gia. 2) Chọn số trên vòng quay. 3) Thi đấu, Admin hoặc Sub-admin nhập điểm từng trận; BXH tháng cập nhật ngay.
- Chọn số: buổi 5 người chọn số 1–5, không phân Level. Từ 6 người, Level 1 bốc từ số 1, Level 2 bốc từ số ${LEVEL_TWO_FIRST_SLOT}; mỗi Level có đúng bằng số người tham gia, ai vắng thì bỏ số cuối của Level đó.
- Level: ${ELO_LEVEL_ONE_SIZE} thành viên ELO cao nhất là Level 1, còn lại Level 2 (áp dụng từ buổi ${fromLabel}; trước đó là 4 người ELO cao nhất). Level theo ELO, không theo điểm thưởng tháng; chốt tháng thì Level tháng sau theo BXH ELO.
- Lịch đấu: ưu tiên đủ 4 trận mỗi người, hạn chế lặp đồng đội (không làm đồng đội quá 1 lần/tuần nếu được), rồi cân bằng theo Level. Các kiểu trận: L1+L1 vs L1+L1, L1+L2 vs L1+L2, L2+L2 vs L2+L2.
- Điểm BXH tháng: thắng +1 điểm, thua 0. BXH xếp theo điểm, rồi hiệu số, rồi điểm thắng, rồi ít trận hơn. Lưu điểm thắng, điểm thua, hiệu số, số trận. Vắng buổi nào thì không được bù trận buổi đó.
- Chốt tháng: sau khi buổi thứ Bảy cuối tháng nhập đủ điểm, Admin chốt BXH tháng; người hạng 1 là nhà vô địch tháng (vào Bảng vàng).
- Giải thưởng tháng: Vô địch 1 áo cầu lông tối đa 200k (đắt hơn tự bù); Á quân 2 cuốn cán Yonex hoặc 1 đôi tất cao cấp khoảng 80–100k; Giải ba 1 đôi tất thủ công hoặc 1 cuốn cán Yonex khoảng 40–50k; Giải tư 2 cuốn cán rẻ khoảng 20k. Tổng khoảng 350k.
- ELO: ai cũng bắt đầu ${ELO_INITIAL_RATING}. ELO đội = trung bình 2 người. Kỳ vọng thắng E = 1 / (1 + 10^((ELO đối thủ − ELO đội) / ${ELO_SCALE})). Đội thắng được cộng tổng 2 × ${ELO_K_FACTOR} × (1 − E đội thắng), đội thua bị trừ đúng bằng số đó. Chia trong đội theo chênh ELO giữa 2 đồng đội (mức chia = chênh ÷ ${ELO_SPLIT_GAP}, tối đa 100%): đội thắng thì người ELO thấp hơn được cộng nhiều hơn, đội thua thì người ELO cao hơn bị trừ nhiều hơn. Ví dụ hai đội ngang nhau: mỗi người ±16.
- Thống kê: trận sát nút là thắng cách 2 điểm trở xuống; deuce là đội thắng ghi trên 21; thắng đậm là cách 10 điểm trở lên; thắng ngược kèo là thắng khi ELO cho đội mình dưới 50%.`;
