// Words from the IT trade that the club's AI texts no longer use (lib/ai-voice.ts): finds the stored texts written in
// the old voice, so lib/ai-restyle.ts can write them again in plain words. The club's own name ("Anh Em IT") is fine.
const JARGON = /(^|[^\p{L}])(code|coder|coding|bug|bugs|deploy|debug|server|deadline|commit|merge|sprint|hotfix|release|update|data|online|offline|crash|reboot|restart|compile|refactor|fix|patch|log|cache|api|runtime|stack|loop|dev|mã nguồn|lập trình|thuật toán|phần mềm|hệ thống|source|mode)(?=$|[^\p{L}])/iu;

/** True when the text still talks shop (code, bug, deploy…). */
export function hasJargon(text) {
  return JARGON.test(String(text || "").replace(/anh em it/giu, ""));
}
