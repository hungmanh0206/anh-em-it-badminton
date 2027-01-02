import assert from "node:assert/strict";
import test from "node:test";
import { zaloDayKey, zaloMonthKey } from "../lib/zalo-period.js";
import { groupModelIntent, groupQuestionFeatures, parseZaloCommand, parseZaloReadIntent, pickByName, selfIntroduction, taughtZaloName } from "../lib/zalo-command.js";

test("questions containing điểm danh never write attendance", () => {
  assert.equal(parseZaloCommand("@Bot Anh Em IT còn ai chưa điểm danh?").kind, "pending");
  assert.equal(parseZaloCommand("[@123] Ai đã điểm danh?").kind, "attending");
  assert.equal(parseZaloCommand("@Bot Anh Em IT điểm danh?").kind, "question");
  assert.equal(parseZaloCommand("@Bot Anh Em IT tôi đã điểm danh chưa?").kind, "question");
  assert.equal(parseZaloCommand("@Một người khác điểm danh").kind, "question");
});

test("only explicit requests can check the member in", () => {
  assert.equal(parseZaloCommand("@Bot Anh Em IT điểm danh").kind, "checkin");
  assert.equal(parseZaloCommand("[@123] ĐIỂM DANH").kind, "checkin");
  assert.equal(parseZaloCommand("điểm danh").kind, "checkin");
  assert.equal(parseZaloCommand("Bot ơi điểm danh giúp mình nhé!").kind, "checkin");
  // Asked politely, it is still a request.
  assert.equal(parseZaloCommand("điểm danh giúp tôi được không?").kind, "checkin");
  for (const phrase of ["đừng điểm danh giúp mình", "nhắc Hùng điểm danh", "tôi không điểm danh", "điểm danh cho Thành"]) {
    assert.notEqual(parseZaloCommand(phrase).kind, "checkin");
  }
});

test("mentions can appear inside natural-language questions", () => {
  const identity = parseZaloCommand("Anh là ai @Bot Anh Em IT , chú có biết không");
  assert.equal(identity.kind, "identity");
  assert.equal(identity.addressed, true);
  assert.equal(parseZaloCommand("@Bot Anh Em IT tôi là ai?").kind, "member_identity");
  assert.equal(parseZaloCommand("@Bot Anh Em IT ai đang dẫn BXH?").question, "ai đang dẫn BXH?");
});

test("draw commands request a random draw without accepting a desired number", () => {
  assert.equal(parseZaloCommand("@Bot Anh Em IT quay số giúp tôi").kind, "draw");
  assert.equal(parseZaloCommand("chọn số giúp mình").kind, "draw");
  assert.equal(parseZaloCommand("chọn số 3 giúp tôi").kind, "question");
  assert.equal(parseZaloCommand("quay số?").kind, "question");
});

test("current standings questions in a group request the monthly ranking", () => {
  assert.equal(parseZaloCommand("@Bot Anh Em IT Bảng xếp hạng hiện tại như thế nào?").kind, "ranking");
  assert.equal(parseZaloCommand("[@123] Ai đang dẫn đầu BXH tháng này?").kind, "ranking");
  assert.equal(parseZaloCommand("cho mình xem BXH").kind, "ranking");
  assert.equal(parseZaloCommand("BXH tháng trước?").period.offset, -1);
});


test("group lookups recognize alternate phrasing and allow only read-only actions", () => {
  assert.equal(parseZaloReadIntent("BXH hôm nay sao rồi?"), "ranking");
  assert.equal(parseZaloReadIntent("Bao nhiêu người đã điểm danh?"), "attendance_count");
  assert.equal(parseZaloReadIntent("Tụi mình đánh hôm nào?"), "date");
  assert.equal(parseZaloReadIntent("Có link app không?"), "app_link");
  assert.equal(parseZaloReadIntent("Tính ELO thế nào?"), "rules");
  for (const question of ["điểm danh giúp tôi", "quay số", "nhập điểm trận 4", "BXH Level 1 hiện tại", "BXH tháng trước?", "còn tuần trước thì sao?"]) {
    assert.equal(parseZaloReadIntent(question), "unknown");
  }
});


test("group AI inputs contain only fixed labels and outputs cannot select write operations", () => {
  const features = groupQuestionFeatures("Mạnh 0912345678 hỏi BXH bây giờ, xem https://example.test/private nhé");
  assert.deepEqual(features, ["ranking", "current"]);
  assert.equal(groupModelIntent("ranking", features), "ranking");
  assert.equal(groupModelIntent("checkin", features), "unknown");
  assert.equal(groupModelIntent("attending", features), "unknown");
  assert.equal(groupModelIntent("ranking then draw", features), "unknown");
  assert.deepEqual(groupQuestionFeatures("BXH tháng trước thế nào?"), []);
});

test("individual rankings preserve the person's name for a local lookup", () => {
  const parsed = parseZaloCommand("@Bot Anh Em IT anh Thành đang xếp hạng bao nhiêu?");
  assert.equal(parsed.kind, "member_ranking");
  assert.equal(parsed.subject, "thanh");
  assert.equal(parseZaloCommand("Hạng của Xếp Thành trong BXH là bao nhiêu?").subject, "xep thanh");
  assert.equal(parseZaloCommand("Tôi đang đứng thứ mấy?").subject, "toi");
  assert.equal(parseZaloCommand("Đức Anh đang đứng hạng mấy tháng trước?").period.offset, -1);
  assert.equal(parseZaloCommand("ELO của Thành bao nhiêu?").kind, "member_elo");
});

test("questions about the current title race use the app forecast", () => {
  assert.equal(parseZaloCommand("@Bot Anh Em IT tháng này liệu ai nào có khả năng vô địch nhất?").kind, "title_race");
  assert.equal(parseZaloCommand("Dự đoán ứng viên quán quân tháng này").kind, "title_race");
  assert.equal(parseZaloCommand("Ai có khả năng vô địch tháng sau?").period.offset, 1);
  assert.equal(parseZaloCommand("Ai đã vô địch tháng này?").kind, "question");
  assert.equal(groupModelIntent("title_race", groupQuestionFeatures("Ai sáng cửa vô địch?")), "title_race");
  assert.equal(groupModelIntent("title_race", ["ranking", "current"]), "unknown");
});

test("competition lookup distinguishes match predictions, saved scores and score entry", () => {
  assert.equal(parseZaloCommand("@Bot Anh Em IT dự đoán trận 4 đội nào thắng?").kind, "match_prediction");
  assert.equal(parseZaloCommand("trận số 4 tỉ số bao nhiêu?").matchNo, 4);
  assert.equal(parseZaloCommand("nhập tỷ số trận 4").kind, "question");
  assert.equal(parseZaloCommand("dự đoán trận 4 tuần sau").period.unit, "week");
  assert.equal(parseZaloCommand("ELO của Thành bao nhiêu?").subject, "thanh");
  assert.equal(parseZaloCommand("Ai đang dẫn đầu ELO?").kind, "elo_ranking");
});

test("Vietnamese conversational phrasing routes to the same lookups", () => {
  for (const [phrase, kind] of [
    ["Bot ơi, tháng này ai sáng cửa lên ngôi nhỉ?", "title_race"],
    ["Thành đứng thứ mấy rồi?", "member_ranking"],
    ["Cho mình hỏi, ELO anh Thành bao nhiêu?", "member_elo"],
    ["Anh Thành ELO giờ tầm bao nhiêu vậy?", "member_elo"],
    ["Kèo trận 4 nghiêng bên nào thế?", "match_prediction"],
    ["Trận 4 mấy mấy rồi?", "match_lookup"],
    ["Anh em còn ai quên điểm danh thế?", "pending"],
    ["Những ai đã có mặt tuần này nhỉ?", "attending"],
    ["Bot nhớ mình là ai ko?", "member_identity"],
  ]) {
    assert.equal(parseZaloCommand(`@Bot Anh Em IT ${phrase}`).kind, kind, phrase);
  }
  assert.equal(parseZaloReadIntent("Tụi mình đánh bữa nào vậy?"), "date");
});

test("title forecasts understand explicit months and keep the requested date", () => {
  const question = parseZaloCommand("@Bot Anh Em IT dự đoán nhà vô địch tháng 12 đi");
  assert.equal(question.kind, "title_race");
  assert.equal(question.period.month, 12);
  assert.equal(parseZaloCommand("Dự đoán vô địch tháng 12/2025 nhé").period.year, 2025);
  assert.equal(parseZaloCommand("Dự đoán vô địch tháng 13").kind, "clarify_period");
  assert.equal(parseZaloCommand("Dự đoán ai vô địch tháng này?").period.offset, 0);
});


test("period handling is shared across rank, title race, match and conversation followups", () => {
  const today = "2026-12-10";
  for (const [text, kind] of [
    ["BXH tháng 12 sao rồi?", "ranking"],
    ["Thành xếp hạng mấy tháng 12?", "member_ranking"],
    ["Dự đoán nàh vô địch tháng 12 đi", "title_race"],
  ]) {
    const result = parseZaloCommand(text);
    assert.equal(result.kind, kind, text);
    assert.equal(zaloMonthKey(result.period, today), "2026-12-01");
  }
  assert.equal(zaloMonthKey(parseZaloCommand("BXH tháng trước").period, "2027-01-03"), "2026-12-01");
  assert.equal(zaloMonthKey(parseZaloCommand("BXH hôm nay sao rồi").period, today), "2026-12-01");
  const match = parseZaloCommand("Trận 4 ngày 05/12 có tỷ số chưa?");
  assert.equal(match.kind, "match_lookup");
  assert.equal(zaloDayKey(match.period, today), "2026-12-05");
  assert.equal(zaloDayKey(parseZaloCommand("Trận 4 ngày 31/02 có tỷ số chưa?").period, today), null);
  assert.equal(parseZaloCommand("Vậy còn tháng trước thì sao?").kind, "followup_period");
  assert.equal(parseZaloCommand("Còn anh Thành thì sao?").subject, "thanh");
  assert.equal(parseZaloCommand("BXH tháng 11 và tháng 12?").kind, "clarify_period");
});

test("light typo correction applies only to read requests", () => {
  assert.equal(parseZaloCommand("Anh Thành đang xếp hagn bao nhiêu?").kind, "member_ranking");
  assert.equal(parseZaloCommand("Ai nữa chưa điểm dahn?").kind, "pending");
  assert.equal(parseZaloCommand("Điểm dahn giúp mình").kind, "question");
  assert.notEqual(parseZaloCommand("Điểm danh giúp mình tuần sau").kind, "checkin");
});

test("drawing for someone else is recognised (and refused by the bot), and asking for a drawn number is a read", () => {
  assert.deepEqual([parseZaloCommand("@Bot Anh Em IT quay số giúp a Quý").kind, parseZaloCommand("@Bot Anh Em IT quay số giúp a Quý").subject], ["draw_other", "quy"]);
  assert.equal(parseZaloCommand("@Bot Anh Em IT chọn số cho Hải nhé").subject, "hai");
  assert.equal(parseZaloCommand("@Bot Anh Em IT quay số giúp tôi nhé").kind, "draw");
  assert.equal(parseZaloCommand("@Bot Anh Em IT quay số").kind, "draw");
  const mine = parseZaloCommand("Số của t là số bao nhiêu @Bot Anh Em IT");
  assert.deepEqual([mine.kind, mine.subject, mine.addressed], ["drawn_number", undefined, true]);
  assert.equal(parseZaloCommand("@Bot Anh Em IT tôi số mấy").kind, "drawn_number");
  assert.deepEqual([parseZaloCommand("@Bot Anh Em IT Quý bốc được số mấy").kind, parseZaloCommand("@Bot Anh Em IT Quý bốc được số mấy").subject], ["drawn_number", "quy"]);
  assert.equal(parseZaloCommand("@Bot Anh Em IT số của anh Đức Anh là bao nhiêu").subject, "duc anh");
});

test("check-in accepts the common ways of saying it", () => {
  for (const text of ["@Bot Anh Em IT điểm danh", "@Bot Anh Em IT điểm danh tham gia giúp tôi", "@Bot Anh Em IT tôi tham gia nhé", "@Bot Anh Em IT điểm danh giúp mình với"]) {
    assert.equal(parseZaloCommand(text).kind, "checkin", text);
  }
});

test("absence is recognised only when the sender speaks about themselves", () => {
  for (const phrase of ["@Bot Anh Em IT báo vắng", "tuần này mình bận nhé", "t nghỉ nha", "Hủy điểm danh", "tôi không đi được", "mình ko đi", "cho mình nghỉ tuần này nhé", "em xin nghỉ ạ"]) {
    assert.equal(parseZaloCommand(phrase).kind, "checkout", phrase);
  }
  for (const phrase of ["ai nghỉ tuần này?", "Quý nghỉ à", "báo vắng cho Thành", "tôi có đi không?", "ai báo vắng"]) {
    assert.notEqual(parseZaloCommand(phrase).kind, "checkout", phrase);
  }
});

test("members can be named by their given name when only one person has it", () => {
  const people = [{ name: "Nguyễn Văn Quý" }, { name: "Trần Thành" }, { name: "Lê Thành" }];
  assert.deepEqual(pickByName(people, "quý"), [people[0]]);
  assert.deepEqual(pickByName(people, "Trần Thành"), [people[1]]);
  assert.deepEqual(pickByName(people, "thanh"), []);
  assert.deepEqual(pickByName(people, "van"), []);
});

test("an admin's score, the answers to the bot and 'that is wrong' are recognised", () => {
  for (const [phrase, matchNo, scores] of [["@Bot Anh Em IT trận 3 21-15", 3, [21, 15]], ["nhập tỉ số trận 12: 15 21", 12, [15, 21]], ["trận 4 tỉ số 21–19", 4, [21, 19]], ["tran 2 22:20.", 2, [22, 20]]]) {
    const parsed = parseZaloCommand(phrase);
    assert.equal(parsed.kind, "score_entry", phrase);
    assert.equal(parsed.matchNo, matchNo);
    assert.deepEqual(parsed.scores, scores);
  }
  assert.notEqual(parseZaloCommand("tỉ số trận 3 bao nhiêu").kind, "score_entry");
  assert.equal(parseZaloCommand("@Bot Anh Em IT đúng rồi").kind, "confirm");
  assert.equal(parseZaloCommand("Hủy").kind, "cancel");
  for (const phrase of ["sai rồi", "bot trả lời sai rồi", "không đúng", "hiểu sai rồi"]) assert.equal(parseZaloCommand(phrase).kind, "reported_wrong", phrase);
  assert.equal(parseZaloCommand("hủy điểm danh").kind, "checkout");
});

test("who has not drawn a number is not the same as who has not checked in", () => {
  for (const phrase of ["@Bot Anh Em IT còn ai chưa chọn số ko?", "ai chưa bốc số", "còn mấy người chưa bốc số"]) assert.equal(parseZaloCommand(phrase).kind, "undrawn", phrase);
  for (const phrase of ["ai đã chọn số", "danh sách số", "mọi người bốc được số mấy"]) assert.equal(parseZaloCommand(phrase).kind, "draw_list", phrase);
  assert.equal(parseZaloCommand("còn ai chưa điểm danh").kind, "pending");
});

test("someone's matches keep the name, and the sender's own matches have none", () => {
  assert.deepEqual([parseZaloCommand("tôi đánh trận nào").kind, parseZaloCommand("tôi đánh trận nào").subject], ["my_matches", undefined]);
  assert.equal(parseZaloCommand("Quý đánh trận mấy").subject, "quy");
  assert.equal(parseZaloCommand("trận của Hùng là trận mấy").subject, "hung");
  // «4 trận của a ngày mai (là trận nào)»: the sender's own matches, never a member called «a» or «toi».
  for (const phrase of ["4 trận của a ngày mai", "4 trận của anh ngày mai là trận nào", "mai 4 trận của tao là trận nào"]) {
    const parsed = parseZaloCommand(phrase);
    assert.deepEqual([parsed.kind, parsed.subject], ["my_matches", undefined], phrase);
  }
  assert.equal(parseZaloCommand("các trận của anh Sơn ngày mai").subject, "son");
  for (const phrase of ["4 trận của Quý thắng không", "trận của anh hôm qua thế nào"]) assert.notEqual(parseZaloCommand(phrase).kind, "my_matches", phrase);
  assert.equal(parseZaloCommand("ai đánh trận 3").kind, "match_lookup");
  assert.equal(parseZaloCommand("ai nghỉ tuần này").kind, "absent");
});

test("someone saying who they are gives their name; questions and other sentences give nothing", () => {
  for (const [text, name] of [["@Bot Anh Em IT mình là Sơn", "son"], ["anh là Hải nhé", "hai"], ["bot ơi em tên là Đức Anh đây", "duc anh"], ["Anh đây là Sơn", "son"]]) {
    assert.equal(selfIntroduction(text), name, text);
  }
  for (const text of ["anh là ai", "biết anh là ai không", "em là Sơn à?", "mình là admin", "mình tham gia", "Sơn là ai"]) {
    assert.equal(selfIntroduction(text), null, text);
  }
});

test("the admin teaching whose Zalo name it is", () => {
  for (const [text, zaloName, member] of [["@Bot Anh Em IT nhớ @Trần Văn S là Sơn", "Trần Văn S", "Sơn"], ["nhớ giúp anh Sunny là Đức Anh nhé", "Sunny", "Đức Anh"], ["ghi nhớ: zalo HaiNT là Hải", "HaiNT", "Hải"]]) {
    assert.deepEqual(taughtZaloName(text), { zaloName, member }, text);
  }
  for (const text of ["em nhớ anh không", "nhớ anh là ai không", "nhớ là mình là Sơn", "Sơn là ai", "điểm danh"]) {
    const read = taughtZaloName(text);
    assert.ok(read === null || !["Sơn", "Hải"].includes(read.member), text);
  }
});

test("moving or cancelling this week's session: the request, then «xác nhận …»; a member's own absence stays one", () => {
  const read = (text) => { const { kind, weekday, dayOfMonth, monthNo, time } = parseZaloCommand(text); return { kind, weekday, dayOfMonth, monthNo, time }; };
  assert.deepEqual(read("Dời buổi tuần này sang Chủ nhật"), { kind: "move_session", weekday: 0, dayOfMonth: undefined, monthNo: undefined, time: undefined });
  assert.deepEqual(read("bot ơi dời lịch qua thứ 6 lúc 17h-19h nhé"), { kind: "move_session", weekday: 5, dayOfMonth: undefined, monthNo: undefined, time: "17h-19h" });
  assert.deepEqual(read("@Bot Anh Em IT dời buổi sang T2 4/1 18:00 - 20:00"), { kind: "move_session", weekday: 1, dayOfMonth: 4, monthNo: 1, time: "18:00-20:00" });
  assert.deepEqual(read("xác nhận dời buổi sang CN 3/1"), { kind: "confirm_move_session", weekday: 0, dayOfMonth: 3, monthNo: 1, time: undefined });
  assert.equal(parseZaloCommand("Hủy buổi tuần này").kind, "cancel_session");
  assert.equal(parseZaloCommand("hủy lịch thứ 7 này đi").kind, "cancel_session");
  assert.equal(parseZaloCommand("xác nhận hủy buổi").kind, "confirm_cancel_session");
  for (const text of ["nghỉ buổi này nhé", "em nghỉ buổi này", "hủy điểm danh", "hủy báo vắng"]) {
    assert.ok(!/session/.test(parseZaloCommand(text).kind), text);
  }
});

test("the admin's «draw for everyone» in its everyday forms", () => {
  for (const phrase of ["bốc số tất cả đi", "bốc số cho mọi người", "bốc hết đi", "bốc số hết luôn", "bốc cho cả nhóm nhé", "quay số cho ae đi", "bot bốc số cho những người còn lại", "chọn số cho cả anh em luôn", "bốc số toàn bộ"]) {
    const parsed = parseZaloCommand(phrase);
    assert.equal(parsed.kind, "open_draw", phrase);
    assert.equal(parsed.drawAll, true, phrase);
  }
  // Still one's own draw, a question, or the list of numbers.
  assert.equal(parseZaloCommand("bốc số").kind, "draw");
  // «anh em» alone is the sender (anh) talking to the bot (em).
  assert.notEqual(parseZaloCommand("bốc số giúp anh em").drawAll, true);
  assert.notEqual(parseZaloCommand("bốc số hết chưa").drawAll, true);
  assert.equal(parseZaloCommand("mọi người bốc được số mấy").kind, "draw_list");
});
