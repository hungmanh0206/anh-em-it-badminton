import { extractZaloPeriod } from "./zalo-period.js";

export const normalizeZaloText = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/đ/g, "d")
  .trim().replace(/\s+/g, " ");

function normalizeQuestion(question) {
  return normalizeZaloText(question)
    .replace(/^[,:!? .]+|[,:!? .]+$/g, "")
    .replace(/^(?:bot oi|ad oi|cho (?:minh|toi|em|tui) hoi|hoi chut|hoi ti)(?:[,: ]+|$)/, "")
    .replace(/(?:[ ,]+(?:roi|vay|the|a|nhi|nhe|ha|hen|di))+$/, "")
    .replace(/\b(?:ko|khongg|khg|k)\b/g, "khong")
    .replace(/\b(?:hum nao|bua nao|bua may)\b/g, "hom nao")
    .trim();
}

export function rankingSubject(question) {
  const words = normalizeQuestion(question);
  if (/\b(?:elo|level|tuan truoc|tuan sau|thang truoc|thang sau|nam ngoai|hom qua|thang [0-9]+)\b/.test(words)) return null;
  const subject = words.match(/^(?:cho (?:minh|toi|em) hoi )?(.+?) (?:dang )?(?:xep (?:hang|thu)|dung (?:hang|thu|vi tri)|o (?:hang|vi tri)|hang|top) (?:thu )?(?:tam )?(?:bao nhieu|may|nao)(?: (?:trong (?:bxh|bang xep hang)|thang nay|hien tai))*$/)?.[1]
    ?? words.match(/^(?:hang|vi tri|thu hang) cua (.+?) (?:trong (?:bxh|bang xep hang) |thang nay |hien tai )*(?:la )?(?:bao nhieu|may|nao)$/)?.[1];
  if (!subject || !/^[a-z ]{1,65}$/.test(subject) || /^(?:ai|nguoi nao|thanh vien nao)$/.test(subject)) return null;
  return subject.replace(/^(?:(?:anh|chi|ban|chu|bac) )/, "");
}

// How members call themselves when they write to the bot: «a» is «anh», «e» is «em». One list for every command.
const SELF = "(?:toi|minh|em|anh|chi|tui|tao|to|t|a|e|c|mk|mik|mih)";
const HELP = "(?:giup|ho|cho|dum|gium|gum|jup)";
const ENDING = "(?:nhe|nha|nhen|voi|di|luon|nao|a|vay|ngay|cai|phat|(?:bot|em|e) oi|bot|cam on|thanks|tks|(?:tuan|buoi|hom) nay)";
const isSelf = (/** @type {string} */ word) => new RegExp(`^${SELF}$`).test(word);
// The lookups know «toi», «minh», «em», «tui», «to» and «tao» as the sender; the other words become «toi».
const selfAsToi = (/** @type {string} */ word) => isSelf(word) && !/^(?:toi|minh|em|tui|to|tao)$/.test(word) ? "toi" : word;

/** «Bốc hộ a số với», «quay cho em một số», «giúp anh bốc số»: {} for the sender, { subject } for someone named, null otherwise.
 * @param {string} normalized @returns {{ subject?: string } | null} */
function drawRequest(normalized) {
  // «Chọn số được không?» asks; «chọn số giúp anh được không?» is a polite request.
  if (/\?|(?:duoc|dc) (?:khong|ko|k|hong)\b/.test(normalized) && !new RegExp(`\\b${HELP} `).test(normalized)) return null;
  const text = normalized.replace(/[.,!?~:()]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(new RegExp(`(?: (?:duoc|dc) (?:khong|ko|k|hong))$`), "")
    .replace(new RegExp(`(?: ${ENDING})+$`), (tail, at, whole) => {
      // «Giúp a»: that «a» is who it is for, not the polite «ạ» at the end.
      const own = tail.match(/^ a(?= |$)/) && new RegExp(`(?:^| )${HELP}$`).test(whole.slice(0, at));
      return own ? " a" : "";
    })
    .replace(/^(?:(?:bot|em|e|ad) oi |alo |hay |nho |bot |em |e )+(?=(?:quay|boc|chon|lay|rut|giup|cho|ho) )/, "")
    .replace(new RegExp(`^${HELP} ${SELF} (?=(?:quay|boc|chon|lay|rut) )`), "");
  const verb = "(?:quay|boc|chon|lay|rut)";
  const count = "(?:mot |1 |cai |con |phat )*";
  if (new RegExp(`^(?:quay|boc|chon|rut) ${count}so$`).test(text)
    || new RegExp(`^${verb} ${count}so ${HELP}(?: ${SELF})?(?: (?:mot|1) (?:so|cai|phat))?$`).test(text)
    || new RegExp(`^${verb} (?:${HELP} )?(?:${SELF} )?${count}so$`).test(text)
    || new RegExp(`^(?:quay|boc|rut) ${HELP}(?: ${SELF})?(?: (?:mot|1)(?: (?:cai|phat))?)?$`).test(text)) return {};
  const other = text.match(new RegExp(`^(?:(?:quay|boc|chon|lay|rut) ${count}so|quay|boc|rut) ${HELP} (?:(?:anh|chi|ban|em|chu|bac|a|c|e) )?([a-z]+(?: [a-z]+){0,3}?)(?: ${count}so)?$`))
    ?? text.match(new RegExp(`^(?:chon|lay) ${HELP} (?:(?:anh|chi|ban|em|chu|bac|a|c|e) )?([a-z]+(?: [a-z]+){0,3}?) ${count}so$`));
  // «Bốc số giúp tôi em»: the sender, then the bot called «em».
  if (other && new RegExp(`^${SELF} (?:em|e|bot|ad)$`).test(other[1])) return {};
  if (!other || isSelf(other[1]) || /\b(?:ai|chua|khong|ko|k|sao|nao|gi|khi|neu|xong|nguoi|nha|nhom|ae|het)\b/.test(other[1])) return null;
  return { subject: other[1] };
}

/** The message with the sender's own words for themselves written one way, for the check-in and absence patterns:
 * «điểm danh hộ a» → «diem danh giup toi». «Điểm danh hộ a Quý» keeps its name.
 * @param {string} normalized */
function plainSelf(normalized) {
  const end = `(?=(?: ${ENDING})*(?: (?:duoc|dc) (?:khong|ko|k|hong))?[.!?]*$)`;
  return normalized
    .replace(/^(?:(?:bot|em|e|ad) oi,? |alo,? |nho |bot |em |e )+(?=(?:diem danh|bao vang|bao nghi|xin nghi|huy|giup|ho|cho) )/, "")
    .replace(new RegExp(`^(?:giup|ho|cho|dum|gium) ${SELF} (?=(?:diem danh|bao vang|bao nghi|xin nghi|huy (?:diem danh|bao vang)))`), "")
    .replace(new RegExp(` (?:giup|ho|dum|gium|gum|jup|cho) ${SELF}${end}`), " giup toi")
    .replace(new RegExp(` (?:giup|ho|dum|gium|gum|jup)(?: (?:cai|phat))?(?=(?: (?:voi|nhe|nha|di))*[.!]*$)`), " giup toi")
    .replace(new RegExp(`^cho ${SELF} (?=(?:nghi|vang|bao vang|xin nghi|vao|tham gia|di|choi)\\b)`), "cho toi ")
    // «A nghỉ nhé», «e bận rồi». Not «anh nghỉ à», which asks.
    // «A nghỉ ạ» is told; «a nghỉ à» asks, and never gets here (see «wondering»).
    .replace(/^((?:tuan nay|buoi nay|hom nay|ngay mai|mai) )?(?:anh|chi|a|e|c|mk|mik|to)(?= (?:(?:tuan nay|buoi nay|hom nay|ngay mai|mai|xin) )*(?:nghi|vang|ban|khong|ko|k|hong|tham gia)\b(?!.*(?: ha| chua|\?)$))/, "$1toi");
}

const YES_WORD = "(?:dung|chuan|ok|oke|okay|oki|okie|okela|xac nhan|luu|chinh xac|yes|yep|yeah|co|u|uh|um|uhm|uk|uki|o|da|vang|phai|dong y|duoc|dc|chot|ghi|lam)";
const YES_FILL = "(?:roi|nhe|nha|di|luon|a|ok|bot|em|anh|chi|(?:giup|ho|dum|gium|cho)(?: (?:toi|minh|tui|anh|em|a|e))?|vao|lai|the|vay|do|day|ma|nao|nhanh|la|qua|ay|oi|luu)";
/** A short yes: only yes-words and the little words around them, at most six. @param {string} text */
function isYes(text) {
  if (text.split(" ").length > 6 || /\b(?:khong|ko|chua|sai|huy|dung luu)\b/.test(text)) return false;
  // It starts with the yes itself: «có mình nhé» and «tôi đi được rồi» are about coming, not an answer.
  return new RegExp(`^${YES_WORD}(?: (?:${YES_WORD}|${YES_FILL}))*$`).test(text);
}

/** «Trận 3 21-15», «nhập tỉ số trận 2: 21 18», «sửa trận 3 thành 21-17», «điền giúp a trận 8 là 14-21», «t7 16-21, t8 14-21»:
 * each match and its score as written, or null.
 * @param {string} normalized @returns {{ matchNo: number, scores: [number, number] }[] | null} */
function scoreEntries(normalized) {
  if (/\?|(?: a| ha| khong| chua| ko)$/.test(normalized.replace(/[.!\s]+$/, ""))) return null;
  const text = normalized.replace(/[–—]/g, "-").replace(/[.!]+$/, "").replace(/\s+/g, " ").trim()
    .replace(new RegExp(` (?:giup|ho|dum|gium|cho) ${SELF}(?= |$)`, "g"), "")
    .replace(/^(?:(?:hay|bot oi|bot|em oi|nho|giup|alo) )+/, "")
    .replace(/^(?:nhap|luu|ghi|dien|cap nhat|update|sua|chot|bao)(?: lai)?(?: (?:(?:ti|ty) so|diem|ket qua))?(?: (?:cho|cua|cac))? /, "")
    .replace(/^(?:(?:ti|ty) so|ket qua|diem)(?: (?:cua|cac))? (?=t)/, "")
    .replace(/(?: (?:nhe|nha|di|luon|voi|giup|em|bot|nhe|ok|nhanh|nao|a))+$/, "");
  const item = "(?:tran (?:so )?|t)([1-9][0-9]?)(?: (?:(?:ti|ty) so|ket qua|diem)(?: la)?)?(?: (?:la|thanh))?[ :,]*([0-9]{1,2}) ?(?:-|:|\\/| ) ?([0-9]{1,2})";
  if (!new RegExp(`^${item}(?:(?: ?[,;] ?| va | )${item})*$`).test(text)) return null;
  return [...text.matchAll(new RegExp(item, "g"))].map((found) => ({ matchNo: Number(found[1]), scores: /** @type {[number, number]} */ ([Number(found[2]), Number(found[3])]) }));
}

// «Xem», «cho mình xem»; «đầy đủ», «cả 10 người», «mới nhất»; «như nào», «ra sao»: around the BXH and ELO tables.
const SHOW = "(?:(?:cho )?(?:(?:minh|toi|em|tui|anh|a|e) )?xem|gui|xin)";
const FULL = "(?:moi nhat|day du|full|tat ca|ca (?:clb|nhom|doi)|(?:ca )?(?:[0-9]+|muoi) (?:nguoi|thanh vien)|cua ca (?:clb|nhom))";
const HOW = "(?:nhu the nao|nhu nao|ntn|ra sao|the nao|sao|di|nhe|nha|voi)";

// «Dời buổi (tuần này) sang chủ nhật», «dời lịch qua thứ 6 8/1 lúc 17h-19h», «hủy buổi tuần này».
const SESSION_WORDS = "(?:buoi|lich)(?: (?:choi|danh|tap))?(?: (?:tuan nay|nay|thu 7(?: nay)?))?";
const WEEKDAY = "(chu nhat|cn|thu (?:2|3|4|5|6|7|hai|ba|tu|nam|sau|bay)|t[2-7])";
const CLOCK = "(?:[01]?[0-9]|2[0-3])(?:h|:)?(?:[0-5][0-9])?h?";
const MOVE_SESSION = `doi ${SESSION_WORDS} (?:sang|qua|vao|toi|thanh) ${WEEKDAY}(?: (?:ngay )?([0-9]{1,2})\\/([0-9]{1,2}))?(?:(?: (?:luc|tu|choi|danh))? (${CLOCK} ?- ?${CLOCK}))?`;
const CANCEL_SESSION = `huy ${SESSION_WORDS}`;
const ADMIN_ENDING = "(?: (?:di|nhe|nha|luon|giup (?:toi|minh|anh|em)))*";
const WEEKDAY_NUMBER = { "chu nhat": 0, cn: 0, hai: 1, ba: 2, tu: 3, nam: 4, sau: 5, bay: 6 };
/** The day a session moves to, as written: its weekday (0 = Sunday), maybe its date, maybe a time such as «17h-19h».
 * @param {RegExpMatchArray} found */
function moveTarget(found) {
  const day = found[1].replace(/^thu /, "").replace(/^t(?=[2-7]$)/, "");
  const weekday = /^[2-7]$/.test(day) ? Number(day) - 1 : WEEKDAY_NUMBER[/** @type {keyof typeof WEEKDAY_NUMBER} */ (day)];
  return {
    weekday,
    ...(found[2] ? { dayOfMonth: Number(found[2]), monthNo: Number(found[3]) } : {}),
    ...(found[4] ? { time: found[4].replace(/\s+/g, "") } : {}),
  };
}

/** @returns {{ kind: string, question: string, addressed: boolean, period?: import("./zalo-period.js").ZaloPeriod, subject?: string, matchNo?: number, scores?: number[], monthNo?: number, lesson?: string, weekday?: number, dayOfMonth?: number, time?: string, entries?: { matchNo: number, scores: [number, number] }[] }} */
export function parseZaloCommand(text) {
  const withoutMention = text.replace(/\[@[^\]]+\]|@Bot Anh Em IT(?=$|[\s,.?!:])/gi, " ");
  const addressed = withoutMention !== text;
  const question = withoutMention.trim().replace(/\s+/g, " ");
  const normalized = normalizeZaloText(question);
  const corrected = normalizeQuestion(question)
    .replace(/\b(?:xep hagn|xep han|xep hag|xep hangg|xep hgang)\b/g, "xep hang")
    .replace(/\b(?:diem dahn|diem dah|diem danhh)\b/g, "diem danh")
    .replace(/\b(?:vo dcih|vo dichh|vo dih)\b/g, "vo dich")
    .replace(/\b(?:du dona|du don|du doanl)\b/g, "du doan");
  const { words, period } = extractZaloPeriod(corrected);
  const read = { question, addressed, period };
  // An admin's scores: «trận 3 21-15», «điền tỉ số trận 8 là 14-21 giúp anh», «trận 7 16-21, trận 8 14-21». Read before
  // the dates, since "21-15" could look like one.
  const entries = scoreEntries(normalized);
  if (entries) return { kind: "score_entry", question, addressed, matchNo: entries[0].matchNo, scores: entries[0].scores, entries };
  // Destructive admin steps, each in two messages: the request, then «xác nhận …» naming the same thing.
  const tidy = normalized.replace(/[.!]+$/, "");
  const confirmDelete = tidy.match(/^xac nhan (?:xoa|huy) (?:(?:diem|ti so|ty so|ket qua) )?tran (?:so )?([1-9][0-9]?)$/);
  if (confirmDelete) return { kind: "confirm_delete_score", question, addressed, matchNo: Number(confirmDelete[1]) };
  const deleteScore = tidy.match(/^(?:(?:hay|bot oi) )?(?:xoa|huy) (?:diem|ti so|ty so|ket qua)(?: cua)? tran (?:so )?([1-9][0-9]?)(?: (?:di|nhe|nha|luon|giup (?:toi|minh|anh|em)))*$/);
  if (deleteScore) return { kind: "delete_score", question, addressed, matchNo: Number(deleteScore[1]) };
  const confirmClose = tidy.match(/^xac nhan chot (?:bxh|bang xep hang|thang)(?: thang ([1-9]|1[0-2]))?$/);
  if (confirmClose) return { kind: "confirm_close_month", question, addressed, ...(confirmClose[1] ? { monthNo: Number(confirmClose[1]) } : {}) };
  const closeMonth = tidy.match(/^(?:(?:hay|bot oi) )?chot (?:bxh|bang xep hang|thang)(?: thang ([1-9]|1[0-2]))?(?: (?:di|nhe|nha|luon|giup (?:toi|minh|anh|em)))*$/);
  if (closeMonth) return { kind: "close_month", question, addressed, ...(closeMonth[1] ? { monthNo: Number(closeMonth[1]) } : {}) };
  // Moving or cancelling this week's session (Admin / Sub-admin), in two messages too: «dời buổi sang chủ nhật»
  // (read back with the exact day), then «xác nhận dời buổi sang CN 3/1»; «hủy buổi tuần này», then «xác nhận hủy buổi».
  const confirmMove = tidy.match(new RegExp(`^xac nhan ${MOVE_SESSION}$`));
  if (confirmMove) return { kind: "confirm_move_session", question, addressed, ...moveTarget(confirmMove) };
  const moveSession = tidy.match(new RegExp(`^(?:(?:hay|bot oi|admin) )?${MOVE_SESSION}${ADMIN_ENDING}$`));
  if (moveSession) return { kind: "move_session", question, addressed, ...moveTarget(moveSession) };
  if (new RegExp(`^xac nhan ${CANCEL_SESSION}$`).test(tidy)) return { kind: "confirm_cancel_session", question, addressed };
  if (new RegExp(`^(?:(?:hay|bot oi|admin) )?${CANCEL_SESSION}${ADMIN_ENDING}$`).test(tidy)) return { kind: "cancel_session", question, addressed };
  // Answers to the bot's own question («đúng» to save a score, «hủy» to drop it), and telling it that it got something wrong.
  // Any short yes, however it is said: «đúng rồi lưu đi», «ừ đúng», «ok em», «lưu giúp anh». («Xác nhận giúp tôi» is the
  // admin's button, read further down.)
  if (isYes(tidy) && !(/\bxac nhan\b/.test(tidy) && /\b(?:giup|ho|dum|cho|bam|nut)\b/.test(tidy))) return { kind: "confirm", question, addressed };
  if (/^(?:huy|huy di|thoi|bo|bo qua|khong luu|dung luu|dung|khoan)(?: (?:nhe|nha|di|roi|a|em|bot|thoi|luon|bo|di))*$/.test(tidy)
    && !/^dung$/.test(tidy)) return { kind: "cancel", question, addressed };
  // Teaching the bot: «nhớ là …», «ghi nhớ: …», «từ giờ hiểu là …», «dạy bot: …». The lesson keeps the member's own
  // wording (accents included); a question («nhớ là ai không?») is not one.
  const teach = normalized.match(/^(?:(?:hay |bot oi,? |bot )?(?:ghi nho|nho giup(?: (?:toi|minh|anh|em))?|hay nho|nho ky|nho (?:la|rang)|hoc (?:dieu|cai) nay|day bot|bot hoc)(?: (?:la|rang|dieu nay|cai nay|nhe|nha|giup))*|tu (?:gio|nay)(?: tro di| ve sau)?,? (?:hay |bot )?(?:hieu|nho|goi|biet)(?: (?:la|rang))?)[:,]? (.+)$/);
  // «Nhớ giúp em là thứ 7 này nghỉ» is an absence, not a lesson: about the sender's own coming or going, it goes on.
  const aboutAttendance = /\b(?:nghi|vang|ban|tham gia|diem danh|boc so|quay so|di duoc|khong di)\b/.test(teach?.[1] ?? "") && /\b(?:nay|toi|minh|em|tui|t)\b/.test(teach?.[1] ?? "");
  if (teach && !aboutAttendance && !/(?:\?|\b(?:khong|ko|chua|k)\??)$/.test(normalized) && teach[1].split(" ").length >= 2) {
    const skip = normalized.length - teach[1].length;
    const prefixWords = normalized.slice(0, skip).trim().split(/\s+/).length;
    const original = question.trim().split(/\s+/).slice(prefixWords).join(" ").replace(/^[:,\s]+/, "");
    return { kind: "teach", question, addressed, lesson: original || teach[1] };
  }
  // «Không» / «thôi khỏi» to the bot's own question: drops what it offered to do (on its own, it is just conversation).
  if (/^(?:khong|ko|k|kg|hong|khong phai|ko phai|chua|thoi khoi|khoi|no|nope|khong can|ko can|thoi bo di|dung lam)(?: (?:nhe|nha|di|roi|a|dau|bot))*[.!]?$/.test(normalized)) return { kind: "deny", question, addressed };
  if (/^(?:(?:bot |may |ban )?(?:tra loi |hieu |noi |tinh )?sai (?:roi|bet|het)?|(?:bot |may |ban )?(?:tra loi |hieu |noi |tinh )sai(?: roi| bet| het)?|khong dung|ko dung|nham roi|bot ngu(?: qua)?)(?: (?:nhe|nha|roi|a))*[.!]?$/.test(normalized.trim())) return { kind: "reported_wrong", question, addressed };
  if (asksVenue(words, period)) return { kind: "venue", ...read };
  if (period?.unit === "ambiguous") return { kind: "clarify_period", ...read };
  // «Tuần này a đi nhé» says who is coming; only «tuần này thì sao» follows up on the period.
  if (period && /^(?:(?:con|the|vay) )*(?:(?:thi|thi sao|the nao|ra sao|sao|vay|nhu the nao))?$/.test(words)
    && !/(?:^|\s)(?:toi|minh|em|anh|chi|a|e|c|t|tui|tao|mk) (?:di|nghi|ban|vang|tham gia|choi)\b/.test(normalized)) {
    return { kind: "followup_period", ...read };
  }

  // BXH and ELO in one question: both tables, in full.
  if (/\b(?:bxh|bang xep hang)\b/.test(words) && /\belo\b/.test(words) && !/^(?:bxh|bang xep hang) elo\b/.test(words) && new RegExp(`^(?:${SHOW} )?(?:(?:bxh|bang xep hang|bang|he so|diem|va|voi|cua|ca|elo|${FULL}) ?)+(?: ${HOW})?$`).test(words)) return { kind: "ranking_elo", ...read };
  if (new RegExp(`^(?:${SHOW} )?(?:bxh|bang xep hang)(?: (?:thang nay|hien tai|bay gio|${FULL}))*(?: ${HOW})?$`).test(words)
    || /^(?:(?:cho (?:minh|toi|em|tui) )?xem (?:bxh|bang xep hang)(?: (?:thang nay|hien tai))?|ai (?:dang )?(?:dan dau|dung dau|dan bang|top 1)(?: (?:bxh|bang xep hang))?(?: (?:thang nay|hien tai))?)$/.test(words)) {
    return { kind: "ranking", ...read };
  }
  if (/\b(?:vo dich|quan quan|len ngoi|gianh cup|am cup)\b/.test(words)
    && /\b(?:kha nang|co hoi|du doan|du bao|ung vien|co the|sang gia|sang cua|co cua|trien vong|ty le|ti le|xac suat)\b/.test(words)) {
    return { kind: "title_race", ...read };
  }
  const match = words.match(/\btran (?:so )?([1-9][0-9]?)\b/);
  if (match && !/\b(?:tuan truoc|tuan sau|thang truoc|hom qua|hom sau|ngay [0-9]+|thang [0-9]+|nhap|sua|xoa|luu)\b/.test(words)) {
    if (/\b(?:du doan|du bao|ai thang|doi nao thang|ty le thang|ti le thang|co hoi|cua tren|co kha nang|co cua thang|nghieng (?:ve|ben)|keo nao tren|cua nao tren|(?:soi |xem )?keo(?: tran)?)\b/.test(words)) {
      return { kind: "match_prediction", ...read, matchNo: Number(match[1]) };
    }
    if (/\b(?:ti so|ty so|ket qua|doi nao|co ai|ai danh|lich|may may|bao nhieu diem)\b/.test(words)) {
      return { kind: "match_lookup", ...read, matchNo: Number(match[1]) };
    }
  }
  const eloSubject = words.match(/^(?:elo (?:hien tai )?(?:cua )?(.+?)|(.+?) (?:dang co )?elo) (?:(?:la|gio|tam|hien tai) )*(?:bao nhieu|may)(?: diem)?$/);
  if (eloSubject && !/\b(?:truoc|sau|hom qua|thang [0-9]+)\b/.test(words)) {
    return { kind: "member_elo", ...read, subject: selfAsToi((eloSubject[1] ?? eloSubject[2]).replace(/^(?:anh|chi|ban|chu|bac) /, "")) };
  }
  if (/^(?:ai (?:dang )?(?:dung dau|dan dau|top 1) (?:bxh )?elo|(?:bxh|bang xep hang) elo(?: hien tai)?)$/.test(words)
    || new RegExp(`^(?:${SHOW} )?(?:(?:bang|bxh|bang xep hang|he so|diem) )?elo(?: (?:hien tai|bay gio|${FULL}))*(?: ${HOW})?$`).test(words)) {
    return { kind: "elo_ranking", ...read };
  }
  const subject = rankingSubject(words);
  if (subject) return { kind: "member_ranking", ...read, subject: selfAsToi(subject) };
  if (normalized === "lien ket") return { kind: "link", question, addressed };
  // Who has not drawn yet, and the numbers drawn so far (this week's session).
  if (/\b(?:ai|nhung ai|nguoi nao|nhung nguoi nao|bao nhieu nguoi|may nguoi)\b.*\bchua (?:chon|boc|quay|lay) so\b/.test(words)
    || /^(?:danh sach )?(?:nhung )?nguoi chua (?:chon|boc|quay) so$/.test(words)) return { kind: "undrawn", ...read };
  if (/^(?:(?:xem |cho (?:minh|toi|em) xem )?(?:danh sach|bang) (?:so|boc so|chon so|so da boc|so da chon)(?: (?:tuan nay|buoi nay))?|(?:nhung )?ai (?:da )?(?:chon|boc|quay) so(?: roi)?(?: (?:tuan nay|buoi nay))?(?: (?:khong|chua))?|(?:moi nguoi|ca nhom|tat ca) (?:da )?(?:boc|chon|quay) (?:duoc )?so (?:may|gi|nao|bao nhieu)(?: (?:the|vay|roi))?|so cua (?:moi nguoi|ca nhom|tat ca))$/.test(words)) {
    return { kind: "draw_list", ...read };
  }
  // "Số của t là số bao nhiêu", "tôi số mấy", "Quý bốc được số mấy": the number someone drew this week.
  const numberAsk = words.match(/^(?:(?:so|so boc|so quay|so chon) cua ([a-z ]+?)|([a-z ]+?) (?:(?:da )?(?:boc|quay|chon) (?:duoc )?)?so) (?:la )?(?:so )?(?:bao nhieu|may|nao|gi)$/);
  if (numberAsk && !/\b(?:tran|ti|ty|diem|elo|hang)\b/.test(numberAsk[1] ?? numberAsk[2])) {
    const who = (numberAsk[1] ?? numberAsk[2]).replace(/^(?:anh|chi|ban|chu|bac|a|c) /, "");
    const self = isSelf(who);
    return { kind: "drawn_number", question, addressed, ...(self ? {} : { subject: who }) };
  }
  // Drawing a number: for the sender, however they call themselves, or (refused later) for another member.
  // «Em nghỉ à», «bốc số hả» ask, while «em nghỉ ạ» tells: only the accent shows which.
  const wondering = /(?:^|\s)(?:à|hả|há|hở|nhỉ)[\s?.!]*$/iu.test(question.normalize("NFC"));
  // «Bốc số cho mọi người / cả nhà / tất cả»: the admin draws a number for everyone going who has none (opening the
  // draw first if it is still closed). Drawing stays each member's own choice otherwise.
  if (!wondering && /^(?:(?:bot oi|bot|nho|giup|hay|em|ban|oi) )*(?:boc|chon|quay)(?: so)?(?: (?:cho|ho|giup))? (?:moi nguoi|ca nha|tat ca(?: moi nguoi)?|ca clb|ca hoi|ca doi|ca nhom|ca team|toan bo|het|ca anh em|moi anh em|tat ca anh em|toan bo anh em|ae|nhung nguoi con lai|may nguoi con lai|nguoi con lai|nhung nguoi con thieu|nguoi con thieu|nguoi chua co so|nhung nguoi chua co so)(?: (?:di|nhe|nha|luon|voi|ngay|a|bot|em|tuan nay|buoi nay|hom nay|moi nguoi|luot|so|cho|het|the|nao|giup|ho|minh|toi))*[\s?.!]*$/.test(normalized.replace(/[«»"“”'.!,]+/g, " ").replace(/\s+/g, " ").trim())) {
    return { kind: "open_draw", question, addressed, drawAll: true };
  }
  const drawing = wondering ? null : drawRequest(normalized);
  if (drawing) return { kind: drawing.subject ? "draw_other" : "draw", question, addressed, ...drawing };
  // Admin steps of the session: confirm the check-in and open the draw, then create the schedule from the numbers.
  // Named after the app's buttons too: «bấm nút xác nhận điểm danh và chọn số giúp tôi», «xác nhận điểm danh & mở chọn số».
  const step = normalized.replace(/[«»"“”'.!,]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^(?:(?:bot oi|bot|hay|nho|giup(?: (?:toi|minh|anh|em))?|cho (?:toi|minh|anh|em)|(?:bam|nhan|an|click|kich)(?: (?:vao|chon))?|(?:cai )?nut) )+/, "")
    .replace(/(?: (?:di|nhe|nha|luon|voi|ngay|a|bot|em|tuan nay|buoi nay|hom nay|(?:giup|cho|ho)(?: (?:toi|minh|anh|em|a|t))?))+$/, "");
  // «Mọi người chọn số xong rồi, tạo lịch đi»: the reason first, then the step.
  const task = /\b(?:chua|sao|ai|khi nao|neu|khong|ko)\b/.test(step) ? step
    : step.replace(/^(?:[a-z0-9]+ ){1,12}?(?:xong|du|het|roi)(?: (?:xong|du|het|roi|so|nguoi))* (?:thi )?(?=(?:bam |nhan |an |nut )*(?:xac nhan|chot|mo|tao|lap|len|xep|cho) )/, "").replace(/^(?:(?:bam|nhan|an|nut) )+/, "");
  const openDraw = "(?:mo |sang |qua |chuyen sang |cho )?(?:moi nguoi |ca nha |ae |anh em )?(?:buoc |man |phan )?(?:chon|boc|quay) so";
  if (new RegExp(`^(?:(?:xac nhan|chot) diem danh(?: (?:(?:va|&|\\+|roi|de|xong) )*${openDraw})?|mo (?:buoc |man |phan )?(?:chon|boc|quay) so|(?:(?:xac nhan|chot) )?(?:sang|qua|chuyen sang|chuyen qua|dang(?= (?:buoc|man|phan) )) (?:buoc |man |phan )?(?:chon|boc|quay) so|cho (?:moi nguoi |ca nha |ae |anh em )?(?:chon|boc|quay) so)$`).test(task)) {
    return { kind: "open_draw", question, addressed };
  }
  if (/^(?:(?:xac nhan|chot)(?: (?:ket qua )?(?:chon |boc |quay )?so)?(?: (?:va|&|\+|roi|de|xong|du))* )?(?:tao|lap|len|xep|chot|xac nhan|mo) lich(?: thi dau| dau)?$|^(?:xac nhan|chot) (?:ket qua )?(?:chon |boc |quay )?so(?: (?:xong|du|roi))*$/.test(task)) {
    return { kind: "create_schedule", question, addressed };
  }
  // «Bấm nút xác nhận giúp tôi», no step named: whichever button the session is at. («Xác nhận» alone answers the bot.)
  if (step !== tidy && /^(?:xac nhan|nut xac nhan)$/.test(task)) return { kind: "next_step", question, addressed };
  const own = wondering ? "" : plainSelf(normalized);
  // "Báo vắng", "tuần này mình bận", "t nghỉ nhé", "không đi được", "hủy điểm danh": the sender won't come this week.
  if (/^(?:(?:hay |bot oi )?(?:bao (?:vang|nghi|ban)|xin nghi|huy (?:diem danh|tham gia)|cho (?:toi|minh|em|tui|t) (?:nghi|vang|bao vang|xin nghi))(?: (?:giup|cho|ho) (?:toi|minh|em|anh|tui|t))?|(?:(?:tuan nay|buoi nay|hom nay|lan nay|ngay mai|mai) )?(?:toi|minh|em|tui|t|tao) (?:(?:tuan nay|buoi nay|hom nay|lan nay|ngay mai|mai) )?(?:xin )?(?:nghi|vang|ban(?: viec)?|(?:khong|ko|k|hong) (?:di|tham gia|den|toi|choi)(?: duoc)?)|(?:(?:tuan nay|buoi nay|hom nay|lan nay) )?(?:khong|ko|k|hong) (?:di|tham gia|den|choi) duoc)(?: (?:tuan nay|buoi nay|hom nay))?(?: (?:nhe|nha|voi|di|luon|roi|a|nhe))*(?: (?:duoc|dc) (?:khong|ko|k|hong)\??)?[.!]?$/.test(own)) {
    return { kind: "checkout", question, addressed };
  }
  // Also back in after an absence: «điểm danh lại», «em đi lại nhé», «tôi đi được rồi», «hủy báo vắng», «thêm em vào».
  if (/^(?:doi y,? )?(?:(?:hay |bot oi )?diem danh(?: tham gia)?(?: lai)?(?: (?:giup|cho) (?:toi|minh|em|anh|tui))?(?: lai)?|(?:(?:hay |bot oi )?(?:huy|bo) (?:bao vang|bao nghi|xin nghi|vang))|(?:cho|them) (?:toi|minh|em|tui|t) (?:vao|(?:tham gia|di|choi)(?: lai)?)|(?:(?:tuan nay|buoi nay|hom nay) )?(?:toi|minh|em|tui|t|tao) (?:(?:tuan nay|buoi nay|hom nay|lai|doi y,?) )?(?:tham gia|di|co mat|di danh|choi)(?: lai)?(?: duoc(?: roi)?)?(?: (?:tuan nay|buoi nay|hom nay))?)(?: (?:nhe|nha|voi|di|luon|a|roi))*(?: (?:duoc|dc) (?:khong|ko|k|hong)\??)?[.!]?$/.test(own)) return { kind: "checkin", question, addressed };
  // Who said they won't come (not the same as who has not answered).
  if (/^(?:(?:nhung )?ai (?:da )?(?:nghi|vang|bao vang|bao nghi|ban|khong di)|danh sach (?:vang|nghi|bao vang)|(?:nhung )?nguoi (?:nghi|vang|bao vang))(?: (?:tuan nay|buoi nay|hom nay))?$/.test(words)) return { kind: "absent", ...read };
  if (/^(?:bao nhieu|may) nguoi (?:da )?(?:diem danh|di|tham gia|co mat|xac nhan)(?: (?:tuan nay|buoi nay|roi))*$|^(?:tuan nay|buoi nay) (?:co )?(?:bao nhieu|may) nguoi(?: (?:di|tham gia|diem danh))?$/.test(words)) return { kind: "attendance_count", ...read };
  // "Tôi đánh trận nào / với ai", "Quý đánh trận mấy": the matches someone plays in this week's schedule.
  // Also «4 trận của a ngày mai», «mai 4 trận của anh là trận nào»: the session is always this week's.
  const ahead = Boolean(period && (period.unit === "week" || period.unit === "day") && period.offset >= 0);
  const when = "(?:hom nay|tuan nay|buoi nay|ngay mai|mai|toi nay|chieu nay|sang nay)";
  const playsIn = words.match(new RegExp(`^(?:(.+?) )?(?:danh|choi|thi dau|ra san) (?:${when} )?(?:tran (?:nao|so may|may|so nao)|voi ai|cap voi ai|gap ai|nhung tran nao|may tran)(?: ${when})?$`))
    ?? words.match(new RegExp(`^(?:${when} )?(?:(?:cac|nhung|[1-9]) )?tran (?:dau )?cua ([a-z]+(?: [a-z]+){0,3}?)(?: ${when})?(?: (?:la )?(?:(?:nhung |cac )?tran )?(?:may|nao|so may|so nao|gi))(?: ${when})?$`))
    // A bare «4 trận của a» with «ngày mai» (taken off as the period) or a count in front.
    ?? words.match(new RegExp(`^(?:${when} )?(?:(?:cac|nhung|[1-9]) )${ahead ? "?" : ""}tran (?:dau )?cua ([a-z]+(?: [a-z]+){0,3}?)(?: ${when})?$`))
    // «4 trận của a»: the closing «a» was read as the polite «ạ» and taken off, and the period took «của» with it.
    ?? (/\btran (?:dau )?cua (?:a|e|c)(?: (?:vay|the|nhe|nha|nhi))?[\s?.!]*$/.test(normalized)
      ? words.match(new RegExp(`^(?:${when} )?(?:cac |nhung |[1-9] )?tran(?: dau)?(?: cua)?()$`)) : null);
  if (playsIn && (!period || ahead) && !/\b(?:the|nhu|khong|chua|thang|thua|hoa|bao|nhieu|sao|ai|co|da|duoc|roi|keo|ti|ty|so|diem|ket|qua)\b/.test(playsIn[1] ?? "")) {
    const who = (playsIn[1] ?? "").replace(new RegExp(`^${when} | ${when}$`, "g"), "").replace(/^(?:anh|chi|ban|chu|bac|a|c) /, "");
    if (!/\b(?:ai|nguoi nao)\b/.test(who)) return { kind: "my_matches", ...read, ...(!who || isSelf(who) ? {} : { subject: who }) };
  }
  if (/\b(?:chua|chua tung|quen)\s+(?:phan hoi|diem danh|xac nhan)\b/.test(words) && /\b(?:ai|nhung nguoi nao|danh sach)\b/.test(words)) {
    return { kind: "pending", ...read };
  }
  if (/^(?:(?:nhung )?ai (?:da )?(?:diem danh|xac nhan co mat|co mat)|danh sach co mat)(?: (?:tuan nay|buoi nay))?$/.test(words)) {
    return { kind: "attending", ...read };
  }
  if (/^(?:the le|luat(?: choi)?|(?:cho (?:minh|toi) )?xem the le)$/.test(words)) return { kind: "rules", question, addressed };
  // «Lịch thi đấu tuần này», «hiển thị lịch đấu nào», «các trận hôm nay»: the matches (or the day, before the schedule).
  if (new RegExp(`^(?:(?:${SHOW}|hien thi|hien|show|gui|cho xem|xem lai|check) )?(?:lich(?: thi dau| dau| choi| tran)?|(?:cac|danh sach|nhung) tran(?: dau)?|doi hinh|cap dau)(?: (?:tuan nay|buoi nay|hom nay|ngay mai|mai|nay|cua clb|${FULL}))*(?: (?:nao|${HOW}|the|vay|di|nhe|em|bot|voi))*$`).test(words)) {
    return { kind: "week_schedule", ...read };
  }
  if (/^(?:(?:tuan nay )?(?:choi|danh|thi dau) (?:ngay nao|khi nao)(?: tuan nay)?|tuan nay khi nao (?:choi|danh|thi dau))$/.test(words)) {
    return { kind: "date", ...read };
  }
  // "Biết anh là ai không": a question about the sender, whatever word they use for themselves (anh, chị, tao…).
  if (/^(?:(?:toi|minh|em|tao|to|tui) la ai|(?:(?:bot|ban|may|em|chu|anh|chi) )?(?:co )?(?:biet|nho|nhan ra|doan) (?:duoc )?(?:toi|minh|em|tui|anh|chi|tao|to|bac|chu|co) la ai(?: (?:khong|chua|day|the|vay|nao))*)$/.test(words)) return { kind: "member_identity", question, addressed };
  if (/^(?:(?:anh|ban|bot|chu|may) la ai)\b/.test(words)) return { kind: "identity", question, addressed };
  const followupName = words.match(/^(?:the |vay )?con (?:anh |chi |ban |em )?([a-z]+(?: [a-z]+){0,3})(?: thi sao)?$/)?.[1]?.replace(/ thi sao$/, "");
  if (followupName && !/\b(?:ai|sao|gi|chua|bao|nhieu|nao|tran|tuan|thang|ngay|hong|khong)\b/.test(followupName)) {
    return { kind: "followup_subject", ...read, subject: followupName };
  }
  if (period && parseZaloReadIntent(words) === "attendance_count") return { kind: "attendance_count", ...read };
  if (period && parseZaloReadIntent(words) === "date") return { kind: "date", ...read };
  return { kind: "question", ...read };
}

/** «Nhớ @Trần Văn S là Sơn»: a Zalo name and the member it belongs to, as written; null for anything else.
 * @param {string} text @returns {{ zaloName: string, member: string } | null} */
export function taughtZaloName(text) {
  const said = text.normalize("NFC").replace(/\[@Bot[^\]]*\]|@Bot Anh Em IT(?=$|[\s,.?!:])/gi, " ").replace(/\s+/g, " ").trim();
  const match = said.match(/^(?:(?:bot|hãy|em|ơi)[ ,]+)*(?:ghi )?nhớ(?: giúp(?: (?:tôi|mình|anh|em))?)?(?: (?:là|rằng))?:? (?:zalo |nick |tên zalo )?[@«"]?(.{2,60}?)[»"]? (?:chính )?là (?:anh |chị |bạn |em |thành viên )?([\p{L}]+(?: [\p{L}]+){0,3}?)(?: (?:nhé|nha|đấy|đó|nhá))*[.!]?$/iu);
  if (!match || /^(?:tôi|mình|anh|em|chị|bạn|tao|tớ|tui|bot|nó|đây|kia)$/i.test(match[1])) return null;
  return { zaloName: match[1].trim(), member: match[2] };
}

/** «Mình là Sơn», «anh tên là Hải nhé»: the name someone says is theirs, in plain form; null for anything else (a question too).
 * @param {string} text @returns {string | null} */
export function selfIntroduction(text) {
  if (text.includes("?")) return null;
  const words = normalizeZaloText(text.replace(/\[@[^\]]+\]|@Bot Anh Em IT(?=$|[\s,.?!:])/gi, " ")).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const name = words.match(/^(?:(?:chao|hi|hello|bot|oi|em|uh|u|a|da) )*?(?:toi|minh|em|anh|chi|tao|tui|to|t|day)(?: (?:day|chinh))? (?:la|ten la|ten) ([a-z]+(?: [a-z]+){0,3}?)(?: (?:day|nhe|nha|ne|ma|do|bot|em|trong clb|trong app))*$/)?.[1];
  return name && !/^(?:ai|gi|nguoi|thanh vien|admin)\b/.test(name) ? name : null;
}

// «Đánh sân nào», «chơi ở đâu», «địa chỉ sân», «xin link map»: where the coming session is played. Not the court's cost, a
// past session's court, or how to change it in the app.
function asksVenue(words, period) {
  if (period && !((period.unit === "week" || period.unit === "day") && period.offset >= 0)) return false;
  if (/\b(?:tran [0-9]+|tien|gia|phi|bao nhieu|may gio|nut|lam sao|cach|sua|them|nhap|thay|app|truoc|hom qua)\b/.test(words)) return false;
  return /\bsan (?:nao|o dau|dau|o cho nao|cho nao|gi|ten gi|ten la gi|so (?:may|nao|bao nhieu|gi))\b/.test(words)
    || /^(?:(?:tuan nay|hom nay|buoi nay|thu 7 nay) )?(?:danh|choi|ra) (?:o )?san (?:so )?(?:may|nao|bao nhieu)\b/.test(words)
    || /\b(?:danh|choi|thi dau|tap) (?:cau |cau long )?(?:o )?(?:dau|cho nao)\b/.test(words)
    || /\b(?:dia chi|link|map|maps|ban do|vi tri|ten|duong (?:den|toi|ra|di)|chi duong (?:den|toi|ra)?) ?(?:(?:google|map|maps|cua|cai|den|toi|ra) )*san\b/.test(words)
    || /^(?:(?:cho |gui |xin |bot |minh |toi |em |anh )*)(?:dia chi|(?:link |google )*maps?|chi duong|vi tri|ban do)(?: (?:voi|nhe|nha|di|a))*$/.test(words)
    || /^(?:co )?doi san (?:khong|ko|k|chua|a|ha|roi a)$/.test(words);
}

export function parseZaloReadIntent(question) {
  const words = normalizeQuestion(question).replace(/[^a-z0-9]+/g, " ").trim();
  if (/\b(?:tuan truoc|tuan sau|thang truoc|thang sau|nam ngoai)\b/.test(words)) return "unknown";
  if (/\b(?:bao nhieu|may nguoi|so nguoi)\b/.test(words)
    && /\b(?:diem danh|co mat|bao vang|chua phan hoi)\b/.test(words)) return "attendance_count";
  if (/\b(?:bxh|bang xep hang)\b/.test(words) && /\b(?:hien tai|hom nay|thang nay|bay gio)\b/.test(words)
    && !/\b(?:elo|level|hang [0-9]+|hang nhi|hom qua|thang [0-9]+)\b/.test(words)) return "ranking";
  if (/\b(?:choi|thi dau|danh)\b/.test(words) && /\b(?:ngay nao|hom nao|thu may)\b/.test(words)
    && !/\b(?:tran [0-9]+|may gio|san nao)\b/.test(words)) return "date";
  if (/\b(?:the le|luat choi|cach tinh elo|tinh elo (?:the nao|nhu the nao))\b/.test(words)) return "rules";
  if (/\b(?:link|duong dan)\b/.test(words) && /\b(?:app|ung dung|trang web)\b/.test(words)) return "app_link";
  return "unknown";
}

// Only these fixed labels may leave the app. Matches, names and message text stay local.
const groupFeatures = [
  ["title", /\b(?:vo dich|quan quan|len ngoi|gianh cup|am cup)\b/],
  ["prediction", /\b(?:du doan|du bao|ung vien|kha nang|co hoi|de len ngoi|sang cua|sang gia|xac suat|trien vong)\b/],
  ["ranking", /\b(?:bxh|bang xep hang|cuoc dua|dung dau|dan dau|dan bang|top)\b/],
  ["attendance", /\b(?:diem danh|phan hoi|co mat|bao vang|vang mat|tham gia|xac nhan)\b/],
  ["session", /\b(?:choi|danh|cau long|thi dau|lich|buoi|ra san)\b/],
  ["rules", /\b(?:the le|luat|quy dinh|cach tinh elo)\b/],
  ["app", /\b(?:app|ung dung|trang web|website)\b/],
  ["link", /\b(?:link|duong dan|dia chi web|vao app|mo app)\b/],
  ["count", /\b(?:bao nhieu|may nguoi|tong so|so luong|dem)\b/],
  ["list", /\b(?:ai|nhung ai|danh sach|ten|nhung nguoi nao|con nhung ai)\b/],
  ["pending", /\b(?:chua|con thieu|dang doi|con lai)\b/],
  ["attending", /\b(?:da|co mat|tham gia)\b/],
  ["absent", /\b(?:bao vang|vang mat|khong tham gia)\b/],
  ["day", /\b(?:ngay nao|hom nao|thu may|khi nao)\b/],
  ["current", /\b(?:nay|hien tai|bay gio|hom nay|tuan nay|thang nay)\b/],
];

export function groupQuestionFeatures(question) {
  const words = normalizeQuestion(question).replace(/[^a-z0-9]+/g, " ").trim();
  if (/\b(?:tuan truoc|tuan sau|thang truoc|thang sau|nam ngoai|nam sau|hom qua|ngay mai|tran [0-9]+|thang [0-9]+|level|lich su|may gio|san nao|o dau|nhap diem|sua diem|xoa)\b/.test(words)) return [];
  const features = groupFeatures.filter(([, pattern]) => pattern.test(words)).map(([label]) => label);
  return features.length >= 2 ? features : [];
}

export function groupModelIntent(output, features) {
  const intent = output.trim().toLowerCase();
  if (intent === "title_race" && features.includes("title") && features.includes("prediction")) return intent;
  if (intent === "ranking" && features.includes("ranking")) return intent;
  if (intent === "attendance_count" && features.includes("attendance") && features.includes("count")) return intent;
  if (intent === "pending" && features.includes("attendance") && features.includes("pending") && features.includes("list")) return intent;
  if (intent === "attending" && features.includes("attendance") && features.includes("attending") && features.includes("list")
    && !features.includes("pending") && !features.includes("absent")) return intent;
  if (intent === "date" && features.includes("session") && features.includes("day")) return intent;
  if (intent === "rules" && features.includes("rules")) return intent;
  if (intent === "app_link" && features.includes("app") && features.includes("link")) return intent;
  return "unknown";
}

/** The items whose name is `wanted`: the exact name, or else the one person called by that given name ("Quý" for "Nguyễn Văn Quý"). */
export function pickByName(items, wanted, nameOf = (item) => item.name) {
  const key = normalizeZaloText(wanted ?? "");
  if (!key) return [];
  const exact = items.filter((item) => nameOf(item) && normalizeZaloText(nameOf(item)) === key);
  if (exact.length) return exact;
  const given = items.filter((item) => nameOf(item) && normalizeZaloText(nameOf(item)).endsWith(` ${key}`));
  return given.length === 1 ? given : [];
}
