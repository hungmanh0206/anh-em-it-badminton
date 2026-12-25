// Every common way members ask the Zalo bot something, with the command(s) it may be read as. "question" means no fixed
// command: the AI answers from the club's data. A phrase read as the wrong command (e.g. «ai chưa chọn số» answered as
// «ai chưa điểm danh») fails here. Add the phrase whenever the bot misreads one in the group.
import assert from "node:assert/strict";
import test from "node:test";
import { parseZaloCommand } from "../lib/zalo-command.js";

const corpus = [
  // check-in / absence
  ["điểm danh", ["checkin"]], ["tuần này mình đi", ["checkin"]], ["có mình nhé", ["checkin","question"]], ["t tham gia", ["checkin"]], ["cho mình 1 slot", ["question"]],
  ["báo vắng", ["checkout"]], ["tuần này t bận", ["checkout"]], ["mình nghỉ nhé", ["checkout"]], ["hủy điểm danh", ["checkout"]], ["em xin nghỉ buổi này", ["checkout"]], ["không đi được", ["checkout"]], ["huỷ điểm danh giúp em được không?", ["checkout"]], ["cho em nghỉ được ko", ["checkout"]], ["điểm danh lại", ["checkin"]], ["em đi lại nhé", ["checkin"]], ["tôi đi được rồi", ["checkin"]], ["huỷ báo vắng", ["checkin"]], ["cho em tham gia lại", ["checkin"]], ["thêm em vào", ["checkin"]], ["điểm danh giúp em được không?", ["checkin"]], ["điểm danh lại giúp em được ko", ["checkin"]], ["tuần này ko đi được nhé", ["checkout"]],
  ["tôi điểm danh chưa?", ["question"]], ["mình đã điểm danh chưa", ["question"]], ["tôi có trong danh sách không", ["question"]],
  ["điểm danh cho Quý", ["question"]], ["Quý nghỉ à", ["question"]],
  // attendance lists
  ["ai đã điểm danh", ["attending"]], ["danh sách có mặt", ["attending"]], ["tuần này những ai đi", ["attending","question"]], ["ai đi tuần này", ["attending","question"]],
  ["còn ai chưa điểm danh", ["pending"]], ["ai chưa phản hồi", ["pending","question"]], ["ai quên điểm danh", ["pending"]],
  ["ai nghỉ tuần này", ["absent","question"]], ["ai báo vắng", ["absent","question"]], ["những ai vắng", ["absent","question"]],
  ["bao nhiêu người điểm danh rồi", ["attendance_count"]], ["tuần này mấy người đi", ["attendance_count","question"]], ["đủ người chưa", ["question","attendance_count"]],
  // draw
  ["chọn số", ["draw"]], ["bốc số giúp mình", ["draw"]], ["quay số nhé", ["draw"]], ["quay số giúp a Quý", ["draw_other"]], ["bốc số cho Thành", ["draw_other"]],
  // «a» = «anh», «e» = «em»: the sender, not somebody's name
  ["bốc hộ a số với", ["draw"]], ["bốc số giúp a", ["draw"]], ["bốc số giúp a với", ["draw"]], ["bốc số hộ e", ["draw"]], ["bốc số hộ e nhé", ["draw"]], ["bốc giúp anh", ["draw"]], ["Bốc giúp tao", ["draw"]], ["quay cho em một số", ["draw"]], ["bốc cho a 1 số", ["draw"]], ["chọn số hộ a", ["draw"]], ["chọn hộ a số", ["draw"]], ["chọn giúp e cái số", ["draw"]], ["lấy số cho a", ["draw"]], ["lấy cho em 1 số đi", ["draw"]], ["giúp a bốc số", ["draw"]], ["giúp anh bốc số với", ["draw"]],
  ["em ơi bốc số cho anh", ["draw"]], ["em bốc số giúp a nhé", ["draw"]], ["bot ơi quay số dùm a", ["draw"]], ["quay số giùm mk", ["draw"]], ["bốc số giúp", ["draw"]], ["bốc số hộ cái", ["draw"]], ["bốc số hộ phát", ["draw"]], ["bốc giúp a phát", ["draw"]], ["bốc số cho t đi bot", ["draw"]], ["bốc số giúp anh được không?", ["draw"]], ["bốc số giúp em ạ", ["draw"]], ["bốc cho c một số nha", ["draw"]],
  ["bốc hộ a Quý số", ["draw_other"]], ["bốc số hộ a Quý với", ["draw_other"]], ["bốc giúp Thành", ["draw_other"]], ["chọn số dùm Quý nhé", ["draw_other"]], ["bốc cho a Quý một số", ["draw_other"]],
  ["bốc số cho ai", ["question"]], ["bốc số giúp được chưa", ["question"]], ["chọn giúp a cái vợt", ["question"]], ["bốc số thế nào", ["question"]], ["chọn số?", ["question"]], ["lấy vợt cho a", ["question"]],
  ["điểm danh giúp a", ["checkin"]], ["điểm danh hộ a với", ["checkin"]], ["điểm danh hộ e nhé", ["checkin"]], ["điểm danh dùm mk", ["checkin"]], ["điểm danh hộ cái", ["checkin"]], ["em ơi điểm danh cho anh", ["checkin"]], ["điểm danh cho a", ["checkin"]], ["giúp a điểm danh", ["checkin"]], ["giúp anh điểm danh với", ["checkin"]], ["cho a tham gia", ["checkin"]],
  ["báo vắng hộ a", ["checkout"]], ["báo vắng giúp e nhé", ["checkout"]], ["báo nghỉ hộ anh", ["checkout"]], ["cho a nghỉ nhé", ["checkout"]], ["cho anh nghỉ tuần này", ["checkout"]], ["a nghỉ nhé", ["checkout"]], ["e bận rồi", ["checkout"]], ["tuần này a bận", ["checkout"]], ["hủy điểm danh hộ a", ["checkout"]],
  ["điểm danh hộ a Quý", ["question"]], ["điểm danh giúp Thành", ["question"]], ["anh nghỉ à", ["question"]], ["báo vắng cho Quý", ["question"]], ["a nghỉ chưa", ["question"]], ["em nghỉ à", ["question"]], ["em nghỉ à?", ["question"]], ["chọn số được không", ["question"]], ["bốc số hả", ["question"]], ["bốc số cho anh em", ["question"]], ["đừng bốc số giúp a", ["question"]], ["bốc số giúp a chưa", ["question"]],
  ["em nghỉ ạ", ["checkout"]], ["điểm danh ạ", ["checkin"]],
  ["số của a là mấy", ["drawn_number"]], ["số của e là số mấy", ["drawn_number"]],
  ["số của t là số bao nhiêu", ["drawn_number"]], ["tôi số mấy", ["drawn_number"]], ["Quý bốc được số mấy", ["drawn_number"]], ["số của Thành là gì", ["drawn_number"]],
  ["còn ai chưa chọn số ko?", ["undrawn"]], ["ai chưa bốc số", ["undrawn"]], ["danh sách số", ["draw_list"]], ["ai đã chọn số", ["draw_list"]], ["số mấy còn trống", ["question"]],
  ["mình chọn số 5 được không", ["question"]], ["đổi số cho mình", ["question"]],
  // schedule / my match
  ["lịch thi đấu hôm nay", ["week_schedule"]], ["lịch thi đấu tuần này", ["week_schedule"]], ["hiển thị lịch thi đấu tuần này nào", ["week_schedule"]], ["xem lịch đấu", ["week_schedule"]], ["các trận hôm nay", ["week_schedule"]], ["tuần này đánh ngày nào", ["date"]], ["tôi đánh trận nào", ["my_matches","question"]], ["mình đánh với ai", ["my_matches","question"]], ["trận của tôi là trận mấy", ["my_matches","question"]],
  ["Quý đánh trận mấy", ["my_matches","question"]], ["có lịch chưa", ["question"]], ["đã chốt lịch chưa", ["question"]],
  ["trận 3 ai đánh", ["match_lookup"]], ["trận 2 đội nào", ["match_lookup"]], ["kết quả trận 1", ["match_lookup"]], ["tỉ số trận 4", ["match_lookup"]], ["trận 5 tuần trước", ["match_lookup","followup_period","question"]],
  ["dự đoán trận 3", ["match_prediction"]], ["trận 2 ai thắng", ["match_prediction","match_lookup"]], ["trận 3 cửa nào trên", ["match_prediction"]], ["soi kèo trận 4", ["match_prediction"]], ["kèo trận 2", ["match_prediction"]],
  // date
  ["lịch chơi", ["week_schedule", "date"]], ["tuần này đánh ngày nào", ["date"]], ["khi nào đánh", ["date","question"]], ["mấy giờ đánh", ["question"]], ["đánh ở sân nào", ["venue"]],
  // the court
  ["tuần này đánh sân nào", ["venue"]], ["sân số mấy", ["venue"]], ["hôm nay đánh sân số mấy", ["venue"]], ["đánh sân mấy", ["venue"]], ["thứ 7 này đánh ở đâu", ["venue"]], ["hôm nay chơi ở đâu vậy", ["venue"]], ["địa chỉ sân", ["venue"]], ["cho xin địa chỉ", ["venue"]], ["link map sân", ["venue"]], ["cho mình link google map", ["venue"]],
  ["sân ở đâu thế", ["venue"]], ["sân tên gì", ["venue"]], ["đường đến sân", ["venue"]], ["chỉ đường đến sân", ["venue"]], ["có đổi sân không", ["venue"]], ["tuần sau sân nào", ["venue"]],
  ["tiền sân bao nhiêu", ["question"]], ["tuần trước đánh sân nào", ["question"]], ["nút sửa sân ở đâu", ["question"]], ["làm sao để đổi sân", ["question"]], ["link app", ["question"]], ["anh em sẵn sàng chưa", ["question"]],
  // score entry
  ["trận 3 21-15", ["score_entry"]], ["nhập tỉ số trận 2: 21 18", ["score_entry"]], ["trận 1 tỉ số 21-19", ["score_entry"]], ["sửa trận 3 thành 21-17", ["score_entry"]], ["lưu trận 3 21-15", ["score_entry"]], ["t3 21-15", ["score_entry"]], ["nhập điểm cho trận 3 21-15 giúp anh", ["score_entry"]],
  // scores written out by an admin, any way round; short yeses to the bot's question
  ["điền tỉ số trận 8 14-21", ["score_entry"]], ["điền tỉ số trận 8 là 14-21 giúp anh", ["score_entry"]], ["điền giúp a trận 8 14-21", ["score_entry"]], ["tỉ số trận 8 là 14-21", ["score_entry"]], ["trận 8: 14 - 21", ["score_entry"]], ["điền tỉ số trận 8 cho anh 14-21", ["score_entry"]], ["trận 7 16-21, trận 8 14-21", ["score_entry"]], ["cập nhật kết quả trận 2 21-19 nhé", ["score_entry"]],
  ["Đúng rồi lưu đi", ["confirm"]], ["ok lưu đi", ["confirm"]], ["ừ đúng", ["confirm"]], ["đúng rồi em", ["confirm"]], ["lưu giúp anh", ["confirm"]], ["ok em", ["confirm"]], ["chuẩn rồi lưu luôn", ["confirm"]],
  ["tỉ số trận 8 là 14-21 à", ["question","match_lookup"]], ["trận 8 14-21 à?", ["question"]], ["trận 8 bao nhiêu", ["question"]],
  ["bảng xếp hạng cả 10 người mới nhất", ["ranking"]], ["bxh đầy đủ", ["ranking"]], ["cho xem bxh full", ["ranking"]],
  ["bảng xếp hạng và hệ số elo mới nhất như nào?", ["ranking_elo"]], ["bxh và elo", ["ranking_elo"]],
  ["elo mới nhất", ["elo_ranking"]], ["bảng elo", ["elo_ranking"]], ["xem elo cả clb", ["elo_ranking"]],
  ["đúng", ["confirm"]], ["ok", ["confirm"]], ["hủy", ["cancel"]], ["ừ", ["confirm"]], ["nhớ là anh zai là Hùng", ["teach"]], ["ghi nhớ: hỏi kèo là dự đoán trận", ["teach"]], ["từ giờ hiểu là trận 4 là trận sắp đánh", ["teach"]], ["nhớ giúp em là thứ 7 này nghỉ", ["question","checkout"]], ["có", ["confirm"]], ["dạ vâng", ["confirm"]], ["ok làm đi", ["confirm"]], ["không", ["deny"]], ["thôi khỏi", ["deny"]], ["ko đâu", ["deny"]],
  // ranking / elo
  ["bxh", ["ranking"]], ["xem bảng xếp hạng", ["ranking"]], ["ai đang dẫn đầu", ["ranking"]], ["bxh tháng trước", ["ranking"]],
  ["tôi xếp hạng mấy", ["member_ranking"]], ["Quý đứng thứ mấy", ["member_ranking"]], ["hạng của Thành là bao nhiêu", ["member_ranking"]],
  ["elo của Quý bao nhiêu", ["member_elo"]], ["elo tôi bao nhiêu", ["member_elo"]], ["Thành elo mấy", ["member_elo"]], ["bxh elo", ["elo_ranking"]], ["ai elo cao nhất", ["elo_ranking","question"]],
  ["ai có khả năng vô địch tháng này", ["title_race"]], ["ai sáng cửa vô địch", ["title_race"]],
  ["tôi level mấy", ["question","member_identity"]], ["tôi là ai", ["member_identity"]], ["bạn là ai", ["identity"]], ["anh là ai", ["identity"]], ["biết anh là ai không", ["member_identity"]], ["bot có biết tôi là ai không", ["member_identity"]], ["mày biết tao là ai không", ["member_identity"]], ["biết chị là ai ko", ["member_identity"]], ["em có nhận ra anh không", ["member_identity","question"]], ["thể lệ", ["rules"]], ["luật chơi", ["rules"]], ["cách tính elo", ["question","rules"]],
  // deep
  ["Quý với Thành ai hơn", ["question"]], ["tháng này ai thắng nhiều nhất", ["question"]], ["cặp nào mạnh nhất", ["question"]], ["buổi trước kết quả thế nào", ["question"]],
  ["phong độ của tôi dạo này", ["question"]], ["tôi thắng bao nhiêu trận rồi", ["question"]],
  // followups
  ["thế còn Quý", ["followup_subject"]], ["tháng trước thì sao", ["followup_period"]],
  // admin steps
  ["mở chọn số", ["open_draw"]], ["chốt điểm danh", ["open_draw"]], ["bot ơi chốt điểm danh nhé", ["open_draw"]], ["bốc số cho mọi người", ["open_draw"]], ["bốc số cho cả nhà đi", ["open_draw"]], ["chọn số giúp tất cả", ["open_draw"]], ["bốc số cho mọi người à", ["question"]], ["bấm xác nhận điểm danh và chọn số", ["open_draw"]], ["bấm xác nhận điểm danh giúp tôi", ["open_draw"]], ["bấm nút xác nhận điểm danh & mở chọn số giúp anh nhé", ["open_draw"]],
  ["xác nhận điểm danh rồi chuyển sang chọn số đi", ["open_draw"]], ["nhấn nút «Xác nhận điểm danh & mở chọn số»", ["open_draw"]], ["xác nhận điểm danh, mở chọn số", ["open_draw"]], ["bot ơi mở bốc số đi", ["open_draw"]], ["xác nhận đang bước chọn số đi", ["open_draw"]], ["xác nhận sang bước chọn số", ["open_draw"]], ["khả năng anh Sơn đạt 4 điểm thì sao em", ["question"]], ["bấm nút tạo lịch giúp tôi", ["create_schedule"]],
  ["xác nhận chọn số", ["create_schedule"]], ["bấm xác nhận chọn số giúp tôi", ["create_schedule"]], ["bấm nút xác nhận chọn số và tạo lịch thi đấu", ["create_schedule"]], ["chốt số rồi tạo lịch đi", ["create_schedule"]], ["xác nhận và tạo lịch", ["create_schedule"]],
  ["mọi người chọn số xong rồi, tạo lịch đi", ["create_schedule"]], ["đủ số rồi bấm xác nhận tạo lịch giúp anh", ["create_schedule"]], ["đủ người rồi mở chọn số đi", ["open_draw"]], ["mọi người điểm danh đủ rồi, xác nhận điểm danh đi", ["open_draw"]],
  ["bấm nút xác nhận giúp tôi", ["next_step"]], ["bấm xác nhận", ["next_step"]], ["xác nhận giúp tôi", ["next_step"]], ["xác nhận", ["confirm"]], ["xác nhận nhé", ["confirm"]],
  ["chọn số xong chưa", ["question"]], ["khi nào tạo lịch", ["question"]], ["mọi người chọn số xong rồi à", ["question"]], ["tôi chọn số xong rồi", ["question"]],
  ["bấm nút xác nhận điểm danh ở đâu", ["question"]], ["mở chọn số được không?", ["question"]], ["em chốt lịch nhé", ["question"]], ["xác nhận điểm danh chưa", ["question"]], ["điểm danh và chọn số giúp tôi", ["question"]], ["bấm chọn số giúp tôi", ["draw", "question"]], ["xác nhận điểm danh và mở chọn số", ["open_draw"]], ["cho ae chọn số đi", ["open_draw"]],
  ["tạo lịch", ["create_schedule"]], ["tạo lịch thi đấu đi", ["create_schedule"]], ["chốt lịch nhé", ["create_schedule"]],
  ["xóa điểm trận 3", ["delete_score"]], ["hủy tỉ số trận 2 nhé", ["delete_score"]], ["xác nhận xóa trận 3", ["confirm_delete_score"]],
  ["chốt bxh", ["close_month"]], ["chốt bxh tháng 11", ["close_month"]], ["xác nhận chốt bxh tháng 11", ["confirm_close_month"]],
  // how to use the app: always a free answer from the app guide, never the action itself
  ["nút tạo lịch ở đâu", ["question"]], ["làm sao để tạo lịch", ["question"]], ["làm sao để đổi mật khẩu", ["question"]], ["chốt bxh ở đâu", ["question"]],
  ["sao tôi không điểm danh được", ["question"]], ["xóa điểm trận 3 thế nào", ["question"]], ["tải ảnh lên ở đâu", ["question"]], ["cách xóa thành viên", ["question"]],
  // feedback / chit-chat
  ["sai rồi", ["reported_wrong"]], ["bot ngu quá", ["reported_wrong"]], ["cảm ơn bot", ["question"]], ["em nhớ anh không", ["question"]], ["em khỏe không", ["question"]], ["bot có nhớ anh không", ["question"]], ["em có yêu anh không", ["question"]], ["chào bot", ["question"]], ["liên kết", ["link"]],
];

test("every common phrasing is read as the right command, with or without the bot's mention", () => {
  const wrong = [];
  for (const [phrase, allowed] of corpus) {
    for (const text of [phrase, `@Bot Anh Em IT ${phrase}`, `${phrase} @Bot Anh Em IT`]) {
      const { kind } = parseZaloCommand(text);
      if (!allowed.includes(kind)) wrong.push(`${text} → ${kind} (expected ${allowed.join(" / ")})`);
    }
  }
  assert.deepEqual(wrong, []);
});
