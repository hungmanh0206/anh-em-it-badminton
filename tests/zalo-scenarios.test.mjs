// Generated scenarios for the Zalo bot: every way of calling oneself («tôi», «a», «e», «tao»…), naming someone, the time
// words («mai», «tuần này»), the endings («nhé», «ạ», «vậy», «?») and the bot's mention, combined. A phrase read as the
// wrong command, or the sender's own question read as a member named «a» / «toi», fails here. When the bot misreads a
// message in the group, add its pattern to a group below (or a new one) before fixing the parser.
import assert from "node:assert/strict";
import test from "node:test";
import { parseZaloCommand } from "../lib/zalo-command.js";

const SELF = ["tôi", "mình", "em", "anh", "a", "e", "t", "tao", "tui", "mk"];
const NAMES = ["Quý", "Sơn", "Đức Anh", "anh Quý", "a Sơn", "chị Lan"];
const WHEN = ["", " ngày mai", " mai", " tuần này", " hôm nay", " buổi này"];
const LEAD = ["", "mai ", "ngày mai "];
const END = ["", " nhé", " ạ", " nhỉ", " em", " bot", " vậy", "?"];
const MENTION = (s) => [s, `@Bot Anh Em IT ${s}`];

const cases = [];
const add = (text, allowed, extra = {}) => cases.push({ text, allowed, ...extra });

// own matches
for (const s of SELF) for (const w of WHEN) for (const l of LEAD) {
  if (l && w) continue;
  for (const tpl of [`${l}4 trận của ${s}${w}`, `${l}4 trận của ${s}${w} là trận nào`, `${l}trận của ${s}${w} là trận nào`, `${l}${s} đánh trận nào${w}`, `${l}${s} đánh với ai${w}`, `${l}các trận của ${s}${w} là trận mấy`, `${l}${s} đánh những trận nào${w}`])
    for (const e of ["", "?", " vậy", " thế"]) add(tpl + e, ["my_matches"], { self: true });
}
for (const n of NAMES) for (const w of WHEN)
  for (const tpl of [`4 trận của ${n}${w}`, `trận của ${n}${w} là trận nào`, `${n} đánh trận nào${w}`, `${n} đánh với ai${w}`, `các trận của ${n}${w}`])
    add(tpl, ["my_matches"], { name: true });
// never own matches
for (const t of ["trận của Quý thắng không", "trận của anh hôm qua thế nào", "4 trận của Quý tuần trước", "trận của a thắng chưa", "trận 4 của Quý", "ai đánh trận 3", "trận của Sơn tỉ số bao nhiêu"]) add(t, ["question", "match_lookup", "match_prediction"]);

// open draw (admin)
for (const v of ["xác nhận sang bước chọn số", "xác nhận đang bước chọn số", "chuyển sang bước chọn số", "sang bước chọn số", "mở chọn số", "mở bốc số", "xác nhận điểm danh", "chốt điểm danh", "xác nhận điểm danh và mở chọn số", "xác nhận qua bước chọn số", "cho mọi người chọn số", "mở bước chọn số"])
  for (const e of ["", " đi", " nhé", " giúp anh", " đi em", " giúp a nhé"]) add(v + e, ["open_draw"]);

// member chances: never the title race
for (const n of ["anh Hùng", "Quý", "a Sơn", "anh", "em"]) for (const t of [`khả năng ${n} 4 điểm thì sao`, `khả năng ${n} đạt 4 điểm`, `${n} có khả năng thắng cả 4 trận không`, `cơ hội ${n} ăn trọn 4 điểm`, `${n} được mấy điểm tuần này`])
  add(t, ["question"]);
for (const t of ["ai có khả năng vô địch tháng này", "khả năng vô địch của Quý", "dự đoán nhà vô địch tháng này"]) add(t, ["title_race", "question"]);

// draw / checkin / checkout with endings
for (const s of ["a", "anh", "em", "e", "mình", "tôi"]) for (const e of END) {
  add(`bốc số giúp ${s}${e}`, e === " nhỉ" || e === " em" ? ["draw", "question"] : ["draw"]); add(`điểm danh cho ${s}${e}`, ["checkin", "question"]); add(`cho ${s} nghỉ tuần này${e}`, ["checkout", "question"]);
}

// ELO / rank / drawn number: self has no name, others keep theirs
for (const s of ["tôi", "mình", "em", "a", "anh", "t"]) for (const e of ["", "?", " vậy", " thế", " nhỉ"]) {
  add(`elo của ${s} bao nhiêu${e}`, ["member_elo"], { selfToi: true });
  add(`${s} xếp hạng mấy${e}`, ["member_ranking"], { selfToi: true });
  add(`số của ${s} là mấy${e}`, ["drawn_number"], { self: true });
  add(`${s} bốc được số mấy${e}`, ["drawn_number"], { self: true });
}
for (const n of ["Quý", "Đức Anh", "anh Sơn"]) for (const e of ["", "?", " vậy"]) {
  add(`elo của ${n} bao nhiêu${e}`, ["member_elo"], { name: true });
  add(`${n} xếp hạng mấy${e}`, ["member_ranking"], { name: true });
  add(`số của ${n} là mấy${e}`, ["drawn_number"], { name: true });
}
// matches by number
for (const m of [1, 3, 8]) for (const e of ["", "?", " em", " vậy"]) {
  add(`trận ${m} ai thắng${e}`, ["match_prediction", "match_lookup", "question"]);
  add(`soi kèo trận ${m}${e}`, ["match_prediction"]);
  add(`trận ${m} đội nào${e}`, ["match_lookup"]);
}
for (const t of ["trận 3 21-15", "trận 3 21 15", "điền tỉ số trận 8 là 14-21", "trận 7 16-21, trận 8 14-21"]) add(t, ["score_entry"]);
// absence / check-in with time words
for (const w of ["", "tuần này ", "mai ", "hôm nay "]) for (const s of ["em", "a", "mình", "t"]) for (const e of ["", " nhé", " nha", " ạ"]) {
  add(`${w}${s} nghỉ${e}`, ["checkout"]); add(`${w}${s} bận${e}`, ["checkout"]);
  add(`${w}${s} đi${e}`, ["checkin", "question"]);
}
for (const t of ["em nghỉ à", "a nghỉ hả", "Quý nghỉ à", "tuần này ai nghỉ", "ai báo vắng"]) add(t, ["question", "absent"]);
// the schedule: every match, never just the day
for (const lead of ["", "xem ", "cho xem ", "hiển thị ", "gửi "]) for (const what of ["lịch thi đấu", "lịch đấu", "lịch", "các trận"]) for (const w of ["", " tuần này", " hôm nay", " mai", " buổi này"]) for (const e of ["", " nào", " đi", "?", " nhé"])
  add(`${lead}${what}${w}${e}`, ["week_schedule"]);
for (const t of ["tạo lịch", "chốt lịch nhé", "khi nào tạo lịch", "tuần này đánh ngày nào"]) add(t, ["create_schedule", "question", "date"]);
// rankings
for (const t of ["bxh", "xem bxh", "bxh tháng này", "bảng xếp hạng", "ai đang dẫn đầu", "bxh elo", "elo", "bxh và elo"]) add(t, ["ranking", "elo_ranking", "ranking_elo"]);


test("generated scenarios are read as the right command, for the right person", () => {
  const wrong = [];
  for (const c of cases) for (const text of MENTION(c.text)) {
    const r = parseZaloCommand(text);
    const bad = !c.allowed.includes(r.kind)
      || (c.self && r.subject)
      || (c.selfToi && r.subject && !/^(?:toi|minh|em|tui|to|tao)$/.test(r.subject))
      || (c.name && r.kind !== "question" && !r.subject);
    if (bad) wrong.push(`${text} → ${r.kind}${r.subject ? ` [${r.subject}]` : ""} (expected ${c.allowed.join(" / ")})`);
  }
  assert.ok(cases.length > 2500, `only ${cases.length} scenarios`);
  assert.deepEqual([...new Set(wrong)], []);
});
