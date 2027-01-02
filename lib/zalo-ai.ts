// Understanding any message sent to the club's Zalo bot: when the fixed patterns of lib/zalo-command.js don't
// recognise a message, the AI reads it (with the members' names and this week's session) and picks ONE of the bot's
// commands, with the person or match it is about. It never acts: the webhook (app/api/zalo/webhook) carries the command
// out with all the usual checks (linked account, check-in window, nobody acts for someone else). Everything the model
// returns is checked here: an unknown command, or a name that is not a member, falls back to a free question.
import { chatWithAI, type ChatTurn } from "@/lib/ai-writer";
import { normalizeZaloText } from "@/lib/zalo-command";

export const ZALO_INTENTS = [
  "checkin", "checkout", "draw", "draw_other", "drawn_number", "undrawn", "draw_list",
  "attending", "pending", "absent", "attendance_count", "my_matches",
  "ranking", "member_ranking", "elo_ranking", "member_elo", "title_race",
  "match_lookup", "match_prediction", "score_entry", "open_draw", "draw_all", "create_schedule", "week_schedule", "date", "venue", "rules", "member_identity", "identity", "link", "clarify", "question",
] as const;

export type ZaloIntent = typeof ZALO_INTENTS[number];
/** `sure`: the model is certain this is what the message asks (the bot may act at once; otherwise it asks first).
 *  `ask`: for "clarify", the short question to send back. */
export type ZaloRoute = { kind: ZaloIntent; subject?: string; matchNo?: number; scores?: [number, number]; sure?: boolean; ask?: string };

const SYSTEM = `NHIỆM VỤ PHÂN LOẠI (bỏ qua giọng văn ở trên, chỉ trả về JSON).
Bạn đọc một tin nhắn gửi cho bot Zalo của CLB cầu lông "Anh Em IT" và chọn ĐÚNG MỘT lệnh mà người nhắn muốn.

Các lệnh:
- checkin: người nhắn muốn báo CHÍNH MÌNH tham gia / có mặt / đi đánh buổi tới, kể cả đổi ý sau khi đã báo vắng ("tuần này tôi đi", "có mình nhé", "điểm danh giúp t", "điểm danh lại", "em đi được rồi", "hủy báo vắng").
- checkout: người nhắn báo CHÍNH MÌNH nghỉ / vắng / bận / không đi buổi tới ("tuần này bận rồi", "cho mình nghỉ", "hủy điểm danh"), kể cả khi đã chọn số hay đã có lịch ("đổi điểm danh thành vắng giúp em").
- draw: người nhắn muốn bốc / quay / chọn số cho CHÍNH MÌNH.
- draw_other: nhờ bốc số cho một THÀNH VIÊN KHÁC được nêu tên rõ ràng (ghi "subject"). Không nêu tên ai thì là draw.
- drawn_number: hỏi số đã bốc của mình hoặc của ai đó ("số của t là mấy", "Quý số mấy").
- undrawn: hỏi ai CHƯA BỐC / CHƯA CHỌN SỐ. draw_list: hỏi danh sách số đã bốc, ai giữ số mấy.
- attending: hỏi danh sách ai đã xác nhận đi. pending: hỏi ai CHƯA ĐIỂM DANH / chưa phản hồi tham gia (không phải chọn số, không phải người nghỉ). absent: hỏi ai NGHỈ / BÁO VẮNG. attendance_count: hỏi bao nhiêu người đi.
- my_matches: hỏi một người (mình hoặc ai đó) đánh trận nào / với ai / gặp ai trong lịch tuần này.
- ranking: xem bảng xếp hạng tháng. member_ranking: hỏi một người đứng hạng mấy. title_race: hỏi ai có khả năng vô địch tháng.
- elo_ranking: xem bảng ELO. member_elo: hỏi ELO của một người.
- match_lookup: hỏi kết quả / đội hình trận số N. match_prediction: hỏi dự đoán trận số N.
- open_draw: (admin) muốn XÁC NHẬN / CHỐT ĐIỂM DANH và MỞ CHỌN SỐ cho buổi này; "chốt điểm danh" từ Admin cũng là open_draw; đây là nút «Xác nhận điểm danh & mở chọn số» trong app, nên Admin / Sub-admin nói "bấm nút xác nhận điểm danh", "xác nhận điểm danh và chọn số", "đủ người rồi, sang bước chọn số đi" đều là open_draw (không phải checkin hay draw của riêng họ). draw_all: (admin) nhờ bot BỐC SỐ CHO MỌI NGƯỜI / tất cả / cả nhóm / ae / những người còn thiếu số ("bốc số tất cả đi", "bốc hết cho ae", "quay số cho cả nhóm"); khác draw (cho chính mình) và draw_other (một người được nêu tên). create_schedule: (admin) muốn TẠO LỊCH THI ĐẤU từ số đã bốc (nút «Tạo lịch thi đấu», bước sau khi mọi người đã chọn số): Admin / Sub-admin nói "xác nhận chọn số", "chọn đủ số rồi, xác nhận đi", "sang bước lịch thi đấu" là create_schedule. Hỏi "có lịch chưa", "lịch thế nào" thì KHÔNG phải create_schedule.
- score_entry: muốn NHẬP / LƯU / SỬA tỉ số trận số N (ví dụ "lưu giúp trận 3 là 21 15"): ghi "match" và "score": [điểm đội đầu, điểm đội sau] theo đúng thứ tự người nhắn viết.
- week_schedule: muốn XEM LỊCH THI ĐẤU của buổi (tuần này, hôm nay, tuần trước…): các trận, ai gặp ai ("lịch thi đấu tuần này", "hiển thị lịch đấu", "các trận hôm nay", "đội hình buổi này"). Hỏi riêng trận của một người là my_matches; hỏi một trận số N là match_lookup.
- date: CHỈ hỏi NGÀY chơi là hôm nào / thứ mấy / khi nào ("tuần này đánh ngày nào"). venue: hỏi buổi tới đánh SÂN NÀO, Ở ĐÂU, địa chỉ sân, link / bản đồ / đường đến sân, có đổi sân không (không phải tiền sân, sân của buổi đã qua, hay cách sửa sân trong app: đó là question). rules: hỏi thể lệ, luật, cách tính ELO. identity: CHỈ khi hỏi BOT là ai / làm được những gì. Hỏi thăm, đùa, thả thính với bot ("em nhớ anh không", "khỏe không", "có yêu anh không", "buồn không") là question. member_identity: người nhắn hỏi bot có biết / nhận ra CHÍNH HỌ là ai ("biết anh là ai không", "mày biết tao là ai không": "anh", "chị", "tao" ở đây là người nhắn).
- link: muốn liên kết / kết nối Zalo với app.
- clarify: người nhắn rõ ràng muốn bot LÀM hay TRA một việc, nhưng bạn không hiểu được là việc gì, cho ai, trận / tháng nào, hoặc câu có thể là hai lệnh khác nhau. Khi đó ghi "ask": MỘT câu hỏi lại ngắn bằng tiếng Việt, thân thiện, nêu các khả năng bạn đoán (ví dụ "Bạn muốn mình điểm danh cho bạn, hay xem ai đã điểm danh?").
- question: hỏi cách dùng app (nút ở đâu, làm sao để …), và mọi câu khác (hỏi tự do về CLB, so sánh, nhận xét, chào hỏi, trò chuyện).

Quy tắc:
- Người nhắn tự xưng rất nhiều kiểu: tôi, mình, em / e, anh / a, chị / c, t, tao, tớ, tui, mk. Trong câu nhờ ("bốc hộ a số với", "điểm danh giúp e", "số của a là mấy"), các từ đó là CHÍNH NGƯỜI NHẮN, trừ khi có tên người ngay sau ("giúp a Quý"). "em", "chú", "mày" đứng đầu câu thường là gọi bot ("em bốc cho anh với").
- Viết tắt, gõ sai hay gặp: ko/k/hong = không, dc = được, hộ/dùm/giùm = giúp, đ.d = điểm danh, bn = bao nhiêu, ntn = như thế nào, r = rồi, ae = anh em.
- "subject": nếu lệnh nói về một thành viên cụ thể thì ghi đúng tên như trong DANH SÁCH THÀNH VIÊN; nếu nói về chính người nhắn thì ghi "self"; không có thì bỏ trống.
- "match": số trận (1–99) nếu có.
- Người nhắn chỉ được điểm danh / bốc số cho chính mình. Nhờ làm cho người khác: bốc số thì draw_other; điểm danh hộ người khác thì question.
- Câu hỏi tiếp nối thì dựa vào HỘI THOẠI GẦN ĐÂY: "thế còn Quý?" sau khi hỏi ELO của ai đó nghĩa là member_elo với subject Quý.
- Chỉ chọn một lệnh khi câu hỏi hỏi ĐÚNG điều lệnh đó trả lời. Gần giống nhưng khác ý (chọn số ≠ điểm danh, nghỉ ≠ chưa phản hồi, lịch thi đấu ≠ ngày chơi, giờ chơi, tiền sân) thì chọn question: phần trả lời tự do có đủ dữ liệu buổi này.
- Người ta nói rất đa dạng (lịch sự, cộc lốc, viết tắt, không dấu, kèm lý do, đùa): hiểu theo Ý MUỐN, không theo câu chữ. "Cho em xin 1 slot thứ 7", "có em nha", "t vẫn đi nhé" là checkin; "em xin kiếu", "thứ 7 em kẹt rồi", "gạch tên em giúp" là checkout; "quay giúp cái", "lấy số cho em" là draw.
- "sure": true khi bạn CHẮC CHẮN tin nhắn muốn đúng lệnh đó (ý rõ, không thể hiểu cách khác); false khi bạn đang đoán. Với các lệnh làm thay đổi dữ liệu (checkin, checkout, draw, open_draw, draw_all, create_schedule, score_entry), chỉ ghi true khi người nhắn rõ ràng NHỜ làm; câu hỏi tình trạng ("tôi đi chưa?") thì không phải nhờ làm.
- Câu trả lời cho câu bot vừa hỏi lại (xem HỘI THOẠI GẦN ĐÂY) thì hiểu theo câu hỏi đó: bot hỏi "điểm danh hay xem ai đã điểm danh?" mà người nhắn đáp "cái đầu" / "điểm danh" thì là checkin, sure true.
- Không hiểu người nhắn muốn gì thì chọn clarify (khi họ muốn bot làm / tra gì đó) hoặc question (khi là trò chuyện, hỏi tự do).

Chỉ trả về một dòng JSON, ví dụ: {"command":"member_elo","subject":"Quý","sure":true} hoặc {"command":"checkout","sure":false} hoặc {"command":"clarify","ask":"Bạn muốn ...?"}.`;

/** The command a message most likely asks for, or null when the AI is unavailable or unsure. */
export async function routeZaloMessage(text: string, { members, sender, sessionDate, history = [], lessons = "" }: { members: string[]; sender?: string | null; sessionDate: string; history?: ChatTurn[]; lessons?: string }): Promise<ZaloRoute | null> {
  const context = [
    `DANH SÁCH THÀNH VIÊN: ${members.join(", ") || "(trống)"}`,
    `NGƯỜI NHẮN: ${sender || "chưa liên kết tài khoản"}`,
    `BUỔI CHƠI TỚI: ${sessionDate}`,
    ...(lessons ? [lessons] : []),
    ...(history.length ? ["HỘI THOẠI GẦN ĐÂY (để hiểu câu hỏi tiếp nối như «thế còn Quý?», «tháng trước thì sao?»):",
      ...history.slice(-6).map((turn) => `${turn.role === "user" ? "Người nhắn" : "Bot"}: ${turn.content.slice(0, 300).replace(/\s+/g, " ")}`)] : []),
    `TIN NHẮN: ${text.slice(0, 500)}`,
  ].join("\n");
  let output: string;
  try {
    ({ text: output } = await chatWithAI(SYSTEM, [{ role: "user", content: context }], { timeoutMs: 6000 }));
  } catch {
    return null;
  }
  const json = output.match(/\{[\s\S]*?\}/)?.[0];
  if (!json) return null;
  let parsed: { command?: unknown; subject?: unknown; match?: unknown; score?: unknown; sure?: unknown; ask?: unknown };
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const kind = ZALO_INTENTS.find((intent) => intent === parsed.command);
  if (!kind) return null;
  if (kind === "clarify") {
    const ask = typeof parsed.ask === "string" ? parsed.ask.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    return { kind, ask: ask || "Mình chưa chắc bạn muốn mình làm gì. Bạn nói rõ hơn giúp mình nhé?" };
  }
  const route: ZaloRoute = { kind, sure: parsed.sure === true };
  if (typeof parsed.subject === "string" && parsed.subject.trim()) {
    const subject = parsed.subject.trim();
    if (subject === "self") route.subject = "toi";
    else {
      // Only a real member's name is passed on, in the plain form the commands compare with.
      const member = members.find((name) => normalizeZaloText(name) === normalizeZaloText(subject));
      if (member) route.subject = normalizeZaloText(member);
      else if (["member_ranking", "member_elo", "drawn_number"].includes(kind)) return { kind: "question" };
    }
  }
  const match = Number(parsed.match);
  if (Number.isInteger(match) && match >= 1 && match <= 99) route.matchNo = match;
  if ((kind === "match_lookup" || kind === "match_prediction" || kind === "score_entry") && !route.matchNo) return { kind: "question" };
  if (kind === "score_entry") {
    const score = Array.isArray(parsed.score) ? parsed.score.map(Number) : [];
    if (score.length !== 2 || !score.every((n) => Number.isInteger(n) && n >= 0 && n <= 99)) return { kind: "question" };
    route.scores = [score[0], score[1]];
  }
  return route;
}
