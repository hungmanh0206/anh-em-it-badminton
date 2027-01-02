"use client";

import { createContext, type CSSProperties, type Dispatch, type ReactNode, type Ref, type SetStateAction, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { backdropDismissProps, Presence } from "@/app/ui/modal";
import { LevelRing } from "@/app/ui/level-ring";
import { PageHero } from "@/app/ui/page-hero";
import { RevealText, useCollapse } from "@/app/ui/reveal-text";
import { loadZaloStatus, ZaloLinkDialog, ZaloMark, ZaloStatusPill, type ZaloStatus } from "@/app/ui/zalo-link-dialog";
import { cardArtImage, roundAvatarImage } from "@/app/ui/avatar-image";
import { useCollapsingTopbar } from "@/app/ui/use-collapsing-topbar";
import { useModalScrollLock } from "@/app/ui/use-modal-scroll-lock";
import { SessionCalendar } from "@/app/ui/session-calendar";
import { onAppResume, reloadOnRejoin } from "@/app/ui/live";
import { SessionCancelDialog, SessionCancelledCopy, SessionChangeButton, SessionMoveModal, SessionMovedPill, useSessionChanges } from "@/app/ui/session-change";
import { AiReview, MonthSummaryCard, SESSION_REVIEW_LABELS, SessionPreviewCard } from "@/app/ui/ai-review";
import { MonthRace } from "@/app/ui/forecast";
import { WeekCard } from "@/app/ui/week-card";
import { ClubNews } from "@/app/ui/club-news";
import { refreshNews } from "@/app/ui/news-store";
import { useVenues, VenueCard, VenueLine, VenueModal, type SessionVenue } from "@/app/ui/venue";
import { useSlidingIndicator } from "@/app/ui/use-sliding-indicator";
import { unlockFireworkSound } from "@/app/ui/firework-sound";
import { DRAW_SPIN_MS, DrawWheel } from "@/app/ui/draw-wheel";
import { GlassSelect } from "@/app/ui/glass-select";
import type { StatsMember, StatsPayload } from "@/app/ui/stats-screens";
import { ThemeToggle } from "@/app/ui/theme-toggle";
import { Toast, useToast } from "@/app/ui/toast";
import { setRememberLogin, supabase } from "@/lib/supabase";
import { LoginRestoring, LoginScreen } from "./ui/login-screen";
import { addDaysKey, DEFAULT_SESSION_TIME, homeSessionDateKey, isCheckinWindowOpenForDate, isSessionCancelled, lastSessionDateKeyOfMonth, moveChoicesFor, moveTimesOn, movedSessionChangeOn, openMoveDaysFor, normalizeSessionDateKey, SESSION_MOVED_STATE, SESSION_RETIMED_STATE, sessionDayLabel, sessionTimeFor, targetSessionDateKey, scoreGraceSessionDateKey, sessionDatesOfMonth, sessionStateForDate, sessionWeekdayLabel, sessionWeekInMonth } from "@/lib/session-dates";
import { findScheduleScenario, scheduleParticipants, scheduleScenarios, slotLevel, type ParticipantCount, type ScheduleMatch, type ScheduleScenario } from "@/lib/schedule-scenarios";
import { drawSlotsForLevel, isDrawSlotValid, LEVEL_RULES_FROM, LEVEL_TWO_FIRST_SLOT, levelTwoFirstSlotFor } from "@/lib/draw-reassign";
import { ELO_LEVEL_ONE_SIZE, ELO_SCALE } from "@/lib/elo/constants";
import { MEMBER_PASSWORD_MIN, usernameFromName } from "@/lib/member-username";
import { isScoreText, mergeSavedScores, SCORE_FORMAT_ERROR, scoreEntryError } from "@/lib/score-input";

// Screens and pieces not needed for the first screen load on their own, so the app opens sooner; they are fetched in
// the background once the app is idle (preloadLaterScreens), so opening them later is still instant.
const loadPhotoGallery = () => import("@/app/photo-gallery");
const loadStatsScreens = () => import("@/app/ui/stats-screens");
const loadAskClub = () => import("@/app/ui/ask-club");
const loadChampionCelebration = () => import("@/app/ui/champion-celebration");
const loadBadges = () => import("@/app/ui/badges");
const PhotoGallery = dynamic(() => loadPhotoGallery().then((m) => m.PhotoGallery), { ssr: false });
const StatsScreen = dynamic(() => loadStatsScreens().then((m) => m.StatsScreen), { ssr: false });
const MemberStatsPage = dynamic(() => loadStatsScreens().then((m) => m.MemberStatsPage), { ssr: false });
const AskClub = dynamic(() => loadAskClub().then((m) => m.AskClub), { ssr: false });
const ChampionCelebration = dynamic(() => loadChampionCelebration().then((m) => m.ChampionCelebration), { ssr: false });
const BadgeBoard = dynamic(() => loadBadges().then((m) => m.BadgeBoard), { ssr: false });
const preloadLaterScreens = () => {
  const run = () => { void Promise.all([loadAskClub(), loadStatsScreens(), loadBadges(), loadPhotoGallery(), loadChampionCelebration()]).catch(() => {}); };
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 1200);
};

type MemberRole = "admin" | "sub-admin" | "member";
// level: the member's Level in the session the home screen shows (fixed when that session was created; it drives the
// draw and the schedule). liveLevel: the Level right now from ELO, for pages about the club (rules, library, members).
type Member = { name: string; initials: string; level: 1 | 2; liveLevel?: 1 | 2; color: string; present: boolean; username: string; password: string; role?: MemberRole; responded?: boolean };
const liveLevelOf = (member: Member) => member.liveLevel ?? member.level;
type RankingRow = { username?: string; name: string; initials: string; level: number; points: number; pointsWon: number; pointsLost: number; pointDiff: number; matches: number; color: string; placeholder?: boolean };
type EloRankingRow = { memberId: string; username: string; name: string; initials: string; level: number; eloRating: number; rank: number; matches: number; color: string };
type EloStatus = { source: "database" | "calculated" | "unavailable"; processedMatches: number; message: string };
type MonthCloseStatus = { monthKey: string; monthLabel: string; nextMonthKey: string; nextMonthLabel: string; finalSessionCompleted: boolean; closed: boolean; eligible: boolean; currentRows: number; message: string };
type HistorySession = { id: string; date: string; matches: number; attendees: number };
type SupabaseProfile = { id?: string; username?: string | null; full_name?: string | null; level?: number | string | null; role?: MemberRole | string | null; description?: string | null; is_active?: boolean | null };
type MonthlyResultRow = { month?: string | null; total_points: number; points_for: number; points_against: number; point_diff: number; matches_played: number; level_next_month: number | null; created_at?: string | null; profiles: SupabaseProfile | SupabaseProfile[] | null };
type HistoryMatchSummary = { count?: number | null; team_a?: string[] | null; team_b?: string[] | null };
type HistorySessionRow = { id: string; session_date: string; matches?: HistoryMatchSummary[] | null; attendances?: { count?: number; choice?: string | null }[] | null };
type MatchRow = { match_no: number; team_a: string[]; team_b: string[]; score_a: number; score_b: number };
type SavedMatchRow = { match_no: number; score_a: number | null; score_b: number | null };
type ProfileRow = { id: string; full_name: string };
type RankingCachePayload = {
  rankingRows: RankingRow[];
  currentRankingRows: RankingRow[];
  liveRankingRows: RankingRow[];
  previousRankingRows: RankingRow[];
  championRankingRows: RankingRow[];
  championRankingLabel: string;
  storedAt: number;
};
// One of a member's most recent matches, as computed by /api/app-data (newest first).
type FormResult = { result: "W" | "L"; date: string; score: string };
type FormByUsername = Record<string, FormResult[]>;
// Places each member has moved since the week before, by username (positive = up), from /api/app-data.
type RankMoves = Record<string, number>;
// One month in the Hall of Fame, as sent by /api/app-data: its label and top three (newest month first).
type HallOfFameEntry = { month: string; label: string; rows: RankingRow[] };
type AppDataCachePayload = RankingCachePayload & {
  latestRankingMonth?: string;
  rankingMonths?: string[];
  hallOfFame?: HallOfFameEntry[];
  cardArt?: Record<string, string | null>;
  eloRows: EloRankingRow[];
  eloStatus: EloStatus | null;
  formByUsername?: FormByUsername;
  rankingFormByUsername?: FormByUsername;
  rankMoves?: RankMoves;
  eloMoves?: RankMoves;
  historySessions: HistorySession[];
  monthCloseStatus: MonthCloseStatus | null;
};
type Screen = "home" | "members" | "rules" | "schedules" | "ranking" | "elo" | "stats" | "hall" | "history" | "photos" | "member" | "memberEdit" | "memberAdd";
type SessionStatus = "draft" | "checked_in" | "drawn" | "scheduled" | "completed";
type AttendanceRow = { choice: "pending" | "attending" | "absent"; drawn_number: number | null; level_at_time?: "1" | "2" | number | string | null; profiles: SupabaseProfile | SupabaseProfile[] | null };
type HomeSessionPayload = { inactive?: boolean; sessionId?: string | null; sessionDate?: string; status?: SessionStatus; attendances?: AttendanceRow[]; needsReset?: boolean; drawsReassigned?: boolean; scheduleCleared?: boolean; error?: string };
type AppIconName = "home" | "members" | "schedule" | "ranking" | "history" | "rules" | "trophy" | "crown" | "check" | "success" | "error" | "target" | "pencil" | "save" | "logout" | "clipboard" | "gift" | "confirm" | "photos" | "ai";
function AppIcon({ name, className = "" }: { name: AppIconName; className?: string }) {
  return <span className={`app-icon app-icon-${name}${className ? ` ${className}` : ""}`} aria-hidden="true" />;
}
const subAdminRoleMarker = "[aemit-role:sub-admin]";
const effectiveRole = (role?: string | null, description?: string | null): MemberRole => {
  if (role === "admin") return "admin";
  if (role === "sub-admin" || String(description || "").includes(subAdminRoleMarker)) return "sub-admin";
  return "member";
};
const memberRoleLabel = (role?: MemberRole | string | null) => role === "admin" ? "Quản trị viên" : role === "sub-admin" ? "Sub-admin" : "Thành viên";
const isScoreManagerRole = (role?: MemberRole | string | null) => role === "admin" || role === "sub-admin";
const matchCountFromHistoryRows = (matches: HistoryMatchSummary[] | null | undefined) => {
  const rows = matches || [];
  if (rows.length === 1 && typeof rows[0].count === "number" && !rows[0].team_a && !rows[0].team_b) return rows[0].count || 0;
  return rows.length;
};
const attendeeCountFromMatches = (matches: HistoryMatchSummary[] | null | undefined) => {
  const memberIds = new Set<string>();
  (matches || []).forEach((match) => {
    [...(match.team_a || []), ...(match.team_b || [])].forEach((memberId) => {
      if (memberId) memberIds.add(memberId);
    });
  });
  return memberIds.size;
};
const attendeeCountFromAttendances = (attendances: HistorySessionRow["attendances"]) => {
  const rows = attendances || [];
  return rows.some((row) => typeof row.choice === "string")
    ? rows.filter((row) => row.choice === "attending").length
    : rows[0]?.count || 0;
};
// Five sections; a section with several pages shows them as tabs under the page title.
const navGroups: { key: string; label: string; icon: AppIconName; screens: { screen: Screen; label: string }[] }[] = [
  { key: "home", label: "Trang chủ", icon: "home", screens: [{ screen: "home", label: "Trang chủ" }] },
  { key: "matches", label: "Thi đấu", icon: "schedule", screens: [{ screen: "schedules", label: "Lịch thi đấu" }, { screen: "history", label: "Kết quả & lịch sử" }] },
  { key: "standings", label: "Xếp hạng", icon: "ranking", screens: [{ screen: "ranking", label: "Bảng XH" }, { screen: "elo", label: "ELO" }, { screen: "stats", label: "Thống kê" }, { screen: "hall", label: "Bảng vàng" }] },
  { key: "library", label: "Thư viện", icon: "photos", screens: [{ screen: "photos", label: "Kho ảnh" }, { screen: "rules", label: "Thể lệ" }] },
  { key: "members", label: "Thành viên", icon: "members", screens: [{ screen: "members", label: "Thành viên" }] },
];
const screenTitles: Record<Screen, string> = {
  home: "Trang chủ",
  members: "Quản lý thành viên",
  rules: "Thể lệ",
  schedules: "Lịch thi đấu",
  ranking: "Bảng xếp hạng",
  elo: "ELO",
  stats: "Thống kê",
  member: "Thành viên",
  hall: "Bảng vàng thành tích",
  history: "Lịch sử thi đấu",
  photos: "Kho ảnh",
  memberEdit: "Sửa thành viên",
  memberAdd: "Thêm thành viên",
};
const screenKeys = Object.keys(screenTitles) as Screen[];
// The month filter lists every month from here on; May and June 2026 stay hidden as before.
const firstRankingMonth = new Date(2026, 6, 1);
// Browser storage that never throws: with site data blocked (some private modes, strict settings) reading
// window.localStorage itself throws, which would blank the whole app. Values then live in memory for the visit.
const safeStorage = (kind: "localStorage" | "sessionStorage") => {
  const memory = new Map<string, string>();
  const real = () => { try { return typeof window === "undefined" ? null : window[kind]; } catch { return null; } };
  return {
    getItem: (key: string) => { try { return real()?.getItem(key) ?? memory.get(key) ?? null; } catch { return memory.get(key) ?? null; } },
    setItem: (key: string, value: string) => { memory.set(key, value); try { real()?.setItem(key, value); } catch {} },
    removeItem: (key: string) => { memory.delete(key); try { real()?.removeItem(key); } catch {} },
  };
};
const localStorage = safeStorage("localStorage");
const sessionStorage = safeStorage("sessionStorage");
const homeTabStorageKey = "aemit-home-tab";
const isScreenKey = (value: string | null | undefined): value is Screen => Boolean(value && screenKeys.includes(value as Screen));
const screenFromLocation = () => {
  if (typeof window === "undefined") return "home";
  const hashScreen = window.location.hash.replace(/^#\/?/, "");
  if (isScreenKey(hashScreen)) return hashScreen;
  const savedScreen = localStorage.getItem("aemit-current-screen");
  return isScreenKey(savedScreen) ? savedScreen : "home";
};
// The date of the session the home screen shows; its draw numbers and schedule follow that date's rules.
// Outside it (the schedule library) the current rules apply.
const SessionRulesContext = createContext<string | undefined>(undefined);
const useLevelTwoFirstSlot = () => levelTwoFirstSlotFor(useContext(SessionRulesContext));
const drawSlotRangeLabel = (level: 1 | 2, level1Count: number, level2Count: number, participantCount: number, sessionDate?: string) => {
  const slots = drawSlotsForLevel(level, level1Count, level2Count, participantCount, sessionDate);
  if (!slots.length) return "chưa có số";
  return slots.length === 1 ? `số ${slots[0]}` : `số ${slots[0]}–${slots[slots.length - 1]}`;
};
const drawNumberClass = (slot: number, participantCount: number, levelTwoFirstSlot: number) => participantCount === 5 ? "level-open" : `level-${slotLevel(slot, levelTwoFirstSlot)}`;
const localDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const monthStartFromKey = (key: string) => {
  const [year, month] = key.split("-").map(Number);
  return new Date(year, (month || 1) - 1, 1);
};
const monthLabel = (date: Date) => `Tháng ${date.getMonth() + 1}, ${date.getFullYear()}`;
const monthDateFromLabel = (label: string) => {
  const match = label.match(/Tháng (\d+), (\d+)/);
  return match ? new Date(Number(match[2]), Number(match[1]) - 1, 1) : null;
};
const nextMonthStartDate = (date: Date) => new Date(date.getFullYear(), date.getMonth() + 1, 1);
const shortDateLabel = (date: Date) => date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
const sessionTitle = (date: Date) => `Buổi ${sessionWeekInMonth(date)} - ${sessionWeekdayLabel(date)} ngày ${shortDateLabel(date)}`;
function homeSession(now: Date) { const date = new Date(`${homeSessionDateKey(now)}T00:00:00`); return { date, state: sessionStateForDate(now) }; }
function monthlyProgress(now: Date) { const sessions = sessionDatesOfMonth(now); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()); return { total: sessions.length, completed: sessions.filter((date) => date < today).length }; }
const recentMonthStarts = (start: Date, count: number) => Array.from({ length: count }, (_, index) => new Date(start.getFullYear(), start.getMonth() - index, 1));
const sortMonthlyResultRows = (rows: MonthlyResultRow[]) => [...rows].sort((a, b) =>
  b.total_points - a.total_points ||
  b.point_diff - a.point_diff ||
  b.points_for - a.points_for ||
  a.matches_played - b.matches_played ||
  String(a.created_at || "").localeCompare(String(b.created_at || ""))
);
const rankingSort = (a: RankingRow, b: RankingRow) =>
  b.points - a.points ||
  b.pointDiff - a.pointDiff ||
  b.pointsWon - a.pointsWon ||
  a.matches - b.matches ||
  a.name.localeCompare(b.name, "vi");
const rankingCacheTtlMs = 5 * 60 * 1000;
// Cached club data shows at once and is then refreshed from the server, so it may be days old: a member who opens the
// app once a week still sees last week's screens straight away instead of empty ones.
const instantCacheTtlMs = 14 * 24 * 60 * 60 * 1000;
// The signed-in member's profile, so a reopened app shows them at once while the profile is read again.
type ProfileCache = { profile: SupabaseProfile; storedAt?: number };
const profileCacheKey = (username: string) => `aemit-profile-cache-v1:${username}`;
// Thống kê's data (/api/stats), shown at once while a fresh copy loads.
const statsCacheKey = "aemit-stats-cache-v1";
const homeSessionCacheTtlMs = 6 * 60 * 60 * 1000;
const homeSessionCacheKey = (sessionKey: string) => `aemit-home-session-cache-v2:${sessionKey}`;
type TimedCachePayload = { storedAt?: number };
type CachedHomeSessionPayload = HomeSessionPayload & { storedAt: number };
const readBrowserCache = <T extends TimedCachePayload>(key: string, maxAgeMs: number): T | null => {
  if (typeof window === "undefined") return null;
  for (const storage of [sessionStorage, localStorage]) {
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as T;
      if (!parsed.storedAt || Date.now() - parsed.storedAt > maxAgeMs) continue;
      return parsed;
    } catch {
      storage.removeItem(key);
    }
  }
  return null;
};
const writeBrowserCache = <T extends TimedCachePayload>(key: string, payload: T) => {
  if (typeof window === "undefined") return;
  const nextPayload = { ...payload, storedAt: payload.storedAt ?? Date.now() };
  for (const storage of [sessionStorage, localStorage]) {
    try {
      storage.setItem(key, JSON.stringify(nextPayload));
    } catch {
      // Storage can be unavailable in private browsing; fresh network data still works.
    }
  }
};
const removeBrowserCache = (key: string) => {
  if (typeof window === "undefined") return;
  for (const storage of [sessionStorage, localStorage]) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage cleanup errors.
    }
  }
};
const ENABLE_TEST_FLOW = process.env.NEXT_PUBLIC_ENABLE_TEST_FLOW === "true";
// realtime-js hands back a channel of the same name while it is still leaving, and subscribing to that does nothing,
// so every subscription gets a name of its own.
let liveChannelSeq = 0;
const liveChannelName = (base: string) => `${base}-${++liveChannelSeq}`;
const NETWORK_LOGIN_ERROR = "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.";
const isNetworkAuthError = (error: { status?: number; name?: string; message?: string }) =>
  error.name === "AuthRetryableFetchError" || error.status === 0 || /fetch|network/i.test(error.message || "");
const TEMP_RESET_HOME_ATTENDANCE_FOR_TEST = false;
const initialMembers: Member[] = [
  { name: "Mạnh", initials: "M", level: 1, color: "#6846e8", present: false, username: "manh", password: "123456", role: "admin", responded: false },
  { name: "Hùng", initials: "H", level: 1, color: "#e56a4d", present: false, username: "hung", password: "123456", responded: false },
  { name: "Quý", initials: "Q", level: 1, color: "#2b9fd6", present: false, username: "quy", password: "123456", responded: false },
  { name: "Thành", initials: "T", level: 1, color: "#e3a63c", present: false, username: "thanh", password: "123456", responded: false },
  { name: "Đạt", initials: "Đ", level: 2, color: "#e05591", present: false, username: "dat", password: "123456", responded: false },
  { name: "Nam", initials: "N", level: 2, color: "#4175e8", present: false, username: "nam", password: "123456", responded: false },
  { name: "Đức Anh", initials: "ĐA", level: 2, color: "#2f9c9f", present: false, username: "ducanh", password: "123456", responded: false },
  { name: "Sơn", initials: "S", level: 2, color: "#d9484f", present: false, username: "son", password: "123456", responded: false },
  { name: "Hải", initials: "H", level: 2, color: "#ef8b3d", present: false, username: "hai", password: "123456" },
  { name: "Phú", initials: "P", level: 2, color: "#3f9c59", present: false, username: "phu", password: "123456", responded: false },
];

const memberPalette = ["#6846e8", "#e56a4d", "#2b9fd6", "#e3a63c", "#e05591", "#4175e8", "#2f9c9f", "#d9484f", "#ef8b3d", "#3f9c59"];
const memberInitials = (name: string) => name.trim().split(/\s+/).map((part) => part[0] ?? "").join("").slice(0, 2).toUpperCase() || "?";
const memberColorFor = (username: string) => memberPalette[[...username].reduce((sum, char) => sum + char.charCodeAt(0), 0) % memberPalette.length];
// The member list is built from active profiles: the founding ten keep their colours,
// members added later get a palette colour.
const memberFromProfile = (profile: SupabaseProfile, base?: Member): Member => {
  const username = String(profile.username || base?.username || "");
  const known = base ?? initialMembers.find((member) => member.username === username);
  const name = profile.full_name || known?.name || username;
  return {
    name,
    initials: known?.initials ?? memberInitials(name),
    level: Number(profile.level ?? known?.level ?? 2) === 1 ? 1 : 2,
    color: known?.color ?? memberColorFor(username),
    present: known?.present ?? false,
    username,
    password: known?.password ?? "",
    role: effectiveRole(profile.role, profile.description),
    responded: known?.responded ?? false,
  };
};
const memberOrderIndex = (username: string) => {
  const index = initialMembers.findIndex((member) => member.username === username);
  return index === -1 ? initialMembers.length : index;
};
const sortMembers = (members: Member[]) => [...members].sort((a, b) => memberOrderIndex(a.username) - memberOrderIndex(b.username) || a.name.localeCompare(b.name, "vi"));
const avatarUsername = (username?: string | null) => String(username || "").trim().toLowerCase();
// profiles.avatar_url by username (Cloudinary); a member without one shows a blank avatar.
const memberAvatars = new Map<string, string>();
const memberAvatarsCacheKey = "aemit-member-avatars";
const membersViewKey = "aemit-members-view";
type MemberAvatarsCache = { avatars: [string, string][]; storedAt?: number };
const avatarImageUrl = (username?: string | null) => memberAvatars.get(avatarUsername(username)) ?? null;
const hasAvatarArt = (username?: string | null) => Boolean(avatarImageUrl(username));
// A member's celebration picture sits beside their avatar on Cloudinary (member-avatars/card-<username>). One changed
// from "Sửa thành viên" comes from /api/app-data (null once removed); the first members' pictures follow from the
// avatar's address. Delivered resized and in a modern format; a member without one keeps the plain avatar.
const memberCardArt = new Map<string, string | null>();
const cardArtUrl = (username?: string | null) => {
  const changed = memberCardArt.get(avatarUsername(username));
  if (changed !== undefined) return changed;
  const match = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)v\d+\/((?:[^/]+\/)*)avatar-([^/]+)\.png$/.exec(avatarImageUrl(username) ?? "");
  return match ? `${match[1]}c_limit,h_900,f_auto,q_auto/${match[2]}card-${match[3]}.png` : null;
};
const avatarStyle = (person: { color?: string | null; username?: string | null }) => {
  const url = avatarImageUrl(person.username);
  return {
    "--avatar-color": person.color || "#6846e8",
    "--avatar-image": url ? `url("${url}")` : "none",
  } as CSSProperties;
};
const avatarClassName = (baseClassName: string, person: { username?: string | null }) => `${baseClassName}${hasAvatarArt(person.username) ? " avatar-art" : ""}`;

export default function Home() {
  const [screen, setScreen] = useState<Screen>(screenFromLocation);
  // The page the current browser history entry shows; null until the first entry is written.
  const historyScreenRef = useRef<Screen | null>(null);
  const [rankingMonth, setRankingMonth] = useState(() => {
    const initialNow = new Date();
    return monthLabel(ENABLE_TEST_FLOW ? homeSession(initialNow).date : initialNow);
  });
  const [step, setStep] = useState(0);
  // Which way the last step change went, so the stepper and the content can animate in that direction.
  const [shownStep, setShownStep] = useState(0);
  const [stepDirection, setStepDirection] = useState<"forward" | "back" | null>(null);
  if (step !== shownStep) {
    setShownStep(step);
    setStepDirection(step > shownStep ? "forward" : "back");
  }
  const [members, setMembers] = useState(initialMembers);
  const [drawn, setDrawn] = useState<Record<string, number>>({});
  const [scores, setScores] = useState<Record<number, [string, string]>>({});
  const savedMatchRows = useRef<Set<number>>(new Set());
  const editingScoreRows = useRef<Set<number>>(new Set());
  const [confirmedMatches, setConfirmedMatches] = useState<Record<number, boolean>>({});
  const [activeUser, setActiveUser] = useState<Member | null>(null);
  useEffect(() => { activeUserRef.current = activeUser; }, [activeUser]);
  const [showCheckin, setShowCheckin] = useState(false);
  const [checkinPopupMode, setCheckinPopupMode] = useState<"auto" | "manual" | null>(null);
  const [dismissedCheckinPromptKey, setDismissedCheckinPromptKey] = useState<string | null>(null);
  const [loginError, setLoginError] = useState("");
  const quietSignOutRef = useRef(false);
  const activeUserRef = useRef<Member | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [spinTarget, setSpinTarget] = useState<number | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>("draft");
  const [rankingRows, setRankingRows] = useState<RankingRow[]>([]);
  const [currentRankingRows, setCurrentRankingRows] = useState<RankingRow[]>([]);
  const [liveRankingRows, setLiveRankingRows] = useState<RankingRow[]>([]);
  const [previousRankingRows, setPreviousRankingRows] = useState<RankingRow[]>([]);
  const [championRankingRows, setChampionRankingRows] = useState<RankingRow[]>([]);
  const [hallOfFame, setHallOfFame] = useState<HallOfFameEntry[]>([]);
  const [, setAvatarRevision] = useState(0);
  const [celebrating, setCelebrating] = useState(false);
  const closeCelebration = useCallback(() => setCelebrating(false), []);
  const [eloRows, setEloRows] = useState<EloRankingRow[]>([]);
  const [eloStatus, setEloStatus] = useState<EloStatus | null>(null);
  const [formByUsername, setFormByUsername] = useState<FormByUsername>({});
  const [rankingFormByUsername, setRankingFormByUsername] = useState<FormByUsername>({});
  const [rankMoves, setRankMoves] = useState<RankMoves>({});
  const [eloMoves, setEloMoves] = useState<RankMoves>({});
  const [championRankingLabel, setChampionRankingLabel] = useState(() => {
    const initialDate = new Date();
    return monthLabel(new Date(initialDate.getFullYear(), initialDate.getMonth() - 1, 1));
  });
  const [historySessions, setHistorySessions] = useState<HistorySession[]>([]);
  const [calendarOpen, setCalendarOpen] = useState(false);
  // Home has two tabs: the session (check-in, draw, schedule) and the club's news (this week, the title race).
  const [homeTab, setHomeTab] = useState<"session" | "news">(() =>
    localStorage.getItem(homeTabStorageKey) === "news" ? "news" : "session"
  );
  // The tab's pill glides at once; the newly chosen tab's content is drawn right after, so the glide is not held up.
  const shownHomeTab = useDeferredValue(homeTab);
  const homeTabsRef = useSlidingIndicator<HTMLDivElement>(homeTab);
  const closeCalendar = useCallback(() => setCalendarOpen(false), []);
  // Xếp hạng › Thống kê and the member pages: loaded from /api/stats while one of them is open, reloaded live.
  const [statsData, setStatsData] = useState<StatsPayload | null>(null);
  const [statsError, setStatsError] = useState("");
  const [statsTick, setStatsTick] = useState(0);
  const [statsMember, setStatsMember] = useState<string | null>(() => localStorage.getItem("aemit-stats-member"));
  const [memberBack, setMemberBack] = useState<Screen>("members");
  const [confirmation, setConfirmation] = useState<{ title: string; message: string; action: () => void | Promise<void> } | null>(null);
  const [attendanceChangeNotice, setAttendanceChangeNotice] = useState<string | null>(null);
  const [showProfileCard, setShowProfileCard] = useState(false);
  const topbarCollapsed = useCollapsingTopbar(screen);
  useModalScrollLock();
  const navRef = useSlidingIndicator<HTMLElement>(screen);
  const tabsRef = useSlidingIndicator<HTMLDivElement>(screen);
  const [authRestoring, setAuthRestoring] = useState(Boolean(supabase));
  const [now, setNow] = useState(() => new Date());
  const [attendanceSynced, setAttendanceSynced] = useState(!supabase);
  const [rankingRefreshTick, setRankingRefreshTick] = useState(0);
  // The live-update counters the club data was last loaded for (null before the first load).
  const appDataTicksRef = useRef<string | null>(null);
  const [historyRefreshTick, setHistoryRefreshTick] = useState(0);
  const [monthCloseStatus, setMonthCloseStatus] = useState<MonthCloseStatus | null>(null);
  const [latestDataMonthKey, setLatestDataMonthKey] = useState<string | null>(null);
  const [rankingMonthKeys, setRankingMonthKeys] = useState<string[]>([]);
  // Once a score of the home session is saved, attendance is fixed: changing it would redo the draw and the schedule
  // and drop the scores, which the server refuses (api/checkin). The check-in step locks to match.
  const attendanceLocked = Object.values(confirmedMatches).some(Boolean);
  const [monthCloseNotice, setMonthCloseNotice] = useState("");
  const [closingMonth, setClosingMonth] = useState(false);
  const currentDateLabel = now.toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).toUpperCase();
  const activeUsername = activeUser?.username;
  // A member's small avatar for the Điểm tin cards (members who left show no avatar).
  const newsAvatar = (username: string) => { const person = members.find((member) => member.username === username); return person ? <span className={avatarClassName("avatar small", person)} style={avatarStyle(person)}>{person.initials}</span> : null; };
  const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const currentMonthKey = localDateKey(currentMonthStart);
  const currentMonthLabel = monthLabel(currentMonthStart);
  // Moved / cancelled sessions, live: every session date below reads them, so they must be known first.
  const sessionChangeState = useSessionChanges(Boolean(activeUser));
  const session = homeSession(now);
  const sessionMonthStart = new Date(session.date.getFullYear(), session.date.getMonth(), 1);
  const sessionMonthKey = localDateKey(sessionMonthStart);
  const sessionMonthLabel = monthLabel(sessionMonthStart);
  const previousMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  // The month picker runs to the newest of: this month, the home session's month, and the newest month with a ranking
  // (the month a close has just opened, before the calendar reaches it).
  const latestDataMonthStart = latestDataMonthKey ? monthStartFromKey(latestDataMonthKey) : null;
  const latestRankingMonth = [sessionMonthStart, latestDataMonthStart].reduce<Date>((latest, date) => (date && date > latest ? date : latest), currentMonthStart);
  const rankingMonthCount = (latestRankingMonth.getFullYear() - firstRankingMonth.getFullYear()) * 12 + latestRankingMonth.getMonth() - firstRankingMonth.getMonth() + 1;
  const rankingMonthOptions = recentMonthStarts(latestRankingMonth, rankingMonthCount).map(monthLabel);
  const previousMonthKey = localDateKey(previousMonthStart);
  const isLiveCheckinWindow = isCheckinWindowOpenForDate(now);
  const isCheckinTestMode = ENABLE_TEST_FLOW && !isLiveCheckinWindow;
  const isCheckinWindowOpen = ENABLE_TEST_FLOW || isLiveCheckinWindow;
  // Check-in closes after the session day, but the session itself stays loaded through the next day for score fixes.
  const shouldLoadHomeSession = ENABLE_TEST_FLOW || isLiveCheckinWindow || Boolean(scoreGraceSessionDateKey(now));
  const sessionDateKey = localDateKey(session.date);
  const venues = useVenues(sessionDateKey, Boolean(activeUser));
  const [venueOpen, setVenueOpen] = useState(false);
  const [sessionMoveOpen, setSessionMoveOpen] = useState(false);
  const [sessionCancelOpen, setSessionCancelOpen] = useState(false);
  const { toast: pageToast, showToast: showPageToast, dismissToast: dismissPageToast } = useToast(5000);
  // The session's day and time, and the change that put it there (a moved session) or took it away (cancelled).
  const sessionTime = sessionTimeFor(sessionDateKey);
  const sessionMove = movedSessionChangeOn(sessionDateKey);
  const sessionOriginalKey = sessionMove?.originalDate ?? sessionDateKey;
  const sessionCancelled = isSessionCancelled(sessionDateKey);
  // Kept on its Saturday, at another time.
  const sessionRetimed = sessionMove?.originalDate === sessionDateKey;
  // A moved session asks again, even someone who closed the question before the move.
  const currentCheckinPromptKey = `${activeUsername || "guest"}:${sessionId || ""}:${sessionDateKey}`;
  const signedInMember = activeUsername ? members.find((member) => member.username === activeUsername) : null;
  const signedInMemberPresent = Boolean(signedInMember?.present);
  const calendarProgress = monthlyProgress(now);
  const completedSessionsThisMonth = historySessions.filter((historySession) => {
    const date = new Date(`${historySession.date}T00:00:00`);
    return date.getFullYear() === currentMonthStart.getFullYear() && date.getMonth() === currentMonthStart.getMonth();
  }).length;
  const progress = {
    ...calendarProgress,
    completed: supabase ? Math.min(calendarProgress.total, completedSessionsThisMonth) : calendarProgress.completed,
  };
  const present = members.filter((m) => m.present);
  const notAttending = members.filter((m) => m.responded && !m.present);
  const level1PresentCount = present.filter((m) => m.level === 1).length;
  const level2PresentCount = present.length - level1PresentCount;
  const validDrawn = Object.fromEntries(present.flatMap((member) => {
    const slot = drawn[member.name];
    return typeof slot === "number" && isDrawSlotValid(member.level, slot, level1PresentCount, level2PresentCount, present.length, sessionDateKey) ? [[member.name, slot]] : [];
  })) as Record<string, number>;
  const currentScheduleScenario = findScheduleScenario(present.length, level1PresentCount, sessionDateKey);
  const canSchedule = present.length >= 5 && Boolean(currentScheduleScenario);
  const allAttendanceDone = members.every((m) => m.responded);
  const allDrawn = present.length > 0 && present.every((member) => typeof validDrawn[member.name] === "number");
  const drawOpen = ["checked_in", "drawn", "scheduled", "completed"].includes(sessionStatus);
  const scheduleOpen = ["scheduled", "completed"].includes(sessionStatus);
  const steps = ["Điểm danh", "Chọn số", "Lịch thi đấu"];
  // Whether the workflow tab `next` can be opened right now (mirrors the checks in goStep). Chọn số opens only after
  // "Xác nhận điểm danh & mở chọn số" (status checked_in or later) and Lịch thi đấu only after "Tạo lịch thi đấu"
  // (status scheduled or completed), for admins as for everyone else; finishing the check-in alone opens neither.
  const canGoStep = (next: number) => {
    if (next === 0) return true;
    const isManager = isScoreManagerRole(activeUser?.role);
    if (!isManager && !signedInMemberPresent) return false;
    if (next > step && !isManager) return next === 1 ? drawOpen : next === 2 ? scheduleOpen && Boolean(currentScheduleScenario) : false;
    if (next > step + 1) return false;
    if (next === 1 && !drawOpen) return false;
    if (next === 2 && (!scheduleOpen || !currentScheduleScenario || !allDrawn)) return false;
    return true;
  };
  const goStep = (next: number) => {
    if (next === 0) {
      setLoginError("");
      setStep(0);
      return;
    }
    if (!isScoreManagerRole(activeUser?.role) && !signedInMemberPresent) {
      setStep(0);
      return setLoginError("Bạn cần cập nhật điểm danh sang tham gia trước khi vào chọn số, lịch thi đấu hoặc xem kết quả buổi này.");
    }
    if (next > step && !isScoreManagerRole(activeUser?.role)) {
      if (next === 1 && drawOpen) return setStep(1);
      if (next === 2 && scheduleOpen && currentScheduleScenario) return setStep(2);
      return;
    }
    if (next > step + 1 || (next === 1 && !drawOpen) || (next === 2 && (!scheduleOpen || !currentScheduleScenario || !allDrawn))) return;
    setStep(next);
  };
  const closeCheckinPopup = () => {
    setShowCheckin(false);
    setCheckinPopupMode(null);
  };
  const dismissCheckinPopupToAttendance = () => {
    setDismissedCheckinPromptKey(currentCheckinPromptKey);
    closeCheckinPopup();
    setScreen("home");
    setStep(0);
  };
  const applyHomeSessionPayload = useCallback((payload: HomeSessionPayload) => {
    if (payload.sessionId) setSessionId(payload.sessionId);
    if (payload.status) setSessionStatus(payload.status);
    const attendanceRows = payload.attendances || [];
    const nextDrawn: Record<string, number> = {};
    // Every active member has an attendance row for the session, so the rows define the member list.
    setMembers((previous) => {
      const rows = attendanceRows.flatMap((attendance) => {
        const profile = Array.isArray(attendance.profiles) ? attendance.profiles[0] : attendance.profiles;
        return profile?.username ? [{ attendance, profile }] : [];
      });
      if (!rows.length) return previous.map((member) => ({ ...member, present: false, responded: false }));
      return sortMembers(rows.map(({ attendance, profile }) => {
        const base = previous.find((member) => member.username === profile.username);
        const member = memberFromProfile({ ...profile, level: attendance.level_at_time ?? profile.level }, base);
        if (attendance.choice === "attending" && typeof attendance.drawn_number === "number") nextDrawn[member.name] = attendance.drawn_number;
        return { ...member, liveLevel: Number(profile.level) === 1 ? 1 as const : 2 as const, present: attendance.choice === "attending", responded: attendance.choice !== "pending" };
      }));
    });
    setDrawn(nextDrawn);
  }, []);

  // Signs out this device only (other devices stay signed in) and shows why, without the "session expired" notice.
  const endSession = (message = "") => {
    quietSignOutRef.current = true;
    void supabase?.auth.signOut({ scope: "local" });
    setScreen("home");
    setActiveUser(null);
    setLoginError(message);
  };
  const signIn = async (username: string, password: string) => {
    const normalized = username.trim().toLowerCase();
    if (!normalized || !password) return setLoginError("Nhập tên đăng nhập và mật khẩu.");
    if (supabase) {
      let error: { status?: number; name?: string; message?: string } | null = null;
      try {
        ({ error } = await supabase.auth.signInWithPassword({ email: `${normalized}@anhemit.club`, password }));
      } catch {
        return setLoginError(NETWORK_LOGIN_ERROR);
      }
      if (error) return setLoginError(isNetworkAuthError(error) ? NETWORK_LOGIN_ERROR : "Tên đăng nhập hoặc mật khẩu chưa đúng.");
      // Every sign-in starts at home, whatever page the last session was on.
      setScreen("home");
      const localUser = members.find((m) => m.username === normalized);
      if (localUser) {
        setActiveUser(localUser);
        setLoginError("");
        closeCheckinPopup();
      }
      const { data: profile, error: profileError } = await supabase.from("profiles").select("full_name, username, level, role, description").eq("username", normalized).single();
      if (profile) {
        writeBrowserCache<ProfileCache>(profileCacheKey(normalized), { profile });
        setActiveUser(memberFromProfile(profile, localUser)); setLoginError(""); closeCheckinPopup(); return;
      }
      // Only active profiles can be read: no row means the account was removed.
      if (profileError?.code === "PGRST116") return endSession("Tài khoản này đã ngừng hoạt động. Liên hệ Admin nếu cần mở lại.");
      if (localUser) return;
      return endSession("Không tải được hồ sơ. Kiểm tra mạng rồi thử lại.");
    }
    const user = members.find((m) => m.username === normalized && m.password === password);
    if (!user) return setLoginError("Tên đăng nhập hoặc mật khẩu chưa đúng.");
    setActiveUser(user); setLoginError(""); closeCheckinPopup();
  };
  const checkInSelf = async (attending: boolean) => {
    if (!activeUser) return;
    if (supabase) {
      try {
        const { data: { session: authSession } } = await supabase.auth.getSession();
        if (!authSession?.access_token) return setLoginError("Bạn cần đăng nhập lại để lưu điểm danh.");
        const response = await fetch("/api/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${authSession.access_token}` },
          body: JSON.stringify({ sessionId, attending }),
        });
        const payload = await response.json().catch(() => ({ error: "Không thể lưu điểm danh." })) as HomeSessionPayload;
        if (!response.ok) return setLoginError(payload.error || "Không thể lưu điểm danh.");
        writeBrowserCache(homeSessionCacheKey(sessionDateKey), { ...payload, storedAt: Date.now() });
        applyHomeSessionPayload(payload);
        if (payload.needsReset) {
          setDrawn({});
          setScores({});
          setConfirmedMatches({});
          setRankingRefreshTick((tick) => tick + 1);
          setAttendanceChangeNotice("Điểm danh đã thay đổi nên buổi này cần xác nhận lại trước khi chọn số.");
        } else if (payload.scheduleCleared || payload.drawsReassigned) {
          if (payload.scheduleCleared) {
            setScores({});
            setConfirmedMatches({});
            setRankingRefreshTick((tick) => tick + 1);
          }
          setAttendanceChangeNotice(payload.scheduleCleared
            ? "Điểm danh đã thay đổi nên lịch/kết quả cũ đã được làm mới, số đã bốc được random lại tự động."
            : "Điểm danh đã thay đổi nên các số đã bốc được random lại tự động. Người chưa có số tiếp tục chọn số.");
        }
        setActiveUser({ ...activeUser, present: attending, responded: true });
        closeCheckinPopup();
        setScreen("home");
        if (attending) {
          setDismissedCheckinPromptKey(null);
          const nextStatus = payload.status || sessionStatus;
          if (["checked_in", "drawn", "scheduled", "completed"].includes(nextStatus)) setStep(1);
          else setStep(0);
        } else {
          setDismissedCheckinPromptKey(currentCheckinPromptKey);
          setStep(0);
        }
      } catch (error) {
        setLoginError(error instanceof Error ? error.message : "Không thể lưu điểm danh.");
      }
      return;
    }
    const updated = members.map((m) => m.username === activeUser.username ? { ...m, present: attending, responded: true } : m);
    if (!supabase) localStorage.setItem("aemit-attendance", JSON.stringify(updated));
    setMembers(updated);
    setActiveUser({ ...activeUser, present: attending, responded: true });
    closeCheckinPopup();
    setScreen("home");
    if (attending) {
      setDismissedCheckinPromptKey(null);
      if (drawOpen) setStep(1);
    } else {
      setDismissedCheckinPromptKey(currentCheckinPromptKey);
      setStep(0);
    }
  };
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    const restoreSession = async () => {
      try {
        const { data: { session: savedSession } } = await client.auth.getSession();
        const username = savedSession?.user.email?.split("@")[0];
        if (username) {
          const localUser = initialMembers.find((member) => member.username === username);
          const cachedProfile = readBrowserCache<ProfileCache>(profileCacheKey(username), instantCacheTtlMs)?.profile;
          if (cachedProfile || localUser) {
            setActiveUser(cachedProfile ? memberFromProfile(cachedProfile, localUser) : localUser!);
            setAuthRestoring(false);
          }
          const { data: profile, error: profileError } = await client.from("profiles").select("full_name, username, level, role, description").eq("username", username).single();
          if (profile) {
            setActiveUser(memberFromProfile(profile, localUser));
            writeBrowserCache<ProfileCache>(profileCacheKey(username), { profile });
          } else if (profileError?.code === "PGRST116") {
            removeBrowserCache(profileCacheKey(username));
            endSession("Tài khoản này đã ngừng hoạt động. Liên hệ Admin nếu cần mở lại.");
          }
        }
      } catch {
        // Offline on reload: the sign-in screen (or the founding member fallback) shows instead of an endless spinner.
      } finally {
        setAuthRestoring(false);
      }
    };
    void restoreSession();
    // A session that ends on its own (refresh token expired or revoked) takes the user back to sign-in with a reason,
    // instead of leaving them "signed in" with every action failing.
    const { data: { subscription } } = client.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_OUT") return;
      if (!quietSignOutRef.current && activeUserRef.current) setLoginError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
      quietSignOutRef.current = false;
      setScreen("home");
      setActiveUser(null);
    });
    return () => subscription.unsubscribe();
  }, []);
  // Điểm tin's data is fetched in the background as soon as the app opens and again whenever the results move, so the
  // tab shows at once (app/ui/news-store.ts keeps the last copy on the device as well).
  const newsRefreshKey = activeUsername ? [historySessions.map((item) => `${item.id}:${item.matches}`).join("|"), liveRankingRows.map((row) => `${row.username ?? row.name}:${row.points}:${row.matches}`).join("|"), eloRows.map((row) => `${row.username}:${Math.round(row.eloRating)}`).join("|")].join("#") : "";
  const newsLoadedRef = useRef(false);
  useEffect(() => {
    if (!activeUsername) { newsLoadedRef.current = false; return; }
    const first = !newsLoadedRef.current;
    newsLoadedRef.current = true;
    // The first copy goes as soon as the app is idle; later ones wait a moment so a burst of updates becomes one request.
    const timer = window.setTimeout(() => { void refreshNews(); }, first ? 300 : 800);
    return () => window.clearTimeout(timer);
  }, [activeUsername, newsRefreshKey]);
  // Signed in: the screens that load on their own are fetched in the background while the app sits idle.
  useEffect(() => { if (activeUsername) preloadLaterScreens(); }, [activeUsername]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  // Each page is a browser history entry (#ranking, #elo …), so Back and Forward move between the pages the user
  // opened. The first page replaces the entry the app loaded on; every later change of page pushes a new one,
  // except a change that came from Back/Forward itself (historyScreenRef already holds it).
  useEffect(() => {
    localStorage.setItem("aemit-current-screen", screen);
    const url = `${window.location.pathname}${window.location.search}#${screen}`;
    if (historyScreenRef.current === null) window.history.replaceState({ screen }, "", url);
    else if (historyScreenRef.current !== screen) window.history.pushState({ screen, from: historyScreenRef.current }, "", url);
    historyScreenRef.current = screen;
  }, [screen]);
  useEffect(() => {
    const syncScreenFromHistory = () => {
      const hashScreen = window.location.hash.replace(/^#\/?/, "");
      const nextScreen: Screen = isScreenKey(hashScreen) ? hashScreen : "home";
      if (historyScreenRef.current === nextScreen) return;
      historyScreenRef.current = nextScreen;
      window.scrollTo({ top: 0, behavior: "instant" });
      setScreen(nextScreen);
    };
    // Back/Forward fire popstate; a hash typed into the address bar fires hashchange.
    window.addEventListener("popstate", syncScreenFromHistory);
    window.addEventListener("hashchange", syncScreenFromHistory);
    return () => {
      window.removeEventListener("popstate", syncScreenFromHistory);
      window.removeEventListener("hashchange", syncScreenFromHistory);
    };
  }, []);
  useEffect(() => {
    if (supabase) {
      localStorage.removeItem("aemit-attendance");
      localStorage.removeItem("aemit-drawn-slots");
      return;
    }
    if (TEMP_RESET_HOME_ATTENDANCE_FOR_TEST) {
      localStorage.removeItem("aemit-attendance-session");
      localStorage.removeItem("aemit-attendance");
      localStorage.removeItem("aemit-drawn-slots");
      window.queueMicrotask(() => {
        setMembers(initialMembers.map((member) => ({ ...member, present: false, responded: false })));
        setDrawn({});
        setStep(0);
      });
    } else {
      const saved = localStorage.getItem("aemit-attendance");
      if (saved) window.queueMicrotask(() => setMembers(JSON.parse(saved) as Member[]));
      // Local mode keeps the drawn numbers next to the attendance, so a reload or another tab shows them too.
      const savedDrawn = localStorage.getItem("aemit-drawn-slots");
      if (savedDrawn) window.queueMicrotask(() => setDrawn(JSON.parse(savedDrawn) as Record<string, number>));
    }
    const syncAttendance = (event: StorageEvent) => {
      if (event.key === "aemit-attendance" && event.newValue) setMembers(JSON.parse(event.newValue));
      if (event.key === "aemit-drawn-slots" && event.newValue) setDrawn(JSON.parse(event.newValue));
    };
    window.addEventListener("storage", syncAttendance);
    return () => window.removeEventListener("storage", syncAttendance);
  }, []);
  useEffect(() => {
    if (!supabase || !activeUsername) return;
    let cancelled = false;
    const showAvatars = (avatars: [string, string][]) => {
      memberAvatars.clear();
      avatars.forEach(([username, url]) => memberAvatars.set(username, url));
      setAvatarRevision((revision) => revision + 1);
    };
    // The last known list first, so avatars do not flash blank on every load.
    const cached = readBrowserCache<MemberAvatarsCache>(memberAvatarsCacheKey, instantCacheTtlMs);
    if (cached) window.queueMicrotask(() => { if (!cancelled) showAvatars(cached.avatars); });
    void supabase.from("profiles").select("username, avatar_url").not("avatar_url", "is", null).then(({ data }) => {
      if (cancelled || !data) return;
      const avatars = data.map((profile): [string, string] => [avatarUsername(profile.username), profile.avatar_url]);
      showAvatars(avatars);
      writeBrowserCache<MemberAvatarsCache>(memberAvatarsCacheKey, { avatars });
    });
    return () => { cancelled = true; };
  }, [activeUsername]);
  useEffect(() => {
    if (!supabase || !activeUsername) return;
    const client = supabase;
    let cancelled = false;
    const cacheKey = homeSessionCacheKey(sessionDateKey);
    const applyPendingProfiles = (profiles: SupabaseProfile[]) => {
      setMembers((previous) => {
        const active = profiles.filter((profile) => profile.username);
        if (!active.length) return previous.map((member) => ({ ...member, present: false, responded: false }));
        return sortMembers(active.map((profile) => ({ ...memberFromProfile(profile, previous.find((member) => member.username === profile.username)), present: false, responded: false })));
      });
    };
    const resetHomeWorkflow = async () => {
      const { data: profiles } = await client.from("profiles").select("id, username, full_name, level, role, description").eq("is_active", true).order("full_name");
      if (cancelled) return;
      applyPendingProfiles((profiles || []) as SupabaseProfile[]);
      setSessionId(null);
      setSessionStatus("draft");
      setDrawn({});
      setScores({});
      setConfirmedMatches({});
      setStep(0);
      setAttendanceSynced(true);
      removeBrowserCache(cacheKey);
      if (checkinPopupMode === "auto") closeCheckinPopup();
    };
    if (!shouldLoadHomeSession) {
      void resetHomeWorkflow();
      return () => { cancelled = true; };
    }
    const cachedHomeSession = readBrowserCache<CachedHomeSessionPayload>(cacheKey, homeSessionCacheTtlMs);
    if (cachedHomeSession?.sessionId && !cachedHomeSession.inactive) {
      applyHomeSessionPayload(cachedHomeSession);
      setAttendanceSynced(true);
    } else {
      setAttendanceSynced(false);
    }
    let attendanceRequest = 0;
    const loadLiveAttendance = async () => {
      const request = ++attendanceRequest;
      try {
        const { data: { session: authSession } } = await client.auth.getSession();
        const response = await fetch("/api/home-session", {
          headers: { ...(authSession?.access_token ? { Authorization: `Bearer ${authSession.access_token}` } : {}) },
        });
        const payload = await response.json().catch(() => ({ error: "Không thể tải phiên điểm danh." })) as HomeSessionPayload;
        // Several changes arrive together; only the answer to the newest request is applied.
        if (cancelled || request !== attendanceRequest) return;
        if (!response.ok) {
          setLoginError(payload.error || "Không thể tải phiên điểm danh.");
          return;
        }
        if (payload.inactive || !payload.sessionId) {
          removeBrowserCache(cacheKey);
          await resetHomeWorkflow();
          return;
        }
        writeBrowserCache(cacheKey, { ...payload, storedAt: Date.now() });
        applyHomeSessionPayload(payload);
      } catch {
        if (!cancelled && request === attendanceRequest) setLoginError("Không tải được điểm danh. Kiểm tra mạng rồi thử lại.");
      } finally {
        if (!cancelled) setAttendanceSynced(true);
      }
    };
    void loadLiveAttendance();
    const channel = client.channel(liveChannelName("club-attendance-live"))
      .on("postgres_changes", { event: "*", schema: "public", table: "attendances" }, loadLiveAttendance)
      .on("postgres_changes", { event: "*", schema: "public", table: "play_sessions" }, loadLiveAttendance)
      .subscribe(reloadOnRejoin(loadLiveAttendance));
    const stopResume = onAppResume(loadLiveAttendance);
    return () => { cancelled = true; stopResume(); void client.removeChannel(channel); };
  }, [activeUsername, applyHomeSessionPayload, checkinPopupMode, sessionDateKey, shouldLoadHomeSession]);
  useEffect(() => {
    if (!activeUsername) return;
    const syncedUser = members.find((member) => member.username === activeUsername);
    if (!syncedUser) return;
    setActiveUser((current) => {
      if (!current || current.username !== syncedUser.username) return current;
      if (current.name === syncedUser.name && current.level === syncedUser.level && current.role === syncedUser.role && current.present === syncedUser.present && current.responded === syncedUser.responded) return current;
      return { ...current, name: syncedUser.name, level: syncedUser.level, role: syncedUser.role, present: syncedUser.present, responded: syncedUser.responded };
    });
    if (!isCheckinWindowOpen) {
      if (checkinPopupMode === "auto") closeCheckinPopup();
      return;
    }
    if (supabase && !attendanceSynced) return;
    if (!syncedUser.responded) {
      if (dismissedCheckinPromptKey === currentCheckinPromptKey || attendanceLocked) return;
      setCheckinPopupMode("auto");
      setShowCheckin(true);
      return;
    }
    if (checkinPopupMode === "auto") closeCheckinPopup();
  }, [activeUsername, attendanceLocked, attendanceSynced, checkinPopupMode, currentCheckinPromptKey, dismissedCheckinPromptKey, isCheckinWindowOpen, members]);
  useEffect(() => {
    if (supabase || !sessionId || now.getDay() !== 3) return;
    const storedSessionId = localStorage.getItem("aemit-attendance-session");
    if (storedSessionId === sessionId) return;
    const resetMembers = members.map((member) => ({ ...member, present: false, responded: false }));
    localStorage.setItem("aemit-attendance-session", sessionId);
    localStorage.setItem("aemit-attendance", JSON.stringify(resetMembers));
    localStorage.removeItem("aemit-drawn-slots");
    window.queueMicrotask(() => {
      setMembers(resetMembers);
      setDrawn({});
      setStep(0);
    });
  }, [members, sessionId, now]);
  useEffect(() => {
    if (!supabase || !activeUsername) return;
    const client = supabase;
    const selectedMonthDate = monthDateFromLabel(rankingMonth) ?? new Date();
    const month = localDateKey(selectedMonthDate);
    const selectedNextMonthDate = nextMonthStartDate(selectedMonthDate);
    const selectedNextMonthKey = localDateKey(selectedNextMonthDate);
    const selectedFinalSaturdayKey = lastSessionDateKeyOfMonth(selectedMonthDate);
    const rankingCacheKey = `aemit-ranking-cache-v4:${month}:${currentMonthKey}:${sessionMonthKey}:${previousMonthKey}`;
    const appDataCacheKey = `aemit-app-data-cache-v4:${month}:${currentMonthKey}:${sessionMonthKey}:${previousMonthKey}`;
    const loadRanking = async () => {
      const useAggregatedAppData = true;
      const applyAppData = (payload: AppDataCachePayload) => {
        setRankingRows(payload.rankingRows);
        setCurrentRankingRows(payload.currentRankingRows);
        setLiveRankingRows(payload.liveRankingRows);
        setPreviousRankingRows(payload.previousRankingRows);
        setChampionRankingRows(payload.championRankingRows);
        setChampionRankingLabel(payload.championRankingLabel);
        setHallOfFame(payload.hallOfFame || []);
        memberCardArt.clear();
        Object.entries(payload.cardArt || {}).forEach(([username, url]) => memberCardArt.set(username, url));
        setEloRows(payload.eloRows || []);
        setEloStatus(payload.eloStatus || null);
        setFormByUsername(payload.formByUsername || {});
        setRankingFormByUsername(payload.rankingFormByUsername || payload.formByUsername || {});
        setRankMoves(payload.rankMoves || {});
        setEloMoves(payload.eloMoves || {});
        setHistorySessions(payload.historySessions);
        setMonthCloseStatus(payload.monthCloseStatus);
        if (payload.latestRankingMonth) setLatestDataMonthKey(payload.latestRankingMonth);
        if (payload.rankingMonths) setRankingMonthKeys(payload.rankingMonths);
      };
      if (useAggregatedAppData) {
        const cached = readBrowserCache<AppDataCachePayload>(appDataCacheKey, instantCacheTtlMs);
        if (cached) applyAppData(cached);
        // One score save sends several live updates; wait a moment so they become a single request. The first load
        // and a change of month go out at once.
        const liveTicks = `${rankingRefreshTick}:${historyRefreshTick}`;
        const fromLiveUpdate = appDataTicksRef.current !== null && appDataTicksRef.current !== liveTicks;
        appDataTicksRef.current = liveTicks;
        if (fromLiveUpdate) await new Promise((resolve) => window.setTimeout(resolve, 250));
        if (cancelled) return;
        try {
          const { data: { session: authSession } } = await client.auth.getSession();
          const params = new URLSearchParams({ month, currentMonth: currentMonthKey, sessionMonth: sessionMonthKey, previousMonth: previousMonthKey });
          const response = await fetch(`/api/app-data?${params.toString()}`, {
            headers: { ...(authSession?.access_token ? { Authorization: `Bearer ${authSession.access_token}` } : {}) },
            cache: "no-store",
          });
          const payload = await response.json().catch(() => ({ error: "Không thể tải dữ liệu CLB." })) as AppDataCachePayload & { error?: string };
          // A newer request (another month picked, another update) has replaced this one.
          if (cancelled) return;
          if (!response.ok) {
            setLoginError(payload.error || "Không thể tải dữ liệu CLB.");
            return;
          }
          const nextPayload = { ...payload, storedAt: Date.now() } satisfies AppDataCachePayload;
          setLoginError("");
          applyAppData(nextPayload);
          writeBrowserCache(appDataCacheKey, nextPayload);
        } catch {
          if (!cancelled) setLoginError("Không tải được dữ liệu CLB. Kiểm tra mạng rồi thử lại.");
        }
        return;
      }
      const rankingSelect = "month, total_points, points_for, points_against, point_diff, matches_played, level_next_month, created_at, profiles!monthly_results_member_id_fkey(id, username, full_name, level)";
      const championMonthDates = recentMonthStarts(monthStartFromKey(currentMonthKey), 12);
      const championMonthKeys = championMonthDates.map(localDateKey);
      const championFinalSessionKeys = championMonthDates.map((date) => lastSessionDateKeyOfMonth(date));
      const colorForIndex = (index: number) => ["#e7ad26", "#6ba9de", "#df8d2a", "#6846e8", "#e56a4d", "#2ba98b"][index % 6];
      const initialsFromName = (name: string) => name.split(" ").map((part: string) => part[0]).slice(-2).join("");
      const zeroRowsFromProfiles = (profiles: SupabaseProfile[]) => [...profiles]
        .sort((a, b) => String(a.full_name || "").localeCompare(String(b.full_name || ""), "vi"))
        .map((profile, index) => {
          const name = profile.full_name || "Thành viên";
          return { username: profile.username || name, name, initials: initialsFromName(name), level: Number(profile.level || 2), points: 0, pointsWon: 0, pointsLost: 0, pointDiff: 0, matches: 0, color: colorForIndex(index), placeholder: true };
        });
      const mapRows = (rows: MonthlyResultRow[]) => rows.map((row, index) => {
        const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
        const name = profile?.full_name || "Thành viên";
        return { username: profile?.username || name, name, initials: initialsFromName(name), level: Number(profile?.level || row.level_next_month || 2), points: row.total_points, pointsWon: row.points_for, pointsLost: row.points_against, pointDiff: row.point_diff, matches: row.matches_played, color: colorForIndex(index), placeholder: row.matches_played === 0 };
      });
      const buildRankingRows = (rows: MonthlyResultRow[], profiles: SupabaseProfile[]) => {
        if (!profiles.length) return mapRows(rows);
        const hasMatchData = rows.some((row) => row.matches_played > 0);
        if (!hasMatchData) return zeroRowsFromProfiles(profiles);
        const rowsByUsername = new Map(rows.flatMap((row) => {
          const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
          return profile?.username ? [[profile.username, row] as const] : [];
        }));
        const mergedRows = profiles.map((profile, index) => {
          const row = profile.username ? rowsByUsername.get(profile.username) : undefined;
          const name = profile.full_name || "Thành viên";
          if (!row) return { username: profile.username || name, name, initials: initialsFromName(name), level: Number(profile.level || 2), points: 0, pointsWon: 0, pointsLost: 0, pointDiff: 0, matches: 0, color: colorForIndex(index), placeholder: true };
          return { username: profile.username || name, name, initials: initialsFromName(name), level: Number(profile.level || row.level_next_month || 2), points: row.total_points, pointsWon: row.points_for, pointsLost: row.points_against, pointDiff: row.point_diff, matches: row.matches_played, color: colorForIndex(index), placeholder: row.matches_played === 0 };
        });
        return mergedRows.sort(rankingSort);
      };
      try {
        const cached = sessionStorage.getItem(rankingCacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as RankingCachePayload;
          if (Date.now() - parsed.storedAt < rankingCacheTtlMs) {
            setRankingRows(parsed.rankingRows);
            setCurrentRankingRows(parsed.currentRankingRows);
            setLiveRankingRows(parsed.liveRankingRows);
            setPreviousRankingRows(parsed.previousRankingRows);
            setChampionRankingRows(parsed.championRankingRows);
            setChampionRankingLabel(parsed.championRankingLabel);
          }
        }
      } catch {
        sessionStorage.removeItem(rankingCacheKey);
      }
      const requestedRankingMonths = [...new Set([month, currentMonthKey, sessionMonthKey, previousMonthKey, ...championMonthKeys])];
      const [{ data: allRankingData }, { data: championFinalSessions }, { data: activeProfiles }, { data: finalSession }, { count: nextMonthRows }] = await Promise.all([
        client.from("monthly_results").select(rankingSelect).in("month", requestedRankingMonths),
        client.from("play_sessions").select("session_date, status").in("session_date", championFinalSessionKeys),
        client.from("profiles").select("id, username, full_name, level").eq("is_active", true).order("full_name"),
        client.from("play_sessions").select("status").eq("session_date", selectedFinalSaturdayKey).maybeSingle(),
        client.from("monthly_results").select("id", { count: "exact", head: true }).eq("month", selectedNextMonthKey),
      ]);
      const rankingRowsByMonth = new Map<string, MonthlyResultRow[]>();
      ((allRankingData || []) as MonthlyResultRow[]).forEach((row) => {
        if (!row.month) return;
        const rows = rankingRowsByMonth.get(row.month) ?? [];
        rows.push(row);
        rankingRowsByMonth.set(row.month, rows);
      });
      const selectedRows = rankingRowsByMonth.get(month) ?? [];
      const activeProfileRows = (activeProfiles || []) as SupabaseProfile[];
      const currentRowsForCalendarMonth = rankingRowsByMonth.get(currentMonthKey) ?? [];
      const liveRowsForSessionMonth = rankingRowsByMonth.get(sessionMonthKey) ?? [];
      const nextRankingRows = buildRankingRows(selectedRows, activeProfileRows);
      const nextCurrentRankingRows = buildRankingRows(currentRowsForCalendarMonth, activeProfileRows);
      const nextLiveRankingRows = buildRankingRows(liveRowsForSessionMonth, activeProfileRows);
      const nextPreviousRankingRows = mapRows(sortMonthlyResultRows(rankingRowsByMonth.get(previousMonthKey) ?? []));
      setRankingRows(nextRankingRows);
      setCurrentRankingRows(nextCurrentRankingRows);
      setLiveRankingRows(nextLiveRankingRows);
      setPreviousRankingRows(nextPreviousRankingRows);
      const championRowsByMonth = rankingRowsByMonth;
      let nextChampionRankingRows: RankingRow[] = [];
      let nextChampionRankingLabel = monthLabel(monthStartFromKey(previousMonthKey));
      const completedFinalSessionDates = new Set(((championFinalSessions || []) as { session_date: string; status: string | null }[])
        .filter((sessionRow) => sessionRow.status === "completed")
        .map((sessionRow) => sessionRow.session_date));
      const latestChampionMonth = championMonthDates.find((date) => {
        const monthKey = localDateKey(date);
        const monthRows = championRowsByMonth.get(monthKey) ?? [];
        const hasRealRanking = monthRows.some((row) => row.matches_played > 0);
        const isPastMonth = monthKey < currentMonthKey;
        const finalSessionCompleted = completedFinalSessionDates.has(lastSessionDateKeyOfMonth(date));
        return hasRealRanking && (isPastMonth || finalSessionCompleted);
      });
      if (latestChampionMonth) {
        const championMonthKey = localDateKey(latestChampionMonth);
        nextChampionRankingRows = mapRows(sortMonthlyResultRows(championRowsByMonth.get(championMonthKey) ?? []));
        nextChampionRankingLabel = monthLabel(latestChampionMonth);
      }
      setChampionRankingRows(nextChampionRankingRows);
      setChampionRankingLabel(nextChampionRankingLabel);
      sessionStorage.setItem(rankingCacheKey, JSON.stringify({
        rankingRows: nextRankingRows,
        currentRankingRows: nextCurrentRankingRows,
        liveRankingRows: nextLiveRankingRows,
        previousRankingRows: nextPreviousRankingRows,
        championRankingRows: nextChampionRankingRows,
        championRankingLabel: nextChampionRankingLabel,
        storedAt: Date.now(),
      } satisfies RankingCachePayload));
      const currentRows = selectedRows.length;
      const finalSessionCompleted = finalSession?.status === "completed";
      const closed = Boolean(nextMonthRows && nextMonthRows > 0);
      setMonthCloseStatus({
        monthKey: month,
        monthLabel: monthLabel(selectedMonthDate),
        nextMonthKey: selectedNextMonthKey,
        nextMonthLabel: monthLabel(selectedNextMonthDate),
        finalSessionCompleted,
        closed,
        eligible: finalSessionCompleted && currentRows > 0 && !closed,
        currentRows,
        message: closed ? `Đã tạo BXH ${monthLabel(selectedNextMonthDate)}.` : !currentRows ? "Tháng này chưa có dữ liệu BXH để chốt." : !finalSessionCompleted ? "Buổi cuối tháng chưa hoàn tất nhập điểm." : "Sẵn sàng chốt BXH và tạo tháng mới.",
      });
    };
    let cancelled = false;
    void loadRanking();
    return () => { cancelled = true; };
  // sessionChangeState.version: the month's last session (for the champion) moves with a moved / cancelled session.
  }, [activeUsername, rankingMonth, currentMonthKey, previousMonthKey, sessionMonthKey, rankingRefreshTick, historyRefreshTick, sessionChangeState.version]);
  useEffect(() => {
    if (!supabase || !activeUsername) return;
    const client = supabase;
    const channel = client
      .channel(liveChannelName("club-ranking-live"))
      .on("postgres_changes", { event: "*", schema: "public", table: "monthly_results" }, () => {
        setRankingRefreshTick((tick) => tick + 1);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "elo_ratings" }, () => {
        setRankingRefreshTick((tick) => tick + 1);
      })
      .subscribe(reloadOnRejoin(() => setRankingRefreshTick((tick) => tick + 1)));
    const stopResume = onAppResume(() => setRankingRefreshTick((tick) => tick + 1));
    return () => { stopResume(); void client.removeChannel(channel); };
  }, [activeUsername]);
  const statsOpen = screen === "stats" || screen === "member";
  // Thống kê and the member pages show at once: the last copy is kept on the device, and a fresh one is fetched in the
  // background soon after the app opens and whenever the results move (newsRefreshKey), open or not; while one of the
  // pages is open, its own live updates (statsTick) refresh it too.
  useEffect(() => {
    if (!activeUsername) return;
    const cached = readBrowserCache<StatsPayload & { storedAt?: number }>(statsCacheKey, instantCacheTtlMs);
    if (cached) window.queueMicrotask(() => setStatsData((current) => current ?? cached));
  }, [activeUsername]);
  const statsLoadedRef = useRef(false);
  useEffect(() => {
    if (!supabase || !activeUsername) { statsLoadedRef.current = false; return; }
    const client = supabase;
    let cancelled = false;
    const load = async () => {
      try {
        const { data: { session: authSession } } = await client.auth.getSession();
        const response = await fetch("/api/stats", {
          headers: { ...(authSession?.access_token ? { Authorization: `Bearer ${authSession.access_token}` } : {}) },
          cache: "no-store",
        });
        const payload = await response.json().catch(() => ({ error: "Không tải được số liệu thống kê." })) as StatsPayload & { error?: string };
        if (cancelled) return;
        if (!response.ok) { setStatsError(payload.error || "Không tải được số liệu thống kê."); return; }
        setStatsError("");
        setStatsData(payload);
        writeBrowserCache(statsCacheKey, { ...payload, storedAt: Date.now() });
      } catch {
        if (!cancelled) setStatsError("Không tải được số liệu thống kê. Kiểm tra mạng rồi thử lại.");
      }
    };
    // The first copy goes shortly after the app opens (after Điểm tin's); later ones wait a moment so a burst of live
    // updates (one score save sends several) becomes a single request.
    const first = !statsLoadedRef.current;
    statsLoadedRef.current = true;
    const timer = window.setTimeout(() => void load(), first ? 900 : 600);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [activeUsername, statsTick, newsRefreshKey]);
  useEffect(() => {
    if (!supabase || !activeUsername || !statsOpen) return;
    const client = supabase;
    const reload = () => setStatsTick((tick) => tick + 1);
    const channel = client
      .channel(liveChannelName("club-stats-live"))
      .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, reload)
      .on("postgres_changes", { event: "*", schema: "public", table: "attendances" }, reload)
      .on("postgres_changes", { event: "*", schema: "public", table: "play_sessions" }, reload)
      // ELO is written after the match itself, so the match event alone can arrive before the new ELO is there.
      .on("postgres_changes", { event: "*", schema: "public", table: "elo_ratings" }, reload)
      .subscribe(reloadOnRejoin(reload));
    const stopResume = onAppResume(reload);
    return () => { stopResume(); void client.removeChannel(channel); };
  }, [activeUsername, statsOpen]);
  useEffect(() => {
    if (!attendanceChangeNotice) return;
    const timer = window.setTimeout(() => setAttendanceChangeNotice(null), 9_000);
    return () => window.clearTimeout(timer);
  }, [attendanceChangeNotice]);
  useEffect(() => {
    if (!supabase || !showProfileCard) return;
    const timer = window.setInterval(() => {
      setRankingRefreshTick((tick) => tick + 1);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [showProfileCard]);
  const closeRankingMonth = async () => {
    if (!supabase || !monthCloseStatus || closingMonth) return;
    if (!monthCloseStatus.eligible) {
      setMonthCloseNotice(monthCloseStatus.message);
      return;
    }
    setClosingMonth(true);
    setLoginError("");
    setMonthCloseNotice("");
    try {
      const { data: { session: authSession } } = await supabase.auth.getSession();
      const response = await fetch("/api/month-close", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(authSession?.access_token ? { Authorization: `Bearer ${authSession.access_token}` } : {}) },
        body: JSON.stringify({ month: monthCloseStatus.monthKey }),
      });
      const payload = await response.json().catch(() => ({ error: "Không thể chốt BXH tháng." })) as { error?: string; alreadyClosed?: boolean; nextMonth?: string; memberCount?: number; promotedCount?: number };
      if (!response.ok) {
        setMonthCloseNotice(payload.error || "Không thể chốt BXH tháng.");
        return;
      }
      setRankingRefreshTick((tick) => tick + 1);
      setMonthCloseNotice(payload.alreadyClosed ? `${monthCloseStatus.monthLabel} đã được chốt trước đó; BXH ${monthCloseStatus.nextMonthLabel} đã sẵn sàng.` : `Đã chốt ${monthCloseStatus.monthLabel} và tạo BXH ${monthCloseStatus.nextMonthLabel} cho ${payload.memberCount || "toàn bộ"} thành viên.`);
      setRankingMonth(monthCloseStatus.nextMonthLabel);
    } catch (error) {
      setMonthCloseNotice(error instanceof Error ? error.message : "Không thể chốt BXH tháng.");
    } finally {
      setClosingMonth(false);
    }
  };
  useEffect(() => {
    if (!supabase || !activeUsername) return;
    const historyLoadedByAppData = Boolean(activeUsername);
    if (historyLoadedByAppData) return;
    const client = supabase;
    const historyCacheKey = "aemit-history-cache-v3";
    const loadHistory = async () => {
      try {
        const cached = sessionStorage.getItem(historyCacheKey);
        if (cached) {
          const parsed = JSON.parse(cached) as { sessions: HistorySession[]; storedAt: number };
          if (Date.now() - parsed.storedAt < rankingCacheTtlMs) setHistorySessions(parsed.sessions);
        }
      } catch {
        sessionStorage.removeItem(historyCacheKey);
      }
      const { data } = await client.from("play_sessions").select("id, session_date, matches(match_no, team_a, team_b), attendances(choice)").eq("status", "completed").order("session_date", { ascending: false });
      if (!data) return;
      const nextSessions = (data as HistorySessionRow[]).map((session) => {
        const matchAttendees = attendeeCountFromMatches(session.matches);
        return {
          id: session.id,
          date: session.session_date,
          matches: matchCountFromHistoryRows(session.matches),
          attendees: matchAttendees || attendeeCountFromAttendances(session.attendances),
        };
      });
      setHistorySessions(nextSessions);
      sessionStorage.setItem(historyCacheKey, JSON.stringify({ sessions: nextSessions, storedAt: Date.now() }));
    };
    void loadHistory();
  }, [activeUsername, historyRefreshTick]);
  useEffect(() => {
    if (!supabase || !activeUsername) return;
    const client = supabase;
    const refreshHistory = () => setHistoryRefreshTick((tick) => tick + 1);
    const channel = client
      .channel(liveChannelName("club-history-live"))
      .on("postgres_changes", { event: "*", schema: "public", table: "play_sessions" }, refreshHistory)
      .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, refreshHistory)
      .subscribe(reloadOnRejoin(refreshHistory));
    const stopResume = onAppResume(refreshHistory);
    return () => { stopResume(); void client.removeChannel(channel); };
  }, [activeUsername]);
  useEffect(() => {
    setScores({});
    setConfirmedMatches({});
    savedMatchRows.current = new Set();
    if (!supabase || !sessionId) return;
    const client = supabase;
    let cancelled = false;
    const loadSavedMatches = async () => {
      const { data } = await client.from("matches").select("match_no, score_a, score_b").eq("session_id", sessionId).order("match_no");
      if (cancelled) return;
      const rows = (data || []) as SavedMatchRow[];
      const nextScores: Record<number, [string, string]> = {};
      const nextConfirmed: Record<number, boolean> = {};
      rows.forEach((match) => {
        if (typeof match.score_a === "number" && typeof match.score_b === "number") {
          nextScores[match.match_no - 1] = [String(match.score_a), String(match.score_b)];
          nextConfirmed[match.match_no - 1] = true;
        }
      });
      // Boxes still being typed in stay, including a saved match being edited; a row that was saved
      // before and is gone now was deleted.
      const previouslySaved = savedMatchRows.current;
      savedMatchRows.current = new Set(Object.keys(nextScores).map(Number));
      setScores((current) => mergeSavedScores(current, nextScores, previouslySaved, editingScoreRows.current));
      setConfirmedMatches(nextConfirmed);
    };
    void loadSavedMatches();
    const channel = client.channel(liveChannelName("club-match-results")).on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `session_id=eq.${sessionId}` }, loadSavedMatches).subscribe(reloadOnRejoin(loadSavedMatches));
    const stopResume = onAppResume(loadSavedMatches);
    return () => { cancelled = true; stopResume(); void client.removeChannel(channel); };
  }, [sessionId]);
  const drawSelf = async () => {
    if (!activeUser || spinning) return;
    const self = members.find((member) => member.username === activeUser.username) ?? activeUser;
    if (!self.present) return setLoginError("Bạn cần điểm danh tham gia trước khi chọn số.");
    if (validDrawn[self.name]) return;
    setLoginError("");
    setSpinTarget(null);
    setSpinning(true);
    const applySelectedSlot = (selected: number) => {
      setDrawn((previous) => {
        const next = { ...previous, [self.name]: selected };
        if (!supabase) localStorage.setItem("aemit-drawn-slots", JSON.stringify(next));
        return next;
      });
    };
    const revealAfterSpin = (selected: number, autoAssigned = false) => {
      if (autoAssigned) {
        applySelectedSlot(selected);
        setSpinning(false);
        setSpinTarget(null);
        return;
      }
      setSpinTarget(selected);
      window.setTimeout(() => {
        applySelectedSlot(selected);
        setSpinning(false);
        setSpinTarget(null);
      }, DRAW_SPIN_MS);
    };
    try {
      if (supabase && sessionId) {
        const { data: { session: authSession } } = await supabase.auth.getSession();
        const response = await fetch("/api/draw-slot", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(authSession?.access_token ? { Authorization: `Bearer ${authSession.access_token}` } : {}) },
          body: JSON.stringify({ sessionId }),
        });
        const payload = await response.json().catch(() => ({ error: "Không thể chọn số lúc này." })) as { drawnNumber?: number; error?: string; autoAssigned?: boolean };
        if (!response.ok || typeof payload.drawnNumber !== "number") throw new Error(payload.error || "Không thể chọn số lúc này.");
        revealAfterSpin(payload.drawnNumber, payload.autoAssigned);
        return;
      }
      const latest = JSON.parse(localStorage.getItem("aemit-drawn-slots") || "{}") as Record<string, number>;
      const pool = drawSlotsForLevel(self.level, level1PresentCount, level2PresentCount, present.length, sessionDateKey);
      const usedSlots = present.flatMap((member) => {
        const slot = latest[member.name];
        return typeof slot === "number" && isDrawSlotValid(member.level, slot, level1PresentCount, level2PresentCount, present.length, sessionDateKey) ? [slot] : [];
      });
      const available = pool.filter((slot) => !usedSlots.includes(slot));
      if (!available.length) throw new Error("Không còn số trống trong dải Level của bạn.");
      const selected = available[Math.floor(Math.random() * available.length)];
      revealAfterSpin(selected, available.length === 1);
    } catch (error) {
      window.setTimeout(() => {
        setSpinning(false);
        setSpinTarget(null);
        setLoginError(error instanceof Error ? error.message : "Không thể chọn số lúc này.");
      }, 800);
    }
  };
  const confirmScheduleFromDraw = async () => {
    if (!allDrawn || !currentScheduleScenario) return setLoginError("Cần tất cả người tham gia chọn số trước khi tạo lịch.");
    if (supabase && !sessionId) return setLoginError("Phiên điểm danh chưa sẵn sàng. Vui lòng tải lại trang hoặc thử lại sau vài giây.");
    if (supabase && sessionId) {
      const { data: { session: authSession } } = await supabase.auth.getSession();
      const response = await fetch("/api/session-status", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(authSession?.access_token ? { Authorization: `Bearer ${authSession.access_token}` } : {}) },
        body: JSON.stringify({ sessionId, status: "scheduled" }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({ error: "Không thể xác nhận lịch thi đấu." }));
        return setLoginError(payload.error || "Không thể xác nhận lịch thi đấu.");
      }
    }
    setSessionStatus("scheduled");
    writeBrowserCache(homeSessionCacheKey(sessionDateKey), {
      sessionId,
      sessionDate: sessionDateKey,
      status: "scheduled",
      attendances: members.map((member) => ({
        choice: member.present ? "attending" : member.responded ? "absent" : "pending",
        drawn_number: typeof drawn[member.name] === "number" ? drawn[member.name] : null,
        profiles: {
          username: member.username,
          full_name: member.name,
          level: member.level,
          role: member.role,
        },
      })),
      storedAt: Date.now(),
    });
    setStep(2);
  };
  const confirmAttendanceAndOpenDraw = async () => {
    if (supabase) {
      if (!sessionId) return setLoginError("Phiên điểm danh chưa sẵn sàng. Vui lòng tải lại trang hoặc thử lại sau vài giây.");
      const { data: { session: authSession } } = await supabase.auth.getSession();
      const response = await fetch("/api/confirm-attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(authSession?.access_token ? { Authorization: `Bearer ${authSession.access_token}` } : {}) },
        body: JSON.stringify({ sessionId }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({ error: "Không thể xác nhận điểm danh." }));
        return setLoginError(payload.error || "Không thể xác nhận điểm danh.");
      }
    }
    setLoginError("");
    setSessionStatus("checked_in");
    writeBrowserCache(homeSessionCacheKey(sessionDateKey), {
      sessionId,
      sessionDate: sessionDateKey,
      status: "checked_in",
      attendances: members.map((member) => ({
        choice: member.present ? "attending" : member.responded ? "absent" : "pending",
        drawn_number: typeof drawn[member.name] === "number" ? drawn[member.name] : null,
        profiles: {
          username: member.username,
          full_name: member.name,
          level: member.level,
          role: member.role,
        },
      })),
      storedAt: Date.now(),
    });
    setStep(1);
  };

  useEffect(() => {
    if (!activeUser || screen !== "home") return;
    const isScoreManager = isScoreManagerRole(activeUser.role);
    if (!isScoreManager && !signedInMemberPresent) {
      setStep(0);
      return;
    }
    if ((sessionStatus === "scheduled" || sessionStatus === "completed") && currentScheduleScenario && allDrawn) {
      setStep((current) => Math.max(current, 2));
      return;
    }
    if (drawOpen && canSchedule && allAttendanceDone) {
      setStep((current) => current > 1 ? 1 : Math.max(current, 1));
      return;
    }
    setStep((current) => current > 0 ? 0 : current);
  }, [activeUser, allAttendanceDone, allDrawn, canSchedule, currentScheduleScenario, drawOpen, screen, sessionStatus, signedInMemberPresent]);

  useEffect(() => {
    let pointerDownTarget: EventTarget | null = null;
    const rememberPointerDown = (event: PointerEvent) => { pointerDownTarget = event.target; };
    const closeOutside = (event: MouseEvent) => {
      const target = pointerDownTarget ?? event.target;
      pointerDownTarget = null;
      if (!(target instanceof Element)) return;
      if (!target.closest(".topbar-profile, .member-profile-popover")) setShowProfileCard(false);
      if (target.closest(".modal-backdrop") && !target.closest(".checkin-modal, .confirm-modal, .history-detail, .member-editor, .mq-confirm, .zc, .member-detail-modal, .elo-guide-modal, .photo-sheet, .photo-preview, .photo-confirm-backdrop, .match-modal, .cal-modal, .ask-modal")) {
        (document.querySelector(".presence:not(.presence-leaving) .modal-backdrop .modal-close") as HTMLButtonElement | null)?.click();
      }
    };
    document.addEventListener("pointerdown", rememberPointerDown);
    document.addEventListener("click", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", rememberPointerDown);
      document.removeEventListener("click", closeOutside);
    };
  }, [activeUser]);
  // Sửa / Thêm thành viên are pages of their own (Back returns to the list); the member being edited is remembered
  // so a reload on that page keeps it.
  const [editMemberUsername, setEditMemberUsername] = useState<string | null>(() => { try { return typeof window === "undefined" ? null : localStorage.getItem("aemit-edit-member"); } catch { return null; } });
  const editMember = members.find((member) => member.username === editMemberUsername) ?? null;
  const [deletingMember, setDeletingMember] = useState<Member | null>(null);
  // Zalo: this member's connection to the club bot, read when the profile card opens (app/ui/zalo-link-dialog.tsx).
  const [zaloStatus, setZaloStatus] = useState<ZaloStatus | null>(null);
  const [zaloOpen, setZaloOpen] = useState(false);
  const [memberNotice, setMemberNotice] = useState("");
  const showMemberNotice = (notice: string) => setMemberNotice(notice);
  // Only an admin edits or adds members; anyone else who lands on those pages goes to the list.
  useEffect(() => {
    if (!activeUser || (screen !== "memberEdit" && screen !== "memberAdd") || effectiveRole(activeUser.role) === "admin") return;
    window.queueMicrotask(() => setScreen("members"));
  }, [activeUser, screen]);
  useEffect(() => {
    if (!showProfileCard || !supabase) return;
    let cancelled = false;
    void loadZaloStatus().then((next) => { if (!cancelled && next) setZaloStatus(next); });
    return () => { cancelled = true; };
  }, [showProfileCard]);
  useEffect(() => {
    if (!memberNotice) return;
    const timer = window.setTimeout(() => setMemberNotice(""), 6000);
    return () => window.clearTimeout(timer);
  }, [memberNotice]);
  if (!activeUser && authRestoring) return <LoginRestoring />;
  if (!activeUser) return <Login onLogin={signIn} error={loginError} />;
  const currentUser = members.find((member) => member.username === activeUser.username) ?? activeUser;
  const isAdmin = currentUser.role === "admin";
  const canManageSession = isScoreManagerRole(currentUser.role);
  // The home session's month is closed once the next month has a ranking (as the server's isMonthClosed): its
  // scores can then only be viewed. app-data reloads when monthly_results changes, so every open screen locks.
  const sessionMonthClosed = rankingMonthKeys.includes(localDateKey(nextMonthStartDate(sessionMonthStart)));
  const canManageScores = canManageSession && !sessionMonthClosed;
  // Admin / Sub-admin may move or cancel the coming session until numbers are drawn (the server checks again).
  const sessionChangeable = canManageSession && !sessionCancelled && sessionDateKey === targetSessionDateKey(now) && ["draft", "checked_in"].includes(sessionStatus) && !Object.keys(validDrawn).length && !attendanceLocked;
  // Everyone has answered (or it is the day) and too few are coming: the card offers to move or cancel.
  const sessionShortfall = sessionChangeable && members.length > 0 && present.length < 5 && (allAttendanceDone || sessionDateKey === localDateKey(now));
  const nextSessionAfterCancel = normalizeSessionDateKey(addDaysKey(sessionOriginalKey, 7));
  const sendSessionChange = async (request: Parameters<typeof sessionChangeState.send>[1]) => {
    const message = await sessionChangeState.send(sessionOriginalKey, request);
    // The server resets check-in for the new day or time: start over here at once, not only when realtime catches up.
    setMembers((list) => list.map((member) => ({ ...member, present: false, responded: false })));
    setSessionStatus("draft");
    showPageToast(supabase ? `${message} Bot sẽ báo lên nhóm Zalo.` : message, "success");
  };
  const confirmSessionUndo = () => setConfirmation({
    title: "Hoàn tác hủy buổi?",
    message: `Buổi ${sessionDayLabel(sessionOriginalKey)} sẽ chơi như bình thường, ae điểm danh lại. Bot sẽ báo lên nhóm Zalo.`,
    action: async () => { try { await sendSessionChange({ action: "undo" }); } catch (failure) { showPageToast(failure instanceof Error ? failure.message : "Không hoàn tác được."); } },
  });
  const profileRows = ENABLE_TEST_FLOW ? (liveRankingRows.length ? liveRankingRows : currentRankingRows) : (currentRankingRows.length ? currentRankingRows : rankingRows);
  const profileAchievementMonth = ENABLE_TEST_FLOW ? sessionMonthLabel : currentMonthLabel;
  const profileRank = profileRows.findIndex((row) => row.name === currentUser.name) + 1;
  const profileAchievement = profileRank > 0 ? profileRows[profileRank - 1] : null;
  const profileHasRankingData = Boolean(profileAchievement && !profileAchievement.placeholder && profileAchievement.matches > 0);
  const profileRankClass = profileHasRankingData && profileRank > 0 && profileRank <= 3 ? `rank-${profileRank}` : "rank-none";
  // Each member's ELO now, by name (the schedule knows players by name), for the win chances in Lịch thi đấu.
  const eloByName = Object.fromEntries(members.flatMap((member) => { const row = eloRows.find((item) => item.username === member.username); return row ? [[member.name, row.eloRating]] : []; }));
  const profileElo = eloRows.find((row) => row.username === currentUser.username || row.name === currentUser.name) ?? null;
  const champion = championRankingRows[0];
  const activeGroup = navGroups.find((group) => group.screens.some((item) => item.screen === screen)) ?? (screen === "member" || screen === "memberEdit" || screen === "memberAdd" ? navGroups.find((group) => group.key === "members") : undefined);
  const openScreen = (next: Screen) => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setScreen(next);
    if (next === "ranking") setRankingMonth(ENABLE_TEST_FLOW ? sessionMonthLabel : currentMonthLabel);
  };
  const openMemberEditor = (username: string) => {
    setEditMemberUsername(username);
    try { localStorage.setItem("aemit-edit-member", username); } catch { /* the page still opens */ }
    openScreen("memberEdit");
  };
  const backToMembers = () => {
    if ((window.history.state as { from?: string } | null)?.from === "members") window.history.back();
    else openScreen("members");
  };
  const openMemberStats = (username: string) => {
    setStatsMember(username);
    localStorage.setItem("aemit-stats-member", username);
    if (screen !== "member") setMemberBack(screen);
    openScreen("member");
  };
  const statsAvatar = (member: StatsMember, size: "sm" | "md" | "lg" | "xl") => {
    const person = members.find((item) => item.username === member.username) ?? { username: member.username, color: "#6846e8", initials: member.name.split(" ").map((part) => part[0]).slice(-2).join("") };
    return <span className={avatarClassName(`avatar st-avatar ${size}`, person)} style={avatarStyle(person)} aria-hidden="true">{person.initials}</span>;
  };
  const statsMeId = statsData?.members.find((item) => item.username === activeUser?.username)?.id ?? null;
  const statsMemberId = statsData?.members.find((item) => item.username === statsMember)?.id ?? "";
  const openRankingMonth = (label: string) => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setScreen("ranking");
    setRankingMonth(label);
  };

  // The three steps head the current step's block, so the two read as one card.
  const stepper = <div className={"workflow" + (stepDirection ? ` step-${stepDirection}` : "")}>{steps.map((label, i) => <button key={label} className={i === step ? "current" : i < step ? "done" : canGoStep(i) ? "" : "locked"} aria-disabled={i !== step && !canGoStep(i)} onClick={() => goStep(i)}><span key={i < step ? "done" : "number"}>{i < step ? "✓" : i + 1}</span>{label}</button>)}</div>;
  return <main className="app-shell">
    <div className={`topbar topbar-lv-${liveLevelOf(currentUser)}` + (topbarCollapsed ? " is-collapsed" : "")}>
      <div className="topbar-row">
        <button type="button" className="topbar-brand" aria-label="Về Trang chủ" onClick={() => openScreen("home")}><span className="brand-mark" aria-hidden="true" /><div><b>ANH EM IT</b><small>BADMINTON CLUB</small></div></button>
        <ThemeToggle />
        <div className="topbar-profile">
          <button type="button" className="topbar-profile-btn" aria-label={`Tài khoản ${currentUser.name}`} aria-haspopup="dialog" aria-expanded={showProfileCard} onClick={() => setShowProfileCard((open) => !open)}><div className={avatarClassName("avatar small", currentUser)} style={avatarStyle(currentUser)}>{currentUser.initials}</div><div className="topbar-profile-text"><b>{currentUser.name}</b><small>{memberRoleLabel(currentUser.role)} · <span className={`lv-text lv-${currentUser.level === 1 ? 1 : 2}`}>Level {currentUser.level}</span></small></div><svg className="topbar-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button>
        </div>
      </div>
      <nav ref={navRef} className="topbar-nav" aria-label="Các mục">
        {navGroups.map((group) => <button key={group.key} className={group === activeGroup ? "active" : ""} aria-current={group === activeGroup ? "page" : undefined} onClick={() => { if (group !== activeGroup || screen !== group.screens[0].screen) openScreen(group.screens[0].screen); }}><AppIcon name={group.icon} /><span>{group.label}</span></button>)}
        <i className="slide-indicator" aria-hidden="true" />
      </nav>
    </div>
    <Presence show={calendarOpen}>{calendarOpen && <SessionCalendar today={now} sessions={historySessions} changesVersion={sessionChangeState.version} onClose={closeCalendar} />}</Presence>
    <AskClub />
    <Presence show={Boolean(logoutConfirmOpen)}>{logoutConfirmOpen && <ConfirmActionModal icon="logout" title="Đăng xuất?" message="Bạn có chắc muốn đăng xuất khỏi tài khoản này không?" confirmLabel="Đăng xuất" cancelLabel="Hủy" onCancel={() => setLogoutConfirmOpen(false)} onConfirm={() => { setLogoutConfirmOpen(false); endSession(); }} />}</Presence>
    <section className="content">
      <header><div className="title-group"><div><h1>{screen === "members" && !isAdmin ? "Thành viên" : screenTitles[screen]}</h1></div>{screen === "home" && <button type="button" className="title-date" onClick={() => setCalendarOpen(true)} aria-haspopup="dialog" aria-label={`${currentDateLabel}, mở lịch CLB`}><AppIcon name="schedule" />{currentDateLabel}</button>}</div></header>
      {activeGroup && activeGroup.screens.length > 1 && <div ref={tabsRef} key={activeGroup.key} className="page-tabs" aria-label={activeGroup.label}>{activeGroup.screens.map((item) => <button key={item.screen} className={screen === item.screen ? "active" : ""} aria-current={screen === item.screen ? "page" : undefined} onClick={() => openScreen(item.screen)}>{item.label}</button>)}<i className="slide-indicator" aria-hidden="true" /></div>}
      <div className="screen-view" key={screen}>{screen === "memberEdit" || screen === "memberAdd" ? (isAdmin && (screen === "memberAdd" || editMember) ? <MemberFormPage key={screen === "memberEdit" ? editMember?.username : "new"} member={screen === "memberEdit" ? editMember ?? null : null} onBack={backToMembers} onDelete={setDeletingMember}
        onSaved={({ reload, notice }) => { if (reload) { window.history.replaceState(null, "", "#members"); window.location.reload(); return; } showMemberNotice(notice ?? ""); backToMembers(); }}
        onRoleUpdated={(username, role) => setMembers((previous) => previous.map((member) => member.username === username ? { ...member, role } : member))}
        onAvatarUpdated={(username, avatarUrl) => { if (avatarUrl) memberAvatars.set(username, avatarUrl); else memberAvatars.delete(username); removeBrowserCache(memberAvatarsCacheKey); setAvatarRevision((revision) => revision + 1); }}
        onCardArtUpdated={(username, cardUrl) => { memberCardArt.set(username, cardUrl); setAvatarRevision((revision) => revision + 1); }} /> : null)
        : screen === "members" ? <Members canManage={isAdmin} members={members} onOpenMember={openMemberStats} onEdit={openMemberEditor} onAdd={() => openScreen("memberAdd")} notice={memberNotice} /> : screen === "rules" ? <Rules members={members} /> : screen === "hall" ? <HallOfFame entries={hallOfFame} onOpenMonth={openRankingMonth} members={members} /> : screen === "schedules" ? <ScheduleLibrary scenarios={scheduleScenarios} members={members} /> : screen === "ranking" ? <Ranking month={rankingMonth} rows={rankingRows} moves={rankMoves} form={rankingFormByUsername} elo={Object.fromEntries(eloRows.map((row) => [row.username, row.eloRating]))} onMonthChange={(month) => { setMonthCloseNotice(""); setRankingMonth(month); }} monthOptions={rankingMonthOptions} isAdmin={isAdmin} closeStatus={monthCloseStatus} closeNotice={monthCloseNotice} closingMonth={closingMonth} onCloseMonth={closeRankingMonth} /> : screen === "stats" ? <StatsScreen data={statsData} error={statsData ? "" : statsError} meId={statsMeId} avatar={statsAvatar} onOpenMember={(id) => { const found = statsData?.members.find((item) => item.id === id); if (found) openMemberStats(found.username); }} /> : screen === "member" ? <MemberStatsPage key={statsMember ?? ""} data={statsData} error={statsData ? "" : statsError} meId={statsMeId} avatar={statsAvatar} memberId={statsMemberId} backLabel={memberBack === "stats" ? "Thống kê" : "Thành viên"} onBack={() => { const target = memberBack === "member" ? "members" : memberBack; if ((window.history.state as { from?: string } | null)?.from === target) window.history.back(); else openScreen(target); }} onOpenMember={(id) => { const found = statsData?.members.find((item) => item.id === id); if (found) openMemberStats(found.username); }} /> : screen === "elo" ? <EloRanking rows={eloRows} moves={eloMoves} status={eloStatus} /> : screen === "history" ? <History sessions={historySessions} currentMonth={currentMonthLabel} /> : screen === "photos" ? <PhotoGallery /> : <>
        <div ref={homeTabsRef} className="page-tabs home-tabs" role="tablist" aria-label="Trang chủ">
          {([["session", "Buổi đấu"], ["news", "Điểm tin"]] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={homeTab === key} className={homeTab === key ? "active" : ""} onClick={() => { setHomeTab(key); localStorage.setItem(homeTabStorageKey, key); }}>{label}</button>)}
          <i className="slide-indicator" aria-hidden="true" />
        </div>
        {shownHomeTab === "news" ? <>
          {/* The latest played session at a glance and in numbers, who is likely to be champion this month, the Level 1
              race, badges that changed hands and milestones. */}
          <WeekCard avatarOf={newsAvatar} />
          <ClubNews avatarOf={newsAvatar}>
            <MonthRace />
          </ClubNews>
        </> : <>
        <div className="home-top">
        <div className="next-session">
        <section className="hero">
          {sessionCancelled
            ? <SessionCancelledCopy originalDate={sessionOriginalKey} nextLabel={`${sessionWeekdayLabel(new Date(`${nextSessionAfterCancel}T00:00:00`))} ngày ${shortDateLabel(new Date(`${nextSessionAfterCancel}T00:00:00`))}`} canManage={canManageSession && sessionOriginalKey >= localDateKey(now) && moveTimesOn(sessionOriginalKey, now).includes(DEFAULT_SESSION_TIME)} onUndo={confirmSessionUndo} />
            : <div className="hero-copy"><span className={`live-dot${session.state === SESSION_MOVED_STATE || session.state === SESSION_RETIMED_STATE ? " is-moved" : ""}`}>● {session.state}</span><h2>{sessionTitle(session.date)}</h2><p>{sessionTime}</p>
              {(sessionMove || sessionChangeable) && <div className="sc-row">{sessionMove && <SessionMovedPill originalDate={sessionMove.originalDate} retimed={sessionRetimed} />}{sessionChangeable && <SessionChangeButton moved={Boolean(sessionMove)} onClick={() => setSessionMoveOpen(true)} />}</div>}
            </div>}
          {venues.ready && !sessionCancelled && <VenueCard venue={venues.venue} canManage={canManageSession} onEdit={() => setVenueOpen(true)} />}
          {!sessionCancelled && <div className="hero-stats"><div><b>{present.length}</b><small>THAM GIA</small></div><div><b>{notAttending.length}</b><small>KHÔNG THAM GIA</small></div></div>}
          <div className="hero-status">
          <div className="hero-progress">
            <span className="hero-progress-month">{currentMonthLabel.replace(", ", "/").toUpperCase()}</span>
            <span className="hero-progress-count"><b>{progress.completed} / {progress.total}</b><small>buổi<span className="hero-progress-rest"> hoàn thành</span></small></span>
            <span className="hero-progress-bar"><i style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }} /></span>
          </div>
          </div>
        </section>
        </div>
        <div className="home-champion">
        <HomeChampionCard champion={champion} monthLabel={championRankingLabel} onCelebrate={() => { unlockFireworkSound(); setCelebrating(true); }} />
        </div>
        </div>
        {loginError && <div className="warning">{loginError}</div>}
        {attendanceChangeNotice && <div className="warning">{attendanceChangeNotice}</div>}
        {!sessionCancelled && <SessionRulesContext.Provider value={sessionDateKey}>
        {step === 0 && <CheckIn header={stepper} shortfall={sessionShortfall ? { moved: Boolean(sessionMove), canMove: openMoveDaysFor(sessionOriginalKey, now).length > 0, onMove: () => setSessionMoveOpen(true), onCancel: () => setSessionCancelOpen(true) } : undefined} movedTo={sessionMove ? `${sessionDayLabel(sessionDateKey)}, ${sessionTime}` : undefined} movedNote={sessionRetimed ? "Buổi đã đổi giờ, ae điểm danh lại nhé" : undefined} drawOpen={drawOpen} members={members} setMembers={setMembers} onContinue={() => setConfirmation({ title: "Xác nhận điểm danh", message: "Mở chọn số sau khi xác nhận toàn bộ thành viên đã phản hồi?", action: confirmAttendanceAndOpenDraw })} canSchedule={canSchedule} canManageSession={canManageSession} currentUser={currentUser} isCheckinWindowOpen={isCheckinWindowOpen} isCheckinTestMode={isCheckinTestMode} attendanceLocked={attendanceLocked} openSelfCheckin={() => { if (attendanceLocked) return; setCheckinPopupMode("manual"); setShowCheckin(true); }} onAnswer={(attending) => { if (!attending) setDismissedCheckinPromptKey(currentCheckinPromptKey); setConfirmation({ title: "Xác nhận điểm danh", message: attending ? "Bạn xác nhận tham gia buổi chơi này?" : "Bạn xác nhận không tham gia buổi chơi này?", action: () => checkInSelf(attending) }); }} />}
        {step === 1 && <Draw header={stepper} scenario={currentScheduleScenario} scheduleOpen={scheduleOpen} members={present} drawn={validDrawn} allDrawn={allDrawn} drawSelf={drawSelf} spinning={spinning} spinTarget={spinTarget} currentUser={currentUser} canManageSession={canManageSession} onContinue={() => setConfirmation({ title: "Xác nhận tạo lịch", message: "Tạo lịch thi đấu từ kết quả chọn số hiện tại?", action: confirmScheduleFromDraw })} />}
        {step === 2 && <Schedule eloByName={eloByName} header={stepper} monthClosed={canManageSession && sessionMonthClosed ? sessionMonthLabel : null} members={members} onEditingChange={(rows) => { editingScoreRows.current = new Set(rows); }} scenario={currentScheduleScenario} drawn={validDrawn} scores={scores} setScores={setScores} confirmedMatches={confirmedMatches} setConfirmedMatches={setConfirmedMatches} sessionId={sessionId} canManageScores={canManageScores} rankingRows={liveRankingRows} rankingMonth={sessionMonthLabel} onSaved={(completed) => { setSessionStatus(completed ? "completed" : "scheduled"); if (completed) setHistoryRefreshTick((tick) => tick + 1); setRankingMonth(ENABLE_TEST_FLOW ? sessionMonthLabel : currentMonthLabel); setRankingRefreshTick((tick) => tick + 1); }} />}
        </SessionRulesContext.Provider>}
        </>}
      </>}</div>
      {/* The site footer: who, when they play, where to reach them, the rules. Styles: app/footer.css. */}
      <footer className="site-footer">
        <img src="/club-logo.png" alt="" aria-hidden="true" />
        <b>ANH EM IT Badminton Club</b><i aria-hidden="true">·</i>
        <span>Sáng Thứ Bảy, {DEFAULT_SESSION_TIME}</span><i aria-hidden="true">·</i>
        <span>Liên hệ: nhóm Zalo CLB</span><i aria-hidden="true">·</i>
        <button type="button" onClick={() => openScreen("rules")}>Thể lệ</button><i aria-hidden="true">·</i>
        <span>© {now.getFullYear()}</span>
      </footer>
    </section>
    <Presence show={isAdmin && Boolean(deletingMember)}>{isAdmin && deletingMember && <DeleteMemberModal member={deletingMember} onCancel={() => setDeletingMember(null)} onDeleted={() => { window.history.replaceState(null, "", "#members"); window.location.reload(); }} />}</Presence>
    <Presence show={Boolean(showCheckin)}>{showCheckin && <CheckinModal member={activeUser} members={members} venue={venues.venue} eyebrow={sessionMove ? `${sessionRetimed ? "BUỔI ĐỔI GIỜ" : "BUỔI ĐÃ DỜI"} · ${sessionDayLabel(sessionDateKey).toUpperCase()}` : `BUỔI CHƠI ${sessionDayLabel(sessionDateKey).toUpperCase()}`} time={sessionTime} onAnswer={(attending) => { closeCheckinPopup(); if (!attending) setDismissedCheckinPromptKey(currentCheckinPromptKey); setConfirmation({ title: "Xác nhận điểm danh", message: attending ? "Bạn xác nhận tham gia buổi chơi này?" : "Bạn xác nhận không tham gia buổi chơi này?", action: () => checkInSelf(attending) }); }} onSkip={dismissCheckinPopupToAttendance} />}</Presence>
    <Presence show={venueOpen && canManageSession}>{venueOpen && <VenueModal when={`${sessionWeekdayLabel(session.date)}, ${shortDateLabel(session.date).slice(0, 5)}`} usual={venues.usual} own={venues.own} onSave={venues.save} onUseUsual={venues.useUsual} onClose={() => setVenueOpen(false)} />}</Presence>
    <Presence show={sessionMoveOpen && sessionChangeable}>{sessionMoveOpen && <SessionMoveModal originalDate={sessionOriginalKey} current={sessionMove?.sessionDate ? { sessionDate: sessionMove.sessionDate, sessionTime } : null} choices={moveChoicesFor(sessionOriginalKey, now)} now={now}
      onSave={async (sessionDate, time, changeCourt) => { await sendSessionChange({ action: "move", sessionDate, sessionTime: time }); setSessionMoveOpen(false); if (changeCourt) setVenueOpen(true); }}
      onUndo={async () => { await sendSessionChange({ action: "undo" }); setSessionMoveOpen(false); }}
      onCancelSession={() => { setSessionMoveOpen(false); setSessionCancelOpen(true); }} onClose={() => setSessionMoveOpen(false)} />}</Presence>
    <Presence show={sessionCancelOpen && sessionChangeable}>{sessionCancelOpen && <SessionCancelDialog originalDate={sessionOriginalKey} onConfirm={async () => { await sendSessionChange({ action: "cancel" }); setSessionCancelOpen(false); }} onClose={() => setSessionCancelOpen(false)} />}</Presence>
    <Toast toast={pageToast} onClose={dismissPageToast} />
    <Presence show={Boolean(confirmation)}>{confirmation && <ConfirmActionModal title={confirmation.title} message={confirmation.message} onCancel={() => setConfirmation(null)} onConfirm={async () => { await confirmation.action(); setConfirmation(null); }} />}</Presence>
    <Presence show={celebrating && Boolean(champion)}>{champion && <ChampionCelebration name={champion.name} crown={<AppIcon name="crown" />} avatar={<div className={avatarClassName("avatar", champion)} style={avatarStyle(champion)}>{champion.initials}</div>} runnersUp={championRankingRows.slice(1, 3).map((row, index) => ({ rank: index + 2, name: row.name, avatar: <div className={avatarClassName("avatar", row)} style={avatarStyle(row)}>{row.initials}</div> }))} onClose={closeCelebration} />}</Presence>
    <Presence show={Boolean(showProfileCard)}>{showProfileCard && <><div className="modal-backdrop profile-backdrop" /><ProfilePopover member={currentUser} rank={profileRank} achievement={profileAchievement} achievementMonth={profileAchievementMonth} rankClass={profileRankClass} hasRankingData={profileHasRankingData} elo={profileElo} form={formByUsername[currentUser.username]} onClose={() => setShowProfileCard(false)} onLogout={() => { setShowProfileCard(false); setLogoutConfirmOpen(true); }} zalo={supabase ? { status: zaloStatus, onOpen: () => { setShowProfileCard(false); setZaloOpen(true); } } : undefined} /></>}</Presence>
    <Presence show={zaloOpen && Boolean(activeUser)}>{zaloOpen && activeUser && <ZaloLinkDialog memberName={currentUser.name} status={zaloStatus} onClose={() => setZaloOpen(false)} onChanged={setZaloStatus} />}</Presence>
  </main>;
}

/** Places moved since the week before, beside a rank: ↑ green, ↓ red, – unchanged, an empty slot when there is
    nothing to compare. The slot has a fixed width so every rank stays in one column (app/rank-moves.css). */
function RankMove({ move }: { move?: number }) {
  if (move === undefined) return <span className="rank-move" aria-hidden="true" />;
  if (move === 0) return <span className="rank-move is-same" title="Giữ nguyên hạng so với tuần trước">–</span>;
  const up = move > 0;
  return <span className={`rank-move ${up ? "is-up" : "is-down"}`} title={`${up ? "Lên" : "Xuống"} ${Math.abs(move)} hạng so với tuần trước`}><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{up ? <path d="M6 10V2M2.5 5.5 6 2l3.5 3.5" /> : <path d="M6 2v8M2.5 6.5 6 10l3.5-3.5" />}</svg>{Math.abs(move)}</span>;
}

// Last four results, oldest → newest (latest on the right); empty slots when fewer matches exist.
function FormBadges({ form, className = "" }: { form?: FormResult[]; className?: string }) {
  const recent = [...(form ?? [])].slice(0, 4).reverse();
  const label = recent.length ? `Phong độ ${recent.length} trận gần nhất: ${recent.map((entry) => (entry.result === "W" ? "thắng" : "thua")).join(", ")}` : "Chưa có trận nào";
  const formatDay = (date: string) => date.split("-").reverse().slice(0, 2).join("/");
  return <div className={`form-badges ${className}`.trim()} role="img" aria-label={label}>
    {recent.map((entry, index) => <span key={index} className={`form-badge ${entry.result === "W" ? "form-win" : "form-loss"}`} title={`${entry.result === "W" ? "Thắng" : "Thua"} ${entry.score} · ${formatDay(entry.date)}`}>{entry.result}</span>)}
    {Array.from({ length: 4 - recent.length }, (_, index) => <span key={`empty-${index}`} className="form-badge form-empty" />)}
  </div>;
}

// "Tháng 11, 2026" as "11/2026", where space is short.
const shortMonthLabel = (label: string) => label.replace(/^Tháng (\d{1,2}), (\d{4})$/, "$1/$2");

function ProfilePopover({ detail = false, showUsername = false, member, rank, achievement, achievementMonth, rankClass, hasRankingData, elo, form, onClose, onLogout, zalo }: { zalo?: { status: ZaloStatus | null; onOpen: () => void }; detail?: boolean; showUsername?: boolean; member: Member; rank: number; achievement: RankingRow | null; achievementMonth: string; rankClass: string; hasRankingData: boolean; elo: EloRankingRow | null; form?: FormResult[]; onClose: () => void; onLogout?: () => void }) {
  const isTopRank = hasRankingData && rank > 0 && rank <= 3;
  const pointDiff = achievement?.pointDiff;
  const pointDiffLabel = typeof pointDiff === "number" ? `${pointDiff > 0 ? "+" : ""}${pointDiff}` : "0";
  const positionLabel = hasRankingData && rank > 0 ? `Top ${rank}` : "—";
  const positionDisplay = isTopRank ? (rank === 1 ? <><AppIcon name="trophy" className="inline-app-icon" /> Top 1</> : `Top ${rank}`) : positionLabel;
  const points = achievement?.points ?? 0;
  const pointsWon = achievement?.pointsWon ?? 0;
  const pointsLost = achievement?.pointsLost ?? 0;
  const matches = achievement?.matches ?? 0;
  const roleLabel = memberRoleLabel(member.role);
  const eloDisplay = typeof elo?.eloRating === "number" ? elo.eloRating.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "1.000,0";
  const eloRankDisplay = typeof elo?.rank === "number" ? `Top ${elo.rank} ELO` : "ELO hiện tại";
  // The member's own card (topbar avatar), in parts: who (avatar on its Level ring, name, role), how the month is going
  // (points, rank, difference, points won against lost as one bar), the ELO and its rank in the club, the form, then
  // Zalo and sign-out on one line.
  // Styles: app/member-profile.css ("pp-").
  if (!detail) {
    const linked = zalo?.status?.linked;
    const monthNo = achievementMonth.match(/\d{1,2}/)?.[0] ?? "";
    const played = pointsWon + pointsLost > 0;
    return <aside className={`member-profile-popover pp-card profile-${rankClass}`} role="dialog" aria-modal="true" aria-label={`Thông tin hồ sơ ${member.name}`}>
      <button className="modal-close profile-close" onClick={onClose} aria-label="Đóng">×</button>
      <header className="pp-top">
        <LevelRing level={member.level} className="pp-ring"><span className={avatarClassName("avatar pp-avatar", member)} style={avatarStyle(member)} aria-hidden="true">{member.initials}</span></LevelRing>
        <div className="pp-id">
          <h2>{member.name}</h2>
          <p>{roleLabel}</p>
        </div>
      </header>
      <section className="pp-month" aria-label={`Tháng ${monthNo}`}>
        <div className="pp-month-head"><span>Tháng {monthNo}</span><small>{matches} trận</small></div>
        <dl className="pp-three">
          <div><dt>Điểm</dt><dd>{points}</dd></div>
          <div><dt>Hạng</dt><dd className={hasRankingData && rank > 0 ? "is-gold" : "is-muted"}>{hasRankingData && rank > 0 ? <>{rank === 1 && <AppIcon name="trophy" className="inline-app-icon" />}{rank}</> : "—"}</dd></div>
          <div><dt>Hiệu số</dt><dd className={typeof pointDiff === "number" && pointDiff !== 0 ? pointDiff > 0 ? "is-up" : "is-down" : undefined}>{pointDiffLabel}</dd></div>
        </dl>
        <div className="pp-bar" role="img" aria-label={`Thắng ${pointsWon} điểm, thua ${pointsLost} điểm`}>
          <div className={`pp-track${played ? "" : " is-empty"}`}>{played && <><i className="pp-won" style={{ flexGrow: pointsWon }} /><i className="pp-lost" style={{ flexGrow: pointsLost }} /></>}</div>
          <div className={`pp-legend${played ? "" : " is-empty"}`}><span className="is-up">Điểm thắng {pointsWon}</span><span className="is-down">Điểm thua {pointsLost}</span></div>
        </div>
      </section>
      <section className="pp-month pp-elo-block" aria-label="ELO">
        <dl className="pp-three pp-two">
          <div><dt>Điểm ELO</dt><dd className="is-gold">{typeof elo?.eloRating === "number" ? Math.round(elo.eloRating).toLocaleString("vi-VN") : "1.000"}</dd></div>
          <div><dt>Hạng ELO</dt><dd className={typeof elo?.rank === "number" ? undefined : "is-muted"}>{typeof elo?.rank === "number" ? elo.rank : "—"}</dd></div>
        </dl>
      </section>
      <div className="pp-form"><span>Phong độ</span><FormBadges form={form} className="pp-badges" /></div>
      {(zalo || onLogout) && <div className="pp-foot">
        {zalo && <button type="button" className="pp-action pp-zalo-row" onClick={zalo.onOpen} aria-label={`Zalo: ${linked ? "đã kết nối" : "chưa kết nối"}`}>
          <ZaloMark className="pp-zalo" /><span className="pp-zalo-name">Zalo</span>
          {zalo.status && <small className={linked ? "is-on" : undefined}><i className={`pp-dot${linked ? " is-on" : ""}`} aria-hidden="true" />{linked ? "Đã kết nối" : "Chưa kết nối"}</small>}
          <svg className="pp-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>}
        {onLogout && <button type="button" className="pp-action pp-logout" onClick={onLogout}><AppIcon name="logout" /><span>Đăng xuất</span></button>}
      </div>}
    </aside>;
  }
  return <aside className={`member-profile-popover profile-${rankClass}${detail ? " member-detail-modal" : ""}`} role="dialog" aria-modal="true" aria-label={`Thông tin hồ sơ ${member.name}`}>
    <button className="modal-close profile-close" onClick={onClose} aria-label="Đóng">×</button>
    {detail && <div className="profile-modal-head"><p className="eyebrow">HỒ SƠ THÀNH VIÊN</p><h2>Thành tích & phong độ</h2></div>}
    <div className={"profile-hero-card" + (detail && cardArtUrl(member.username) ? " has-art" : "")}>
      {detail && cardArtUrl(member.username) && <img className="profile-art" src={cardArtUrl(member.username) ?? undefined} alt="" aria-hidden="true" decoding="async" onError={(event) => { event.currentTarget.parentElement?.classList.remove("has-art"); event.currentTarget.remove(); }} />}
      <span className={avatarClassName("profile-medal", member)} style={avatarStyle(member)} aria-hidden="true">{isTopRank ? rank : member.initials}</span>
      {detail ? <div className="profile-identity profile-identity-detail">
        <h2>{member.name}</h2>
        <span className="profile-meta-line">{showUsername && <span className="profile-username">@{member.username}</span>}<span>{roleLabel} · <span className={`lv-text lv-${member.level === 1 ? 1 : 2}`}>Level {member.level}</span></span></span>
        <span className="profile-chip-row"><span className="profile-month-chip">{hasRankingData && rank > 0 ? `${positionLabel} · ${shortMonthLabel(achievementMonth)}` : "Hồ sơ tháng hiện tại"}</span><span className="profile-elo-badge"><strong>ELO {eloDisplay}</strong><em>{eloRankDisplay}</em></span></span>
      </div> : <div className="profile-identity">
        <h2>{member.name}</h2>
        <span className="profile-role-line">{roleLabel} · <span className={`lv-text lv-${member.level === 1 ? 1 : 2}`}>Level {member.level}</span></span>
        <span className="profile-elo-badge"><strong>ELO {eloDisplay}</strong><em>{eloRankDisplay}</em></span>
      </div>}
    </div>
    <div className="profile-score-card">
      <div>
        <span>Thành tích {shortMonthLabel(achievementMonth)}</span>
        <b>{points} điểm</b>
      </div>
      <small>{hasRankingData ? `${matches} trận · hiệu số ${pointDiffLabel}` : "Chưa có trận trong tháng này."}</small>
    </div>
    <div className="profile-form">
      <span>Phong độ 4 trận gần nhất</span>
      <FormBadges form={form} />
    </div>
    <div className="profile-stat-grid">
      <div className="profile-stat profile-rank-stat"><span>Vị trí</span><b>{positionDisplay}</b></div>
      <div className="profile-stat"><span>Level</span><b>{member.level}</b></div>
      <div className="profile-stat"><span>Điểm thắng</span><b>{pointsWon}</b></div>
      <div className="profile-stat"><span>Điểm thua</span><b>{pointsLost}</b></div>
      <div className={`profile-stat ${typeof pointDiff === "number" ? pointDiff >= 0 ? "positive" : "negative" : ""}`}><span>Hiệu số</span><b>{pointDiffLabel}</b></div>
      <div className="profile-stat"><span>Số trận</span><b>{matches}</b></div>
    </div>
    {zalo && <button type="button" className="profile-zalo" onClick={zalo.onOpen}>
      <ZaloMark className="profile-zalo-icon" />
      <span className="profile-zalo-text"><b>Zalo</b><small>{zalo.status?.linked ? "Dùng bot trong nhóm" : "Kết nối để dùng bot"}</small></span>
      {zalo.status && <ZaloStatusPill on={zalo.status.linked} />}
    </button>}
  </aside>;
}

// Bước 1 · Điểm danh: your own answer on top, then everyone in two columns by Level (the draw pairs a Level 1 with a
// Level 2, so the two counts side by side say at a glance whether the session balances), and one line saying what the
// session is waiting for. Each person's card takes the green wash when they are coming and the red one when they are
// not (it sweeps in when an answer changes); a card still waiting stays plain.
function CheckIn({ header, drawOpen, members, onContinue, canSchedule, canManageSession, currentUser, isCheckinWindowOpen, attendanceLocked, openSelfCheckin, onAnswer, movedTo, movedNote, shortfall }: { header?: ReactNode; movedTo?: string; movedNote?: string; shortfall?: { moved: boolean; canMove: boolean; onMove: () => void; onCancel: () => void }; attendanceLocked?: boolean; drawOpen: boolean; members: Member[]; setMembers: (m: Member[]) => void; onContinue: () => void; canSchedule: boolean; canManageSession: boolean; currentUser: Member; isCheckinWindowOpen: boolean; isCheckinTestMode: boolean; openSelfCheckin: () => void; onAnswer: (attending: boolean) => void }) {
  const n = members.filter((m) => m.present).length;
  const l1 = members.filter((m) => m.present && m.level === 1).length;
  const l2 = n - l1;
  const waiting = members.filter((m) => !m.responded).length;
  const absent = members.filter((m) => m.responded && !m.present).length;
  const me = members.find((m) => m.username === currentUser.username) ?? currentUser;
  const state = (m: Member) => (!m.responded ? "wait" : m.present ? "in" : "out");
  const order = { in: 0, wait: 1, out: 2 };
  const mark = { in: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.5l4 4L18 8" /></svg>, wait: null, out: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8l8 8M16 8l-8 8" /></svg> };
  const said = { in: "Tham gia", wait: "Chưa điểm danh", out: "Không tham gia" };
  const lockIcon = <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5" /></svg>;
  const clockIcon = <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>;
  const myCard = attendanceLocked
    ? <div className={`ci-me ${me.responded ? (me.present ? "is-in" : "is-out") : "is-idle"}`}>{!me.responded && lockIcon}<span>{me.responded ? (me.present ? "Bạn đã tham gia" : "Bạn đã báo không tham gia") : "Đã có tỉ số · không đổi điểm danh được"}</span>{me.responded && <i className="ci-me-lock" title="Buổi đã có tỉ số nên không thể đổi điểm danh">{lockIcon}</i>}</div>
    : !isCheckinWindowOpen
      ? <div className={`ci-me ${me.responded ? (me.present ? "is-in" : "is-out") : "is-idle"}`}>{!me.responded && clockIcon}<span>{me.responded ? `Bạn đã điểm danh: ${me.present ? "Tham gia" : "Không tham gia"}` : "Điểm danh mở vào thứ Tư"}</span></div>
      : me.responded
        ? <div className={`ci-me ${me.present ? "is-in" : "is-out"}`}><span>Bạn đã điểm danh: {me.present ? "Tham gia" : "Không tham gia"}</span><button type="button" className="ci-me-change" onClick={openSelfCheckin}>Đổi</button></div>
        : <div className="ci-me is-ask"><p>{movedTo ? `Bạn có đi ${movedTo} không?` : "Bạn có đi buổi này không?"}</p><small>{movedTo ? movedNote ?? "Buổi đã dời ngày, ae điểm danh lại nhé" : "Điểm danh để admin chốt danh sách"}</small><div className="ci-me-actions"><button type="button" className="primary" onClick={() => onAnswer(true)}>Tham gia</button><button type="button" className="secondary" onClick={() => onAnswer(false)}>Không tham gia</button></div></div>;
  // Admin / Sub-admin, too few coming once everyone has answered (or on the day): move or cancel the session here.
  const warnIcon = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3z" /><path d="M12 10v4.5M12 17.5v.1" /></svg>;
  const status = shortfall
    ? <p className="ci-status is-warn">{warnIcon}<span>{shortfall.moved ? "Dời rồi mà vẫn mới có " : "Mới có "}<b>{n} người</b> tham gia, cần ít nhất 5 để xếp lịch. {!shortfall.canMove ? "Tuần này hết ngày để dời, hủy buổi để báo ae nghỉ tuần này." : shortfall.moved ? "Ae chốt được ngày khác thì dời tiếp, không thì nghỉ tuần này." : "Ae chốt được ngày khác thì dời buổi, không thì nghỉ tuần này."}</span></p>
    : attendanceLocked
    ? <p className="ci-status">{lockIcon}<span>Đã có tỉ số · không đổi điểm danh được</span></p>
    : waiting > 0
      ? isCheckinWindowOpen ? <p className="ci-status">{clockIcon}<span>Còn <b>{waiting} người</b> chưa điểm danh</span></p> : null
      : n < 5
        ? <p className="ci-status is-warn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3z" /><path d="M12 10v4.5M12 17.5v.1" /></svg><span>Cần tối thiểu 5 người có mặt để tạo lịch thi đấu tự động.</span></p>
        : !canSchedule
          ? <p className="ci-status is-warn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3z" /><path d="M12 10v4.5M12 17.5v.1" /></svg><span>Chưa có mẫu lịch phù hợp cho {n} người ({l1} Level 1 + {l2} Level 2).</span></p>
          : <p className="ci-status is-ok">{mark.in}<span>Có lịch cho <b>{n} người</b> · <span className="lv-text lv-1">{l1} Level 1</span> + <span className="lv-text lv-2">{l2} Level 2</span></span></p>;
  const action = !canManageSession ? null
    : drawOpen ? <button type="button" className="primary ci-done" disabled>{mark.in}Đã mở chọn số</button>
      : !isCheckinWindowOpen ? <button type="button" className="primary" disabled>Mở vào thứ Tư</button>
        : waiting > 0 ? <button type="button" className="primary" disabled>Chờ {waiting} người điểm danh</button>
          : n < 5 ? <button type="button" className="primary" disabled>Chưa đủ người</button>
            : !canSchedule ? <button type="button" className="primary" disabled>Chưa có mẫu lịch</button>
              : <button type="button" className="primary" onClick={onContinue}>Xác nhận điểm danh & mở chọn số</button>;
  return <section className="panel checkin ci">{header}
    <div className="panel-head ci-head"><div><h2>Điểm danh thành viên</h2><p className="ci-kick"><b className="is-in">{n} có mặt</b>{waiting > 0 && ` · ${waiting} chưa điểm danh`}{absent > 0 && <> · <b className="is-out">{absent} vắng</b></>}</p></div>{myCard}</div>
    <div className="ci-cols">{([1, 2] as const).map((level) => {
      const group = members.filter((m) => m.level === level).sort((a, b) => order[state(a)] - order[state(b)]);
      return <section key={level} className={`ci-col lv-${level}`} aria-label={`Level ${level}`}>
        <h3><span className={`lv-text lv-${level}`}>Level {level}</span><b>{group.filter((m) => m.present).length}<small>/{group.length}</small></b></h3>
        <ul>{group.map((m) => <li key={m.username || m.name} className={`ci-person is-${state(m)}`} aria-label={`${m.name}: ${said[state(m)]}`}><div className={avatarClassName("avatar", m)} style={avatarStyle(m)}>{m.initials}</div><span className="ci-name">{m.name}</span>{m.username === currentUser.username && <em>Bạn</em>}</li>)}</ul>
      </section>;
    })}</div>
    <div className={`ci-foot${action || shortfall ? " has-action" : ""}`}>{status}{shortfall
      ? shortfall.canMove
        ? <div className="ci-action is-pair"><button type="button" className="primary" onClick={shortfall.onMove}>{shortfall.moved ? "Dời tiếp" : "Dời buổi"}</button><button type="button" className="secondary sc-danger-text" onClick={shortfall.onCancel}>Hủy buổi này</button></div>
        : <div className="ci-action"><button type="button" className="secondary sc-danger-text" onClick={shortfall.onCancel}>Hủy buổi này</button></div>
      : action && <div className="ci-action">{action}</div>}</div>
  </section>;
}
function Draw({ header, scenario, scheduleOpen, members, drawn, allDrawn, drawSelf, spinning, spinTarget, currentUser, canManageSession, onContinue }: { header?: ReactNode; scenario: ScheduleScenario | null | undefined; scheduleOpen: boolean; members: Member[]; drawn: Record<string, number>; allDrawn: boolean; drawSelf: () => void; spinning: boolean; spinTarget: number | null; currentUser: Member; canManageSession: boolean; onContinue: () => void }) {
  const participantCount = members.length;
  const level1Count = members.filter((member) => member.level === 1).length;
  const level2Count = members.length - level1Count;
  const sessionDate = useContext(SessionRulesContext);
  const levelTwoFirstSlot = levelTwoFirstSlotFor(sessionDate);
  const pool = drawSlotsForLevel(currentUser.level, level1Count, level2Count, participantCount, sessionDate);
  const rangeLabel = drawSlotRangeLabel(currentUser.level, level1Count, level2Count, participantCount, sessionDate);
  const actualMine = drawn[currentUser.name];
  const mine = spinning ? undefined : actualMine;
  const drawnForWheel = Object.entries(drawn).filter(([name]) => !(spinning && name === currentUser.name));
  const usedSlots = new Set(drawnForWheel.map(([, slot]) => slot).filter((slot) => pool.includes(slot)));
  const availableSlots = pool.filter((slot) => !usedSlots.has(slot));
  // A number that has been drawn leaves the wheel; only someone with no slot left falls back to the whole range.
  const wheelSlots = availableSlots.length || mine ? availableSlots : pool;
  const isWheelSpinning = spinning && typeof spinTarget === "number";
  const isHoldingSlot = spinning && typeof spinTarget !== "number";
  const isOpenFive = participantCount === 5;
  const modeLabel = isOpenFive ? "Số 1–5" : `Level ${currentUser.level}`;
  const autoLastSlot = !mine && currentUser.present && availableSlots.length === 1 ? availableSlots[0] : null;
  const entries = members.map((member) => ({ member, no: spinning && member.name === currentUser.name ? undefined : drawn[member.name] }));
  const hubValue = isWheelSpinning || isHoldingSlot ? undefined : mine ?? autoLastSlot ?? undefined;
  const hubLabel = isWheelSpinning ? "Đang quay" : isHoldingSlot ? "Đang giữ số" : mine ? "Số của bạn" : autoLastSlot ? "Số cuối" : undefined;
  // Bảng số: every number of the session by Level, with who holds it; the members still to draw below.
  const slotGroups = isOpenFive
    ? [{ key: "open", level: null, slots: [1, 2, 3, 4, 5] }]
    : ([1, 2] as const)
      .map((level) => ({ key: `level-${level}`, level, slots: drawSlotsForLevel(level, level1Count, level2Count, participantCount, sessionDate) }))
      .filter((group) => group.slots.length > 0);
  const holderBySlot = new Map(entries.flatMap(({ member, no }) => (typeof no === "number" ? [[no, member] as const] : [])));
  const waiting = entries.filter(({ no }) => typeof no !== "number").map(({ member }) => member);
  const drawnCount = participantCount - waiting.length;
  const boardColumns = Math.max(1, ...slotGroups.map((group) => group.slots.length));
  const rangeText = (slots: number[]) => (slots.length === 1 ? `số ${slots[0]}` : `số ${slots[0]}–${slots[slots.length - 1]}`);
  // A number that has just been taken plays its arrival once; numbers already taken when the step opens do not.
  const takenKey = [...holderBySlot.keys()].sort((a, b) => a - b).join(",");
  const seenSlots = useRef<Set<number> | null>(null);
  const [landingSlots, setLandingSlots] = useState<Set<number>>(() => new Set());
  useEffect(() => {
    const taken = new Set(takenKey ? takenKey.split(",").map(Number) : []);
    const previous = seenSlots.current;
    seenSlots.current = taken;
    if (!previous) return;
    const arrived = [...taken].filter((slot) => !previous.has(slot));
    if (!arrived.length) return;
    setLandingSlots((current) => new Set([...current, ...arrived]));
    const timer = window.setTimeout(() => setLandingSlots((current) => new Set([...current].filter((slot) => !arrived.includes(slot)))), 1400);
    return () => window.clearTimeout(timer);
  }, [takenKey]);
  return <section className="panel draw-panel">{header}
    <div className="panel-head draw-panel-head"><div><h2>Chọn số ngẫu nhiên</h2><SchedulePick scenario={scenario} /></div><span className={`mode draw-mode-pill${isOpenFive ? "" : ` lv-chip lv-${currentUser.level === 1 ? 1 : 2}`}`}>{modeLabel}</span></div>
    <div className="draw-layout">
     <div className="draw-stage">
      <DrawWheel slots={wheelSlots} slotClass={(slot) => drawNumberClass(slot, participantCount, levelTwoFirstSlot)} spinTarget={spinTarget} holding={isHoldingSlot} value={hubValue} label={hubLabel} />
      <div className="draw-copy"><span className="tag draw-range-tag">Chọn số · {rangeLabel}</span><h2>{isWheelSpinning ? "Vòng quay đang chọn số…" : isHoldingSlot ? "Đang giữ số hợp lệ…" : mine ? "Bạn đã chọn xong" : currentUser.present ? (autoLastSlot ? "Bạn là người cuối trong dải số này" : "Đến lượt bạn chọn số") : "Bạn không tham gia buổi này"}</h2><button className="primary" disabled={spinning || !currentUser.present || Boolean(mine)} onClick={drawSelf}>{spinning ? "Đang xử lý…" : mine ? `Đã có số ${mine}` : autoLastSlot ? "Nhận số cuối cùng" : "Chọn số của tôi"}</button></div>
     </div>
     <div className="draw-board" style={{ "--draw-cols": boardColumns } as CSSProperties}>
      <div className="draw-board-top">
        <div className="draw-board-head"><h3>Bảng số</h3><span><b>{drawnCount}</b> / {participantCount} đã chọn</span></div>
        <div className="draw-board-bar" role="progressbar" aria-label="Số người đã chọn số" aria-valuemin={0} aria-valuemax={participantCount} aria-valuenow={drawnCount}><i style={{ width: `${participantCount ? (drawnCount / participantCount) * 100 : 0}%` }} /></div>
      </div>
      {slotGroups.map((group) => <section className="draw-board-group" key={group.key} aria-label={group.level ? `Level ${group.level}` : "Số 1–5"}>
        <h4>{group.level ? `Level ${group.level}` : "Không phân Level"}<em className={`draw-level-chip draw-level-${group.level ?? "open"}`}>{rangeText(group.slots)}</em></h4>
        <div className="draw-board-slots">{group.slots.map((slot) => {
          const holder = holderBySlot.get(slot);
          const isMine = Boolean(holder && holder.name === currentUser.name);
          const tileClass = `draw-tile draw-tile-${group.level ?? "open"}${holder ? " is-taken" : ""}${isMine ? " is-mine" : ""}${holder && landingSlots.has(slot) ? " is-landing" : ""}`;
          return <div className={tileClass} key={slot} title={holder ? `Số ${slot}: ${holder.name}` : `Số ${slot} còn trống`}>
            <b>{slot}</b>
            {holder ? <span className={avatarClassName("avatar draw-tile-avatar", holder)} style={avatarStyle(holder)}>{holder.initials}</span> : <span className="draw-tile-dot" aria-hidden="true" />}
            <small>{isMine ? "Bạn" : holder ? holder.name : "Còn trống"}</small>
            {isMine && holder && landingSlots.has(slot) && <span className="draw-tile-sparks" aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>}
          </div>;
        })}</div>
      </section>)}
      {waiting.length > 0 && <section className="draw-board-waiting" aria-label="Chưa chọn số">
        <h4>Chưa chọn · {waiting.length}</h4>
        <div>{waiting.map((member) => <span className="draw-wait-chip" key={member.username}><span className={avatarClassName("avatar draw-wait-avatar", member)} style={avatarStyle(member)}>{member.initials}</span><span className="draw-wait-name">{member.name}</span>{!isOpenFive && <em className={`draw-level-chip draw-level-${member.level}`}>L{member.level}</em>}</span>)}</div>
      </section>}
     </div>
    </div>
    {canManageSession && <div className="panel-foot draw-actions-foot"><button className="primary" disabled={scheduleOpen || !allDrawn} title={scheduleOpen ? "Đã tạo lịch thi đấu" : undefined} onClick={onContinue}>Tạo lịch thi đấu</button></div>}
  </section>;
}
function Schedule({ eloByName, header, monthClosed, members, onEditingChange, scenario, drawn, scores, setScores, confirmedMatches, setConfirmedMatches, sessionId, canManageScores, rankingRows, rankingMonth, onSaved }: { eloByName: Record<string, number>; header?: ReactNode; monthClosed?: string | null; members: Member[]; onEditingChange: (rows: number[]) => void; scenario: ScheduleScenario | null; drawn: Record<string, number>; scores: Record<number, [string, string]>; setScores: Dispatch<SetStateAction<Record<number, [string, string]>>>; confirmedMatches: Record<number, boolean>; setConfirmedMatches: Dispatch<SetStateAction<Record<number, boolean>>>; sessionId: string | null; canManageScores: boolean; rankingRows: RankingRow[]; rankingMonth: string; onSaved: (completed: boolean) => void }) {
  const people = new Map(members.map((member) => [member.name, member] as const));
  const [focusSlot, setFocusSlot] = useState<number | null>(null);
  // Touch screens: a tap anywhere else clears the highlight.
  useEffect(() => {
    if (focusSlot === null) return;
    const clearOutside = (event: MouseEvent) => { if (!(event.target instanceof Element && event.target.closest(".slot-token"))) setFocusSlot(null); };
    document.addEventListener("click", clearOutside);
    return () => document.removeEventListener("click", clearOutside);
  }, [focusSlot]);
  if (!scenario) return <section className="panel">{header}<div className="panel-head"><div><h2>Lịch thi đấu tự động</h2><p>Lịch chỉ được tạo khi có tối thiểu 5 thành viên và đúng tổ hợp trong thư viện lịch.</p></div></div><div className="empty-ranking">Chưa có lịch phù hợp cho danh sách điểm danh hiện tại.</div></section>;
  return <>
    <SlotFocusContext.Provider value={{ slot: focusSlot, setSlot: setFocusSlot }}>
      <Results eloByName={eloByName} header={header} monthClosed={monthClosed} scenario={scenario} key={`${sessionId ?? "local"}-${scenario.id}`} onEditingChange={onEditingChange} matches={scenario.matches} drawn={drawn} people={people} scores={scores} setScores={setScores} confirmedMatches={confirmedMatches} setConfirmedMatches={setConfirmedMatches} sessionId={sessionId} canManageScores={canManageScores} onSaved={onSaved} />
    </SlotFocusContext.Provider>
    <LiveRankingSnapshot rows={rankingRows} month={rankingMonth} />
  </>;
}
// "2026-12-05" -> "05/12/2026": the first session played under the current Level rules.
const levelRulesFromLabel = LEVEL_RULES_FROM.split("-").reverse().join("/");

function Rules({ members }: { members: Member[] }) {
  // Grouped by the live level (top ELO_LEVEL_ONE_SIZE ELO = Level 1), so the list never goes stale.
  const levelGroups = ([1, 2] as const).map((level) => ({
    level,
    title: level === 1 ? `Top ${ELO_LEVEL_ONE_SIZE} ELO` : "Còn lại",
    note: level === 1 ? "Nhóm có ELO cao nhất tại thời điểm hiện hành." : "Nhóm còn lại theo BXH ELO; tự cập nhật khi ELO thay đổi.",
    names: members.filter((member) => liveLevelOf(member) === level).map((member) => member.name),
  }));

  return <section className="rules-page">
    <PageHero
      eyebrow="BỘ LUẬT CLB"
      title="Giải cầu lông Anh Em IT"
      description="Thể lệ chung của giải: cách chia cặp, tính điểm và giải thưởng mỗi tháng, để buổi chơi nào cũng công bằng và vui vẻ."
      statsLabel="Tóm tắt thể lệ"
      stats={[{ label: "Thể thức đánh đôi", value: "2 vs 2" }, { label: "Trận mỗi người / tuần", value: 4 }, { label: "Người tối đa / buổi", value: 12 }]}
    />

    <section className="rules-section" aria-labelledby="rules-process-title">
      <h2 className="rules-section-title" id="rules-process-title">Quy trình tham gia</h2>
      <ol className="rules-steps">
        <li><span className="rules-step-no">01</span><div><h3>Điểm danh</h3><p>Thành viên xác nhận tham gia hoặc không tham gia trước khi lập lịch.</p></div></li>
        <li><span className="rules-step-no">02</span><div><h3>Chọn số</h3><p>Buổi 5 người chọn số 1–5, không phân Level. Từ 6 người trở lên, Level 1 bốc từ số 1 và Level 2 bốc từ số {LEVEL_TWO_FIRST_SLOT}; mỗi Level có đúng bằng số người tham gia, ai vắng thì bỏ số cuối của Level đó. Ví dụ đủ {ELO_LEVEL_ONE_SIZE} người Level 1 bốc 1–{ELO_LEVEL_ONE_SIZE}, vắng 1 người thì không có số {ELO_LEVEL_ONE_SIZE}; 3 người Level 2 bốc {LEVEL_TWO_FIRST_SLOT}–{LEVEL_TWO_FIRST_SLOT + 2}.</p></div></li>
        <li><span className="rules-step-no">03</span><div><h3>Thi đấu & nhập điểm</h3><p>Admin xác nhận từng trận, BXH tháng cập nhật ngay sau mỗi kết quả được lưu.</p></div></li>
      </ol>
    </section>

    <section className="rules-section" aria-labelledby="rules-format-title">
      <h2 className="rules-section-title" id="rules-format-title">Thể thức & thành viên</h2>
      <div className="rules-split">
        <div className="rules-pane">
          <h3 className="rules-sub">Thể thức & mục tiêu</h3>
          <ul className="rules-list">
            <li>Thi đấu theo thể thức đánh đôi, mỗi trận gồm 2 người đấu với 2 người.</li>
            <li>Lịch đấu ưu tiên công bằng về số trận, đồng đội và đối thủ.</li>
            <li>Hạn chế tối đa việc trùng lặp cặp đấu trong cùng một buổi.</li>
            <li>Phân nhóm Level dựa trên BXH ELO hiện hành để trận đấu vừa sức và hấp dẫn hơn: <strong>{ELO_LEVEL_ONE_SIZE} thành viên ELO cao nhất là Level 1</strong>, các thành viên còn lại là Level 2.</li>
            <li>Áp dụng từ buổi {levelRulesFromLabel}; các buổi trước đó giữ nguyên cách chia cũ (4 thành viên ELO cao nhất là Level 1) và kết quả đã lưu không thay đổi.</li>
          </ul>
        </div>
        <div className="rules-pane">
          <h3 className="rules-sub">Thành viên & phân level</h3>
          <div className="rules-level-groups">
            {levelGroups.map((group) => <div className={`rules-level-group rules-level-${group.level}`} key={group.level}>
              <div className="rules-level-head">
                <span className={`level-chip ${group.level === 1 ? "level-one" : "level-two"}`}>Level {group.level}</span>
                <b>{group.title}</b>
                <small>{group.note}</small>
              </div>
              <div className="rules-member-list" aria-label={`Thành viên Level ${group.level}`}>
                {group.names.length ? group.names.map((name) => <span key={name}>{name}</span>) : <em>Chưa có thành viên</em>}
              </div>
            </div>)}
          </div>
        </div>
      </div>
    </section>

    <section className="rules-section" aria-labelledby="rules-schedule-title">
      <h2 className="rules-section-title" id="rules-schedule-title">Cấu trúc lịch đấu hằng tuần</h2>
      <div className="rules-pane rules-schedule">
        <p className="rules-lead">Lịch chỉ được tạo khi có từ 5 thành viên tham gia. Với buổi 5 người, hệ thống dùng lịch riêng không phân Level; từ 6 người trở lên sẽ chọn thư viện lịch phù hợp theo tổng số người và số lượng Level 1 / Level 2 của buổi đó. Nếu một trường hợp không thể áp dụng đủ mọi quy tắc, lịch sẽ ưu tiên các điều kiện khả thi theo thứ tự: đủ 4 trận mỗi người, hạn chế lặp đồng đội, rồi mới đến cân bằng tuyệt đối theo level. Các trường hợp đó là buổi chỉ có 1 người Level 1 hoặc 1 người Level 2, và buổi 6 người gồm 3 Level 1 + 3 Level 2.</p>
        <div className="rules-match-types">
          <div><b><span className="level-one">Level 1</span> + <span className="level-one">Level 1</span></b><span className="rules-vs">VS</span><b><span className="level-one">Level 1</span> + <span className="level-one">Level 1</span></b></div>
          <div><b><span className="level-one">Level 1</span> + <span className="level-two">Level 2</span></b><span className="rules-vs">VS</span><b><span className="level-one">Level 1</span> + <span className="level-two">Level 2</span></b></div>
          <div><b><span className="level-two">Level 2</span> + <span className="level-two">Level 2</span></b><span className="rules-vs">VS</span><b><span className="level-two">Level 2</span> + <span className="level-two">Level 2</span></b></div>
        </div>
      </div>
    </section>

    <section className="rules-section" aria-labelledby="rules-scoring-title">
      <h2 className="rules-section-title" id="rules-scoring-title">Luật & tính điểm</h2>
      <div className="rules-split">
        <div className="rules-pane">
          <h3 className="rules-sub">Nguyên tắc chi tiết</h3>
          <ol className="rules-list rules-list-numbered">
            <li>Mỗi thành viên tham gia sẽ thi đấu đúng 4 trận trong buổi.</li>
            <li>Không để hai người làm đồng đội quá 1 lần/tuần nếu lịch cho phép.</li>
            <li>Phân bổ đối thủ dựa trên Level hiện hành; Level được xác định từ ELO, không phải điểm thưởng tháng.</li>
            <li>Ưu tiên đa dạng đội hình, tránh cảm giác “gặp mãi một cặp”.</li>
            <li>Khuyến khích giao lưu giữa các cấp độ để mọi trận đều mới mẻ.</li>
          </ol>
        </div>
        <div className="rules-pane">
          <h3 className="rules-sub">Quyền lợi & tính điểm</h3>
          <ul className="rules-list">
            <li>Thành viên đã điểm danh tham gia được đảm bảo lịch đấu 4 trận khi số người đủ điều kiện.</li>
            <li>Thắng được <strong>+1 điểm</strong>, thua <strong>0 điểm</strong>.</li>
            <li>Điểm thắng, điểm thua, hiệu số và số trận đều được lưu vào BXH tháng.</li>
            <li>Nếu vắng mặt trong buổi đã diễn ra, thành viên không được bù 4 trận của buổi đó.</li>
          </ul>
        </div>
      </div>
    </section>

    <section className="rules-section" aria-labelledby="rules-prize-title">
      <h2 className="rules-section-title" id="rules-prize-title">Cơ cấu giải thưởng</h2>
      <div className="rules-prizes">
        <div className="gold"><span className="prize-medal-icon prize-medal-1" aria-hidden="true" /><b>Vô địch</b><p>1 áo cầu lông, tối đa 200k. Nếu chọn áo đắt hơn, người nhận tự bù phần chênh lệch.</p></div>
        <div className="silver"><span className="prize-medal-icon prize-medal-2" aria-hidden="true" /><b>Á quân</b><p>2 cuốn cán Yonex xịn hoặc 1 đôi tất cầu lông cao cấp, khoảng 80–100k.</p></div>
        <div className="bronze"><span className="prize-medal-icon prize-medal-3" aria-hidden="true" /><b>Giải ba</b><p>1 đôi tất thủ công hoặc 1 cuốn cán Yonex xịn, khoảng 40–50k.</p></div>
        <div className="fourth"><span className="prize-medal-icon prize-medal-4" aria-hidden="true" /><b>Giải tư</b><p>2 cuốn cán rẻ, khoảng 20k.</p></div>
      </div>
      <p className="rules-total">Tổng giá trị giải thưởng dự kiến: <strong>350k</strong>.</p>
    </section>
  </section>;
}

function ScheduleLibrary({ scenarios, members }: { scenarios: ScheduleScenario[]; members: Member[] }) {
  const [participantFilter, setParticipantFilter] = useState<ParticipantCount>(5);
  // A mix is possible only with enough members of each Level (Level 1 = top ELO_LEVEL_ONE_SIZE ELO, the rest Level 2).
  const clubLevel1 = members.filter((member) => liveLevelOf(member) === 1).length;
  const clubLevel2 = members.length - clubLevel1;
  const isAvailable = (scenario: ScheduleScenario) => scenario.participantCount === 5
    ? members.length >= 5
    : scenario.level1Count <= clubLevel1 && scenario.level2Count <= clubLevel2;
  const visibleScenarios = scenarios
    .filter((scenario) => scenario.participantCount === participantFilter && isAvailable(scenario))
    .sort((a, b) => a.level1Count - b.level1Count);
  const countEnabled = (count: ParticipantCount) => scenarios.some((scenario) => scenario.participantCount === count && isAvailable(scenario));
  return <section className="schedule-library">
    <PageHero
      eyebrow="THƯ VIỆN LỊCH"
      title="Mẫu lịch theo số người & Level"
      description="Các mẫu lịch thi đấu theo số người tham gia và Level, để anh em biết trước một buổi chơi sẽ diễn ra thế nào."
      statsLabel="Tóm tắt thư viện lịch"
      stats={[{ label: "Người tham gia", value: participantFilter }, { label: "Trường hợp", value: visibleScenarios.length }]}
    />
    <section className="panel schedule-library-panel">
      <div className="panel-head elo-panel-head">
        <div><h2>Lịch {participantFilter} người</h2><p>{visibleScenarios.length > 1 ? `${visibleScenarios.length} trường hợp theo Level` : "Một mẫu lịch"}</p></div>
        <div className="elo-head-actions schedule-library-filter"><GlassSelect value={String(participantFilter)} options={scheduleParticipants.filter(countEnabled).map((count) => ({ value: String(count), label: `${count} người` }))} onChange={(next) => setParticipantFilter(Number(next) as ParticipantCount)} ariaLabel="Số người tham gia" /></div>
      </div>
      <div className="schedule-case-list" key={participantFilter}>
        {visibleScenarios.map((scenario) => <article className="schedule-case" key={scenario.id}>
          <div className="schedule-case-head">
            <div>
              <h3>{scenario.title}</h3>
              <p>{scenario.subtitle}</p>
            </div>
          </div>
          <div className="schedule-grid schedule-library-grid">
            {scenario.matches.map((match, i) => <Match match={match} i={i} key={`${scenario.id}-${i}`} />)}
          </div>
        </article>)}
      </div>
    </section>
  </section>;
}
// The number picked out on the schedule, to see every match of that player. Without a provider tokens are plain.
const SlotFocusContext = createContext<{ slot: number | null; setSlot: Dispatch<SetStateAction<number | null>> } | null>(null);
const canHover = () => window.matchMedia("(hover: hover)").matches;
type MatchPerson = Pick<Member, "username" | "name" | "initials" | "color">;

function SlotToken({ no, name, open, person }: { no: number; name?: string; open?: boolean; person?: MatchPerson }) {
  const levelTwoFirstSlot = useLevelTwoFirstSlot();
  const focus = useContext(SlotFocusContext);
  const focusClass = !focus || focus.slot === null ? "" : focus.slot === no ? " slot-focused" : " slot-dimmed";
  const focusEvents = focus ? {
    onMouseEnter: () => { if (canHover()) focus.setSlot(no); },
    onMouseLeave: () => { if (canHover()) focus.setSlot(null); },
    // On touch the tap highlights this player's matches; it must not also open the match the token sits in.
    onClick: (event: React.MouseEvent) => { if (!canHover()) { event.stopPropagation(); focus.setSlot((current) => (current === no ? null : no)); } },
  } : {};
  return <span className={`slot-token ${open ? "level-open" : `level-${slotLevel(no, levelTwoFirstSlot)}`}${focusClass}${person ? " has-avatar" : ""}`} {...focusEvents}>{person ? <span className="slot-chip"><span className={avatarClassName("avatar slot-avatar", person)} style={avatarStyle(person)} aria-hidden="true">{person.initials}</span><span className="slot-label"><b>{no}</b>{name && <small>- {name}</small>}</span></span> : <><b>{no}</b>{name && <small>{name}</small>}</>}</span>;
}
function TeamPair({ team, namesBySlot, open, people }: { team: readonly [number, number]; namesBySlot?: Record<number, string>; open?: boolean; people?: Map<string, MatchPerson> }) { const person = (slot: number) => { const name = namesBySlot?.[slot]; return name ? people?.get(name) : undefined; }; return <span className="team-pair"><SlotToken no={team[0]} name={namesBySlot?.[team[0]]} open={open} person={person(team[0])} /><i>+</i><SlotToken no={team[1]} name={namesBySlot?.[team[1]]} open={open} person={person(team[1])} /></span>; }
// A match not played yet: each team's chance to win from the players' ELO now, with the app's own formula (team rating =
// the pair's average, scale ELO_SCALE). Shown once all four players are known.
function MatchOdds({ teamA, teamB, namesBySlot, eloByName }: { teamA: readonly [number, number]; teamB: readonly [number, number]; namesBySlot: Record<number, string>; eloByName: Record<string, number> }) {
  const team = (slots: readonly [number, number]) => slots.map((slot) => eloByName[namesBySlot[slot] ?? ""]);
  const a = team(teamA), b = team(teamB);
  if (![...a, ...b].every((rating) => typeof rating === "number" && Number.isFinite(rating))) return null;
  const chanceA = 1 / (1 + 10 ** (((b[0] + b[1]) / 2 - (a[0] + a[1]) / 2) / ELO_SCALE));
  const pctA = Math.round(chanceA * 100), pctB = 100 - pctA;
  const favourite = pctA === pctB ? "" : pctA > pctB ? " favours-a" : " favours-b";
  return <div className={`match-odds${favourite}`} style={{ "--odds-a": `${pctA}%` } as CSSProperties} aria-label={`Khả năng thắng theo ELO: đội trái ${pctA}%, đội phải ${pctB}%`}>
    <b>{pctA}%</b><span className="match-odds-track" aria-hidden="true"><i /></span><b>{pctB}%</b>
  </div>;
}

type MatchInsight = {
  result: { scoreA: number; scoreB: number; aWon: boolean; chanceABefore: number | null } | null;
  afterMatch: string | null;
  teamA: { names: string[]; elo: number; chance: number; together: { matches: number; wins: number } };
  teamB: { names: string[]; elo: number; chance: number; together: { matches: number; wins: number } };
  meetings: { date: string; scoreA: number; scoreB: number; aWon: boolean }[];
  prediction: string | null;
};

// A row's details, opening and closing smoothly (the row grows and shrinks; app/ui/reveal-text.tsx).
function RowDetails({ open, ...props }: { open: boolean } & MatchDetailsProps) {
  const { mounted, ref } = useCollapse<HTMLDivElement>(open);
  return mounted ? <MatchDetails ref={ref} {...props} /> : null;
}

type MatchDetailsProps = Omit<Parameters<typeof MatchDetails>[0], "ref">;

// One row of Lịch thi đấu. It keeps its own open/closed state, so opening it redraws this row only, not the whole list.
// Player names in the match rows are never cut short: when the longest name is wider than its cell, every name in the
// list (and its number) takes the same smaller font, just enough for that name to fit whole (not below 8px), so the rows
// stay alike. Measured again whenever the list changes size or its names change.
function useFitNames<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const fit = () => {
      const labels = [...list.querySelectorAll<HTMLElement>(".slot-label")].filter((label) => label.querySelector("small"));
      const parts = labels.flatMap((label) => [...label.children] as HTMLElement[]);
      parts.forEach((part) => part.style.removeProperty("font-size"));
      const names = labels.map((label) => label.querySelector("small") as HTMLElement);
      const tooLong = names.filter((name) => name.scrollWidth > name.clientWidth + 0.5);
      if (!tooLong.length) return;
      const base = parseFloat(getComputedStyle(names[0]).fontSize);
      const ratio = Math.min(...tooLong.map((name) => name.clientWidth / name.scrollWidth));
      let size = Math.max(8, Math.floor(base * ratio * 10) / 10);
      const apply = () => parts.forEach((part) => part.style.setProperty("font-size", `${size}px`));
      apply();
      while (size > 8 && names.some((name) => name.scrollWidth > name.clientWidth + 0.5)) {
        size = Math.max(8, size - 0.5);
        apply();
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(list);
    const changes = new MutationObserver(fit);
    changes.observe(list, { childList: true, subtree: true, characterData: true });
    void document.fonts?.ready.then(fit);
    return () => { observer.disconnect(); changes.disconnect(); };
  }, []);
  return ref;
}
function MatchRow({ index, className, label, onOpenMatch, details, children }: { index: number; className: string; label: string; onOpenMatch: (index: number) => void; details: MatchDetailsProps; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  usePrefetchInsight(details);
  return <div role="button" tabIndex={0} className={className} aria-label={label} onClick={() => onOpenMatch(index)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpenMatch(index); } }}>
    <div className="match-result-meta"><b>{index + 1}</b>
      <button type="button" className={`match-expand${expanded ? " is-open" : ""}`} aria-expanded={expanded} aria-label={`${expanded ? "Thu gọn" : "Mở"} thông tin trận ${index + 1}`}
        onClick={(event) => { event.stopPropagation(); setExpanded(!expanded); }} onKeyDown={(event) => event.stopPropagation()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
    </div>
    {children}
    <RowDetails open={expanded} {...details} />
  </div>;
}

// How long an open row waits for the server's words after a match before asking for them itself.
const RESULT_WAIT_MS = 25_000;

// A match row opened up: the win chances (not played yet), how each pair has done together, every earlier meeting of
// these two pairs, and the AI's one-line guess (not played yet; written once per match, /api/match-insight).
// What each opened row last showed, so opening it again shows it at once at its full height (it still refreshes).
const insightCache = new Map<string, MatchInsight>();
const insightKey = (sessionId: string | null, matchNo: number, slots: readonly number[], namesBySlot: Record<number, string>, score: string) =>
  `${sessionId}:${matchNo}:${slots.map((slot) => namesBySlot[slot] ?? "").join(",")}:${score}`;

// Rows fetch their facts (and any AI words already written) while the browser is idle, so opening one grows it once to
// its full height instead of in steps as they arrive.
function usePrefetchInsight({ sessionId, matchNo, score, teamA, teamB, namesBySlot, people }: MatchDetailsProps) {
  const slots = [...teamA, ...teamB];
  const usernames = slots.map((slot) => people.get(namesBySlot[slot] ?? "")?.username);
  const cacheKey = insightKey(sessionId, matchNo, slots, namesBySlot, score);
  const names = usernames.join(",");
  useEffect(() => {
    if (!sessionId || !supabase || usernames.some((name) => !name) || insightCache.has(cacheKey)) return;
    const client = supabase;
    let cancelled = false;
    const run = async () => {
      const { data: { session } } = await client.auth.getSession();
      if (cancelled || !session?.access_token) return;
      const response = await fetch("/api/match-insight", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ sessionId, matchNo, a: usernames.slice(0, 2), b: usernames.slice(2), mode: "none" }) }).catch(() => null);
      const result = await response?.json().catch(() => null) as { insight?: MatchInsight } | null;
      if (!cancelled && response?.ok && result?.insight && !insightCache.has(cacheKey)) insightCache.set(cacheKey, result.insight);
    };
    // Spread out, after the screen has settled: one row at a time while the browser is idle.
    const delay = 600 + matchNo * 250;
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
    const timer = window.setTimeout(() => { if (idle) idle(() => void run(), { timeout: 2000 }); else void run(); }, delay);
    return () => { cancelled = true; window.clearTimeout(timer); };
    // names stands for the four usernames.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, matchNo, cacheKey, names]);
}

function MatchDetails({ ref, sessionId, matchNo, score, played, teamA, teamB, namesBySlot, people, eloByName }: { ref?: Ref<HTMLDivElement>; sessionId: string | null; matchNo: number; score: string; played: boolean; teamA: readonly [number, number]; teamB: readonly [number, number]; namesBySlot: Record<number, string>; people: Map<string, MatchPerson>; eloByName: Record<string, number> }) {
  const cacheKey = insightKey(sessionId, matchNo, [...teamA, ...teamB], namesBySlot, score);
  const [insight, setInsight] = useState<MatchInsight | null>(() => insightCache.get(cacheKey) ?? null);
  // The AI words already written when the row opened (kept, or read from the server with the facts) show at once with the
  // row; only words written while it is open play word by word, so nothing moves inside the row while it grows.
  const [known, setKnown] = useState<ReadonlySet<string>>(() => new Set([insight?.afterMatch, insight?.prediction].filter((text): text is string => Boolean(text))));
  const reveal = (text: string) => <RevealText text={text} animate={!known.has(text)} />;
  useEffect(() => { if (insight) insightCache.set(cacheKey, insight); }, [cacheKey, insight]);
  const afterMatchRef = useRef<string | null>(null);
  useEffect(() => { afterMatchRef.current = insight?.afterMatch ?? null; }, [insight]);
  const [predicting, setPredicting] = useState(false);
  const [failed, setFailed] = useState(false);
  const usernames = [...teamA, ...teamB].map((slot) => people.get(namesBySlot[slot] ?? "")?.username);
  const ready = Boolean(sessionId && supabase) && usernames.every(Boolean);
  const key = usernames.join(",");
  useEffect(() => {
    if (!ready || !supabase) return;
    const client = supabase;
    let cancelled = false;
    void (async () => {
      const { data: { session } } = await client.auth.getSession();
      if (!session?.access_token) return;
      const ask = async (mode: "none" | "predict" | "result") => {
        const response = await fetch("/api/match-insight", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ sessionId, matchNo, a: usernames.slice(0, 2), b: usernames.slice(2), mode }) }).catch(() => null);
        const result = await response?.json().catch(() => null) as { insight?: MatchInsight } | null;
        return response?.ok ? result?.insight ?? null : null;
      };
      // The facts first, so they show at once; then the AI: a guess before the match, congratulations once it is played.
      const facts = await ask("none");
      if (cancelled) return;
      if (facts) { setInsight(facts); setKnown((current) => new Set([...current, ...[facts.afterMatch, facts.prediction].filter((text): text is string => Boolean(text))])); }
      setFailed(false);
      const mode = facts?.result ? (facts.afterMatch ? null : "result") : played || facts?.prediction ? null : "predict";
      if (!mode) return;
      setPredicting(true);
      // Right after a save the server is already writing the words after the match (they arrive live); ask for them
      // here only if they have not come by then (the server was busy, or the row was opened much later).
      if (mode === "result") {
        await new Promise((resolve) => window.setTimeout(resolve, RESULT_WAIT_MS));
        if (cancelled || afterMatchRef.current) return;
      }
      const withAi = await ask(mode);
      if (cancelled) return;
      setPredicting(false);
      if (withAi) setInsight(withAi); else setFailed(true);
    })();
    return () => { cancelled = true; };
    // key stands for the four usernames; a saved (or changed) score reloads everything.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, sessionId, key, played, score]);

  // The AI's words are written on the server (the guess before the match, the words after it once the score is saved,
  // lib/ai-refresh.ts); show them as soon as they land, for everyone with this row open.
  const noteKeys = ready ? [`match:${sessionId}:${usernames.slice(0, 2).join("+")}|${usernames.slice(2).join("+")}`, `result:${sessionId}:${usernames.slice(0, 2).join("+")}|${usernames.slice(2).join("+")}`] : null;
  const noteKeysJoined = noteKeys?.join(",") ?? "";
  useEffect(() => {
    if (!supabase || !noteKeysJoined) return;
    const client = supabase;
    const [predictionKey, resultKey] = noteKeysJoined.split(",");
    const apply = (row: { key?: string; content?: string } | null, removed: boolean) => {
      if (!row?.key) return;
      const content = removed ? null : row.content || null;
      setInsight((current) => (current ? (row.key === resultKey ? { ...current, afterMatch: content } : row.key === predictionKey ? { ...current, prediction: content } : current) : current));
      if (row.key === resultKey && content) { setPredicting(false); setFailed(false); }
    };
    const listen = (key: string) => (change: { eventType: string; old: object; new: object }) => {
      const row = (change.eventType === "DELETE" ? change.old : change.new) as { key?: string; content?: string };
      apply({ ...row, key }, change.eventType === "DELETE");
    };
    const channel = client
      .channel(liveChannelName("match-notes-live"))
      .on("postgres_changes", { event: "*", schema: "public", table: "ai_notes", filter: `key=eq.${predictionKey}` }, listen(predictionKey))
      .on("postgres_changes", { event: "*", schema: "public", table: "ai_notes", filter: `key=eq.${resultKey}` }, listen(resultKey))
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [noteKeysJoined]);

  const record = (team: { names: string[]; together: { matches: number; wins: number } }) => `${team.names.join(" + ")}: ${team.together.matches ? `${team.together.wins}/${team.together.matches} thắng` : "chưa đánh chung"}`;
  const meetings = insight?.meetings ?? [];
  const winsA = meetings.filter((m) => m.aWon).length;
  const last = meetings[0];
  const result = played ? insight?.result ?? null : null;
  const winners = result ? (result.aWon ? insight!.teamA : insight!.teamB).names.join(" + ") : "";
  const winnerChance = result && result.chanceABefore !== null ? (result.aWon ? result.chanceABefore : 100 - result.chanceABefore) : null;
  return <div ref={ref} className="match-details" onClick={(event) => event.stopPropagation()}>
    {!played && <MatchOdds teamA={teamA} teamB={teamB} namesBySlot={namesBySlot} eloByName={eloByName} />}
    {insight && <dl className="match-facts">
      {result && <div><dt>Kết quả</dt><dd><b>{result.scoreA}-{result.scoreB}</b> · {winners} thắng{winnerChance !== null && winnerChance < 50 ? ` · ngược kèo (trước trận chỉ ${winnerChance}%)` : ""}</dd></div>}
      {!played && <div><dt>ELO đội</dt><dd>{insight.teamA.elo} – {insight.teamB.elo}</dd></div>}
      <div><dt>Khi đánh chung</dt><dd>{record(insight.teamA)} · {record(insight.teamB)}</dd></div>
      <div><dt>Đối đầu</dt><dd>{meetings.length ? `${meetings.length} lần gặp · ${winsA}–${meetings.length - winsA}${last ? ` · gần nhất ${last.scoreA}-${last.scoreB} (${last.date.slice(8, 10)}/${last.date.slice(5, 7)})` : ""}` : "Hai cặp chưa gặp nhau lần nào"}</dd></div>
    </dl>}
    {/* After the match: the AI's congratulations and comfort, with its guess from before kept below for comparison. */}
    {played && ready && (insight?.afterMatch || predicting || failed) && <p className={`match-guess${predicting && !insight?.afterMatch ? " is-busy" : ""}`}>
      <span className="app-icon app-icon-ai" aria-hidden="true" />
      <span>{insight?.afterMatch ? reveal(insight.afterMatch) : predicting ? "AI đang xem kết quả trận này…" : "Chưa có lời bình sau trận, mở lại sau ít phút nhé."}</span>
    </p>}
    {played && insight?.prediction && <p className="match-guess is-before"><span className="match-guess-label">Trước trận</span><span>{reveal(insight.prediction)}</span></p>}
    {!played && ready && (insight?.prediction || predicting || failed) && <p className={`match-guess${predicting && !insight?.prediction ? " is-busy" : ""}`}>
      <span className="app-icon app-icon-ai" aria-hidden="true" />
      <span>{insight?.prediction ? reveal(insight.prediction) : predicting ? "AI đang dự đoán trận này…" : "Chưa dự đoán được, mở lại sau ít phút nhé."}</span>
    </p>}
  </div>;
}

// Which schedule from the library this session uses, under the heading of steps 2 and 3.
function SchedulePick({ scenario }: { scenario?: ScheduleScenario | null }) {
  if (!scenario) return null;
  // "8 người · 4 Level 1 + 4 Level 2": each "N Level x" in its level's colour.
  const parts = scenario.title.split(/(\d+ Level [12])/);
  return <p className="schedule-pick">Lịch áp dụng: <b>{parts.map((part, index) => /Level [12]$/.test(part) ? <span key={index} className={`lv-text lv-${part.endsWith("1") ? 1 : 2}`}>{part}</span> : part)}</b> · {scenario.subtitle}</p>;
}
function Match({ match, i, namesBySlot }: { match: ScheduleMatch; i: number; namesBySlot?: Record<number, string> }) { const open = match.type === "MỞ"; return <article className="match schedule-match-card"><div className="match-top"><b><small>TRẬN </small>{String(i + 1).padStart(2, "0")}</b></div><div className="teams"><TeamPair team={match.teamA} namesBySlot={namesBySlot} open={open} /><strong>VS</strong><TeamPair team={match.teamB} namesBySlot={namesBySlot} open={open} /></div></article>; }
// Lịch thi đấu: every match in one list, each row showing both teams and the saved score (green for the winners, red
// for the losers). A row opens the match: admins enter, change or clear the score there; everyone else sees it.
function Results({ eloByName, header, monthClosed, scenario, onEditingChange, matches, drawn, people, scores, setScores, confirmedMatches, setConfirmedMatches, sessionId, canManageScores, onSaved }: { eloByName: Record<string, number>; header?: ReactNode; monthClosed?: string | null; scenario: ScheduleScenario; onEditingChange: (rows: number[]) => void; matches: ScheduleMatch[]; drawn: Record<string, number>; people: Map<string, MatchPerson>; scores: Record<number, [string, string]>; setScores: Dispatch<SetStateAction<Record<number, [string, string]>>>; confirmedMatches: Record<number, boolean>; setConfirmedMatches: Dispatch<SetStateAction<Record<number, boolean>>>; sessionId: string | null; canManageScores: boolean; onSaved: (completed: boolean) => void }) {
  const [openMatch, setOpenMatch] = useState<number | null>(null);
  // Rows whose details are open (win chances, pair records, meetings, the AI's guess).
  const [saving, setSaving] = useState<number | null>(null);
  const { toast, showToast, dismissToast } = useToast();
  const [clearing, setClearing] = useState<number | null>(null);
  const fitNamesRef = useFitNames<HTMLDivElement>();
  // While an admin has a match open, a refresh from the server leaves that match alone.
  useEffect(() => {
    onEditingChange(canManageScores && openMatch !== null ? [openMatch] : []);
  }, [openMatch, canManageScores, onEditingChange]);
  const namesBySlot = Object.fromEntries(Object.entries(drawn).map(([name, no]) => [no, name])) as Record<number, string>;
  const confirmedCount = Object.values(confirmedMatches).filter(Boolean).length;
  // The line-up by username, for the AI preview; only once every player of every match is known.
  const usernameOf = (slot: number) => people.get(namesBySlot[slot] ?? "")?.username;
  const lineup = matches.map((match) => ({ a: [usernameOf(match.teamA[0]), usernameOf(match.teamA[1])], b: [usernameOf(match.teamB[0]), usernameOf(match.teamB[1])] }));
  const lineupReady = Boolean(sessionId) && lineup.length > 0 && lineup.every((match) => [...match.a, ...match.b].every(Boolean));
  // Saves the score typed in the match window; true once it is stored.
  const saveMatch = async (match: ScheduleMatch, index: number, scoreAText: string, scoreBText: string) => {
    // Serialize score writes so monthly totals cannot lose updates.
    if (saving !== null) return false;
    if (!supabase || !sessionId) { showToast("Chưa có phiên Supabase để lưu kết quả."); return false; }
    const scoreA = Number(scoreAText);
    const scoreB = Number(scoreBText);
    setSaving(index);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch("/api/match-result", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ sessionId, matchNo: index + 1, matchType: match.type, teamA: match.teamA, teamB: match.teamB, scoreA, scoreB, totalMatches: matches.length }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string; completed?: boolean; eloUpdated?: boolean };
      if (!response.ok) { showToast(payload.error || "Không thể lưu kết quả trận."); return false; }
      setScores((current) => ({ ...current, [index]: [scoreAText, scoreBText] }));
      setConfirmedMatches((current) => ({ ...current, [index]: true }));
      if (payload.eloUpdated === false) showToast(`Đã lưu trận ${index + 1} (${scoreA}–${scoreB}) và BXH, nhưng ELO chưa cập nhật được. Lưu lại trận này để thử lại.`);
      else showToast(`Đã lưu trận ${index + 1} (${scoreA}–${scoreB}), BXH và ELO đã cập nhật.`, "success");
      onSaved(Boolean(payload.completed));
      return true;
    } catch {
      showToast("Không kết nối được máy chủ, điểm chưa được lưu.");
      return false;
    } finally {
      setSaving(null);
    }
  };
  // Takes a saved result back out (e.g. entered on the wrong match); the ranking and ELO follow.
  const clearMatch = async (index: number) => {
    if (saving !== null) return false;
    if (!supabase || !sessionId) { showToast("Chưa có phiên Supabase để lưu kết quả."); return false; }
    setSaving(index);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch("/api/match-result", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ sessionId, matchNo: index + 1, totalMatches: matches.length }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string; eloUpdated?: boolean };
      if (!response.ok) { showToast(payload.error || "Không thể xóa điểm trận này."); return false; }
      setScores((current) => {
        const remaining = { ...current };
        delete remaining[index];
        return remaining;
      });
      setConfirmedMatches((current) => ({ ...current, [index]: false }));
      if (payload.eloUpdated === false) showToast(`Đã xóa điểm trận ${index + 1} và cập nhật BXH, nhưng ELO chưa cập nhật được.`);
      else showToast(`Đã xóa điểm trận ${index + 1}, BXH và ELO đã cập nhật.`, "success");
      onSaved(false);
      return true;
    } catch {
      showToast("Không kết nối được máy chủ, điểm chưa được xóa.");
      return false;
    } finally {
      setSaving(null);
    }
  };
  const savedScore = (index: number): [string, string] => (confirmedMatches[index] ? scores[index] ?? ["", ""] : ["", ""]);
  return <section className="panel result-entry-panel combined-match-panel">{header}
    <div className="panel-head"><div><h2>Lịch thi đấu</h2><SchedulePick scenario={scenario} />{monthClosed && <p className="match-closed-line" role="status"><span className="ranking-closed-note" title="Tháng đã chốt BXH nên không thể nhập, sửa hay xóa tỉ số.">Đã chốt BXH {monthClosed.replace(/^Tháng (\d+), \d+$/, "tháng $1")} · chỉ xem tỉ số</span></p>}</div><span className="count-pill match-count-pill"><b>{confirmedCount}</b><small>/{matches.length} trận</small></span></div>
    {lineupReady && sessionId && <SessionPreviewCard key={`${sessionId}-${JSON.stringify(lineup)}`} sessionId={sessionId} lineup={lineup as { a: [string, string]; b: [string, string] }[]} />}
    <div className="result-list" ref={fitNamesRef}>{matches.map((match, i) => {
      const confirmed = Boolean(confirmedMatches[i]);
      const [scoreAText, scoreBText] = savedScore(i);
      const hasResultColor = confirmed && isScoreText(scoreAText) && isScoreText(scoreBText) && Number(scoreAText) !== Number(scoreBText);
      const resultClassName = hasResultColor ? (Number(scoreAText) > Number(scoreBText) ? " result-a-wins" : " result-b-wins") : "";
      const open = match.type === "MỞ";
      return <MatchRow key={i} index={i} className={"result-row schedule-result-row match-result-row match-open-row " + (confirmed ? "confirmed" : "") + resultClassName} label={`Trận ${i + 1}${confirmed ? `, tỉ số ${scoreAText}–${scoreBText}` : ", chưa có điểm"}`} onOpenMatch={setOpenMatch}
        details={{ sessionId, matchNo: i + 1, score: confirmed ? `${scoreAText}-${scoreBText}` : "", played: confirmed, teamA: match.teamA, teamB: match.teamB, namesBySlot, people, eloByName }}>
        <div className="match-result-team match-result-team-a"><TeamPair team={match.teamA} namesBySlot={namesBySlot} open={open} people={people} /></div>
        <div className="match-score-controls" aria-hidden="true"><input readOnly disabled tabIndex={-1} value={scoreAText} /><em>:</em><input readOnly disabled tabIndex={-1} value={scoreBText} /></div>
        <div className="match-result-team match-result-team-b"><TeamPair team={match.teamB} namesBySlot={namesBySlot} open={open} people={people} /></div>
      </MatchRow>;
    })}</div><Toast toast={toast} onClose={dismissToast} />
    <Presence show={openMatch !== null}>{openMatch !== null && matches[openMatch] && <MatchModal key={openMatch} sessionId={sessionId} eloByName={eloByName} index={openMatch} match={matches[openMatch]} namesBySlot={namesBySlot} people={people} saved={savedScore(openMatch)} confirmed={Boolean(confirmedMatches[openMatch])} canManage={canManageScores} saving={saving === openMatch} showToast={showToast} onClose={() => setOpenMatch(null)} onSave={async (a, b) => { if (await saveMatch(matches[openMatch], openMatch, a, b)) setOpenMatch(null); }} onClear={() => setClearing(openMatch)} />}</Presence>
    <Presence show={clearing !== null}>{clearing !== null && <ConfirmActionModal title={`Xóa điểm trận ${clearing + 1}?`} message={`Kết quả ${savedScore(clearing).join("–")} sẽ bị xóa, trận trở về chưa có điểm. BXH, ELO và Phong độ được tính lại ngay.`} confirmLabel="Xóa điểm" cancelLabel="Hủy" onCancel={() => setClearing(null)} onConfirm={async () => { const index = clearing; setClearing(null); if (await clearMatch(index)) setOpenMatch(null); }} />}</Presence>
  </section>;
}

// One match, opened from Lịch thi đấu: the two teams face each other in their celebration pictures (or avatars), the
// score between them. Admins type the score here (the keyboard only opens when a score box is tapped), save it or
// clear it; everyone else just sees it. Winners glow green, losers red, as on the row.
function MatchModal({ index, match, namesBySlot, people, saved, confirmed, canManage, saving, showToast, onClose, onSave, onClear, sessionId, eloByName }: { sessionId: string | null; eloByName: Record<string, number>; index: number; match: ScheduleMatch; namesBySlot: Record<number, string>; people: Map<string, MatchPerson>; saved: [string, string]; confirmed: boolean; canManage: boolean; saving: boolean; showToast: (message: string) => void; onClose: () => void; onSave: (scoreA: string, scoreB: string) => void; onClear: () => void }) {
  const levelTwoFirstSlot = useLevelTwoFirstSlot();
  const [draft, setDraft] = useState<[string, string]>(saved);
  const [red, setRed] = useState({ a: false, b: false });
  const [detailsOpen, setDetailsOpen] = useState(true);
  const shown = canManage ? draft : saved;
  const winner = confirmed && isScoreText(saved[0]) && isScoreText(saved[1]) && Number(saved[0]) !== Number(saved[1]) ? (Number(saved[0]) > Number(saved[1]) ? "a" : "b") : null;
  const change = (box: 0 | 1, value: string) => {
    const next: [string, string] = box === 0 ? [value, draft[1]] : [draft[0], value];
    setDraft(next);
    const wrong = value !== "" && !isScoreText(value);
    setRed((current) => ({ ...current, [box === 0 ? "a" : "b"]: wrong }));
    if (wrong) showToast(SCORE_FORMAT_ERROR);
  };
  const save = () => {
    const entryError = scoreEntryError(draft[0], draft[1]);
    if (entryError) {
      showToast(confirmed && draft[0] === "" && draft[1] === "" ? "Muốn bỏ kết quả trận này, bấm Xóa điểm." : entryError);
      const bothValid = isScoreText(draft[0]) && isScoreText(draft[1]);
      setRed({ a: bothValid || !isScoreText(draft[0]), b: bothValid || !isScoreText(draft[1]) });
      return;
    }
    onSave(draft[0], draft[1]);
  };
  const team = (side: "a" | "b") => {
    const slots = side === "a" ? match.teamA : match.teamB;
    return <div className={`mm-team mm-team-${side}` + (winner ? (winner === side ? " is-win" : " is-lose") : "")}><span className="mm-team-label">ĐỘI {side.toUpperCase()}</span>{slots.map((slot) => {
      const name = namesBySlot[slot];
      const person = name ? people.get(name) : undefined;
      const art = person ? cardArtUrl(person.username) : null;
      return <div className="mm-player" key={slot} style={{ "--avatar-color": person?.color || "#6846e8" } as CSSProperties}>
        <span className="mm-figure"><i className="mm-glow" aria-hidden="true" />{art ? <img src={art} alt="" decoding="async" /> : person ? <span className={avatarClassName("avatar", person)} style={avatarStyle(person)}>{person.initials}</span> : <span className="mm-slot-no">{slot}</span>}</span>
        <span className="mm-name"><b className={`mm-no ${match.type === "MỞ" ? "level-open" : `level-${slotLevel(slot, levelTwoFirstSlot)}`}`}>{slot}</b> - {name ?? `Số ${slot}`}</span>
      </div>;
    })}</div>;
  };
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Trận ${index + 1}`} {...backdropDismissProps(onClose)}>
    <section className="match-modal">
      <button type="button" className="modal-close" onClick={onClose} aria-label="Đóng">×</button>
      <div className="mm-head"><p className="eyebrow">TRẬN {String(index + 1).padStart(2, "0")}</p><h2>{confirmed ? "Kết quả trận đấu" : canManage ? "Nhập tỉ số" : "Chưa có kết quả"}</h2></div>
      <div className="mm-content">
        <div className="mm-board">
          {team("a")}
          <div className="mm-mid">
            <b className="mm-vs" aria-hidden="true">VS</b>
            <div className="mm-score">
              {canManage
                ? <><input inputMode="numeric" autoComplete="off" placeholder="–" aria-label={`Điểm đội A trận ${index + 1}`} className={red.a ? "score-invalid" : undefined} aria-invalid={red.a} value={shown[0]} onChange={(event) => change(0, event.target.value)} /><em>:</em><input inputMode="numeric" autoComplete="off" placeholder="–" aria-label={`Điểm đội B trận ${index + 1}`} className={red.b ? "score-invalid" : undefined} aria-invalid={red.b} value={shown[1]} onChange={(event) => change(1, event.target.value)} /></>
                : <><b>{shown[0] || "–"}</b><em>:</em><b>{shown[1] || "–"}</b></>}
            </div>
          </div>
          {team("b")}
        </div>
        {/* The same details as the row's: chances, pair records, meetings and the AI's guess; they open and close smoothly. */}
        <div className="mm-details-block">
        <button type="button" className={`mm-details-toggle${detailsOpen ? " is-open" : ""}`} aria-expanded={detailsOpen} onClick={() => setDetailsOpen((open) => !open)}>
          {detailsOpen ? "Thu gọn chi tiết" : "Xem chi tiết trận"}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        <RowDetails open={detailsOpen} sessionId={sessionId} matchNo={index + 1} score={confirmed ? saved.join("-") : ""} played={confirmed} teamA={match.teamA} teamB={match.teamB} namesBySlot={namesBySlot} people={people} eloByName={eloByName} />
        </div>
      </div>
      {canManage && <div className="editor-actions mm-actions">
        {confirmed ? <button type="button" className="soft-btn member-avatar-remove" disabled={saving} onClick={onClear}>Xóa điểm</button> : <button type="button" className="soft-btn" disabled={saving} onClick={onClose}>Hủy</button>}
        <button type="button" className="primary" disabled={saving} onClick={save}>{saving ? "Đang lưu…" : "Lưu"}</button>
      </div>}
    </section>
  </div>;
}
// Home: the latest month's champion, beside or under the next session. The card replays the celebration.
function HomeChampionCard({ champion, monthLabel: label, onCelebrate }: { champion?: RankingRow; monthLabel: string; onCelebrate: () => void }) {
  const month = label.replace(", ", "/").replace("Tháng ", "THÁNG ");
  const back = <span className="cc-back" aria-hidden="true"><i className="cc-sweep" /><i className="cc-sweep second" /><i className="cc-spark s1" /><i className="cc-spark s2" /><i className="cc-spark s3" /><i className="cc-spark s4" /><i className="cc-shine" /></span>;
  if (!champion) return <section className="champion-card is-empty">
    {back}
    <div className="champion-card-main"><span className="cc-avatar champion-card-trophy"><AppIcon name="trophy" /></span><span className="cc-text"><span className="cc-pill"><AppIcon name="trophy" /> Nhà vô địch</span><b className="cc-name">Chưa có</b><span>Nhà vô địch được vinh danh khi tháng đầu tiên khép lại.</span></span></div>
  </section>;
  const diff = `${champion.pointDiff > 0 ? "+" : ""}${champion.pointDiff}`;
  const art = cardArtUrl(champion.username);
  return <section className={"champion-card" + (art ? " has-art" : "")}>
    {back}
    {art && <span className="cc-figure" aria-hidden="true"><i className="cc-figure-glow" /><img src={art} alt="" decoding="async" onError={(event) => { event.currentTarget.closest(".champion-card")?.classList.remove("has-art"); event.currentTarget.parentElement?.remove(); }} /></span>}
    <button type="button" className="champion-card-main" aria-label={`Chúc mừng nhà vô địch ${champion.name}, ${label}`} onClick={onCelebrate}>
      <span className="cc-avatar">
        <i className="cc-halo" aria-hidden="true" />
        <span className={avatarClassName("avatar", champion)} style={avatarStyle(champion)}>{champion.initials}</span>
        <span className="cc-crown" aria-hidden="true"><AppIcon name="crown" /></span>
      </span>
      <span className="cc-text">
        <span className="cc-pill"><AppIcon name="trophy" />Nhà vô địch</span>
        <small className="cc-month">{month}</small>
        <b className="cc-name" style={{ ["--cc-name-len" as string]: [...champion.name].length } as CSSProperties}>{champion.name}</b>
      </span>
      <span className="cc-stats">
        <span><b>{champion.points}</b><small>Điểm</small></span>
        <span><b>{diff}</b><small>Hiệu số</small></span>
        <span><b>{champion.matches}</b><small>Trận</small></span>
      </span>
    </button>
  </section>;
}

// Xếp hạng › Bảng vàng: every month's champion with its runners-up, newest first. A month opens its full ranking.
function HallOfFame({ entries, onOpenMonth, members }: { entries: HallOfFameEntry[]; onOpenMonth: (label: string) => void; members: Member[] }) {
  // Two tabs: the monthly champions, and the personal badges (app/ui/badges.tsx).
  const [hallTab, setHallTab] = useState<"champions" | "badges">("champions");
  const hallTabsRef = useSlidingIndicator<HTMLDivElement>(hallTab);
  const titles = new Map<string, number>();
  // Which title this is for the champion, counted from the oldest month up.
  const titleNumber = new Map<string, number>();
  [...entries].reverse().forEach((entry) => {
    const winner = entry.rows[0];
    if (!winner) return;
    const key = winner.username || winner.name;
    titles.set(key, (titles.get(key) ?? 0) + 1);
    titleNumber.set(entry.month, titles.get(key) ?? 1);
  });
  return <section className="hall-page">
    <PageHero
      eyebrow="HALL OF FAME"
      title="Bảng vàng thành tích"
      description="Nơi vinh danh những nhà vô địch của CLB qua từng tháng, và những danh hiệu cá nhân mà anh em đã giành được."
    />
    <div ref={hallTabsRef} className="page-tabs hall-tabs" role="tablist" aria-label="Bảng vàng">
      {([["champions", "Nhà vô địch"], ["badges", "Danh hiệu cá nhân"]] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={hallTab === key} className={hallTab === key ? "active" : ""} onClick={() => setHallTab(key)}>{label}</button>)}
      <i className="slide-indicator" aria-hidden="true" />
    </div>
    {hallTab === "badges" ? <BadgeBoard avatarOf={(username) => { const person = members.find((member) => member.username === username); return person ? <span className={avatarClassName("avatar small", person)} style={avatarStyle(person)}>{person.initials}</span> : null; }} /> : entries.length === 0 ? <section className="panel hall-empty"><AppIcon name="trophy" /><b>Bảng vàng còn trống</b><p>Nhà vô địch đầu tiên sẽ có tên ở đây khi tháng đầu tiên khép lại.</p></section> : <div className="hall-list">
      {entries.map((entry, index) => {
        const [winner, ...runners] = entry.rows;
        if (!winner) return null;
        const title = titleNumber.get(entry.month) ?? 1;
        const diff = (value: number) => `${value > 0 ? "+" : ""}${value}`;
        return <article className={"panel hall-month" + (index === 0 ? " is-latest" : "")} key={entry.month}>
          <div className="hall-month-head">
            {index === 0 && <span className="hall-month-badge"><span className="hall-badge-long">Tháng hiện tại</span><span className="hall-badge-short">Hiện tại</span></span>}
            <span className="hall-month-label">{entry.label.toUpperCase()}</span>
            <button type="button" className="hall-month-open" onClick={() => onOpenMonth(entry.label)}>Xem BXH</button>
          </div>
          <div className="hall-month-body">
            <div className="hall-champion">
              <span className="hall-champion-avatar">
                {index === 0 && <i className="hall-laurel" aria-hidden="true" />}
                <span className={avatarClassName("avatar", winner)} style={avatarStyle(winner)}>{winner.initials}</span>
                <span className="hall-crown"><AppIcon name="crown" /></span>
              </span>
              <span className="hall-champion-text">
                <small><AppIcon name="trophy" /> Nhà vô địch{title > 1 ? ` · lần ${title}` : ""}</small>
                <b>{winner.name}</b>
                <span><span className="hall-stat">{winner.points} điểm</span> · <span className="hall-stat">{diff(winner.pointDiff)} hiệu số</span></span>
              </span>
            </div>
            {runners.map((row, place) => <div key={row.username || row.name} className={`hall-runner rank-${place + 2}`}>
              <small>{place === 0 ? "Giải nhì" : "Giải ba"}</small>
              <span className="hall-runner-who">
                <span className="hall-runner-avatar"><span className={avatarClassName("avatar small", row)} style={avatarStyle(row)}>{row.initials}</span></span>
                <b>{row.name}</b>
              </span>
              <span className="hall-runner-score">{row.points} điểm · {diff(row.pointDiff)}</span>
            </div>)}
          </div>
        </article>;
      })}
    </div>}
  </section>;
}

function LiveRankingSnapshot({ rows, month }: { rows: RankingRow[]; month: string }) {
  const hasRankingData = rows.some((row) => !row.placeholder && row.matches > 0);
  const completedMatches = Math.floor(rows.reduce((total, row) => total + row.matches, 0) / 4);
  return <section className="panel live-ranking-panel" aria-label={`Bảng xếp hạng theo tuần ${month}`}>
    <div className="panel-head"><div><h2>Bảng xếp hạng theo tuần</h2></div><span className="count-pill weekly-count-pill"><b>{completedMatches}</b><small>trận đã tính</small></span></div>
    <div className="rank-table live-rank-table"><div className="rank-head rank-columns"><span>Vị trí</span><span>Thành viên</span><span>Điểm</span><span>Điểm thắng</span><span>Điểm thua</span><span>Hiệu số</span><span>Số trận</span></div>{rows.length ? rows.map((row, i) => {
      const isTopRank = hasRankingData && i < 3;
      return <div className={"rank-row rank-columns " + (isTopRank ? "top-rank top-" + (i + 1) : "")} key={row.name}><b className={isTopRank ? "medal m" + i : "rank-number"}>{i + 1}</b><div className="person"><div className={avatarClassName("avatar small", row)} style={avatarStyle(row)}>{row.initials}</div><b>{row.name}</b><span className={`level level-chip-${row.level === 1 ? 1 : 2}`}>L{row.level}</span></div><b className="point-value">{row.points}</b><span>{row.pointsWon}</span><span>{row.pointsLost}</span><span className={row.pointDiff >= 0 ? "positive" : "negative"}>{row.pointDiff > 0 ? "+" : ""}{row.pointDiff}</span><span>{row.matches}</span><div className="rank-mobile-stats" aria-hidden="true"><span><em>Thắng</em><b>{row.pointsWon}</b></span><span><em>Thua</em><b>{row.pointsLost}</b></span><span><em>Hiệu</em><b className={row.pointDiff >= 0 ? "positive" : "negative"}>{row.pointDiff > 0 ? "+" : ""}{row.pointDiff}</b></span><span><em>Trận</em><b>{row.matches}</b></span></div></div>;
    }) : <div className="empty-ranking">Chưa có dữ liệu BXH cho tháng hiện tại.</div>}</div>
  </section>;
}
function fillRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
}
const rankingMonthForFile = (label: string) => {
  const date = monthDateFromLabel(label);
  if (!date) return { display: label, file: label.replace(/[\\/:*?"<>|]/g, "-") };
  const monthText = String(date.getMonth() + 1).padStart(2, "0");
  return { display: `Tháng ${monthText}/${date.getFullYear()}`, file: `${monthText}-${date.getFullYear()}` };
};
// ELO with one decimal, as on the ELO page; shown for information only (never used for the order).
const formatElo = (value?: number) => (typeof value === "number" ? value.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "—");

const loadCanvasImage = (src: string) => new Promise<HTMLImageElement | null>((resolve) => {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.onload = () => resolve(image);
  image.onerror = () => resolve(null);
  image.src = src;
});

// Downloaded images follow the theme the member is using.
const bodyFont = `"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", sans-serif`;
const numberFont = `"JetBrains Mono", ui-monospace, monospace`;
const headingFont = `"Bricolage Grotesque", "Be Vietnam Pro", sans-serif`;
// Level colours in the saved images follow app/levels.css: Level 1 purple, Level 2 blue.
const imagePalette = () => (document.documentElement.dataset.theme === "dark" ? {
  page: ["#241d13", "#18150f", "#120f0b"], glow: "255, 170, 0", glowAlpha: 0.22,
  eyebrow: "#ffc83d", title: "#fffaf0", card: "#24211b", cardShadow: "rgba(0, 0, 0, 0.4)", head: "#2d2920",
  line: "rgba(255, 255, 255, 0.08)", headText: "rgba(255, 250, 240, 0.68)", footer: "rgba(255, 250, 240, 0.58)",
  cell: "#e6e0d4", positive: "#62dfa6", negative: "#ff978c", elo: "#ddd3bc", emptySlot: "rgba(255, 255, 255, 0.24)",
  avatarShadow: "rgba(0, 0, 0, 0.4)", blankBack: "#3a352b", blankShape: "#8a8274", tintAlpha: 0.2,
  podium: [{ tint: "255, 183, 0", points: "#ffc83d" }, { tint: "150, 165, 190", points: "#cdd6e4" }, { tint: "206, 126, 68", points: "#eeaf80" }],
  levels: [{ tint: "167, 139, 250", points: "#c4b5fd" }, { tint: "96, 165, 250", points: "#93c5fd" }],
  levelChips: [{ back: "rgba(167, 139, 250, 0.22)", ink: "#c4b5fd" }, { back: "rgba(96, 165, 250, 0.2)", ink: "#93c5fd" }],
} : {
  page: ["#fffdf8", "#faf8f3", "#f7f3ea"], glow: "255, 183, 0", glowAlpha: 0.14,
  eyebrow: "#b67500", title: "#17140f", card: "#ffffff", cardShadow: "rgba(35, 28, 18, 0.06)", head: "#faf7f0",
  line: "rgba(30, 25, 18, 0.08)", headText: "rgba(74, 62, 44, 0.62)", footer: "rgba(61, 53, 40, 0.55)",
  cell: "#3d3528", positive: "#1f8a5b", negative: "#c2413b", elo: "#6b5a3a", emptySlot: "rgba(61, 53, 40, 0.22)",
  avatarShadow: "rgba(35, 28, 18, 0.12)", blankBack: "#ece7dd", blankShape: "#a79f92", tintAlpha: 0.13,
  podium: [{ tint: "255, 183, 0", points: "#b87900" }, { tint: "126, 138, 160", points: "#5d6878" }, { tint: "196, 116, 58", points: "#a85a24" }],
  levels: [{ tint: "124, 58, 237", points: "#7c3aed" }, { tint: "37, 99, 235", points: "#2563eb" }],
  levelChips: [{ back: "rgba(124, 58, 237, 0.13)", ink: "#7c3aed" }, { back: "rgba(37, 99, 235, 0.12)", ink: "#2563eb" }],
});
type ImagePalette = ReturnType<typeof imagePalette>;
async function loadImageFonts() {
  await Promise.all([
    document.fonts?.load(`800 15px "Be Vietnam Pro"`),
    document.fonts?.load(`700 26px "JetBrains Mono"`),
    document.fonts?.load(`750 30px "Bricolage Grotesque"`),
  ]).catch(() => undefined);
  await document.fonts?.ready.catch(() => undefined);
}
function createImageCanvas(width: number, height: number, palette: ImagePalette) {
  const ratio = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(ratio, ratio);
  ctx.textBaseline = "middle";
  const page = ctx.createLinearGradient(0, 0, 0, height);
  palette.page.forEach((color, index) => page.addColorStop([0, 0.44, 1][index], color));
  ctx.fillStyle = page;
  ctx.fillRect(0, 0, width, height);
  const glow = ctx.createRadialGradient(width * 0.18, height * 0.06, 0, width * 0.18, height * 0.06, Math.max(width, height) * 0.28);
  glow.addColorStop(0, `rgba(${palette.glow}, ${palette.glowAlpha})`);
  glow.addColorStop(1, `rgba(${palette.glow}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}
function drawImageTitle(ctx: CanvasRenderingContext2D, title: string, x: number, palette: ImagePalette) {
  ctx.textAlign = "left";
  ctx.fillStyle = palette.eyebrow;
  ctx.font = `800 12px ${bodyFont}`;
  ctx.letterSpacing = "1.5px";
  ctx.fillText("ANH EM IT BADMINTON", x + 4, 40);
  ctx.letterSpacing = "0px";
  ctx.fillStyle = palette.title;
  ctx.font = `750 32px ${headingFont}`;
  ctx.fillText(title, x + 2, 76);
}
// Leaves the context clipped to the card: restore after drawing its rows.
function drawImageCard(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, headH: number, palette: ImagePalette) {
  ctx.save();
  ctx.shadowColor = palette.cardShadow;
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = palette.card;
  fillRoundRect(ctx, x, y, w, h, 18);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 18);
  ctx.clip();
  ctx.fillStyle = palette.head;
  ctx.fillRect(x, y, w, headH);
  ctx.fillStyle = palette.line;
  ctx.fillRect(x, y + headH - 1, w, 1);
}
function drawImageRow(ctx: CanvasRenderingContext2D, x: number, w: number, y: number, h: number, top: ImagePalette["podium"][number] | null, divider: boolean, palette: ImagePalette) {
  if (top) {
    const tint = ctx.createLinearGradient(x, 0, x + w, 0);
    tint.addColorStop(0, `rgba(${top.tint}, ${palette.tintAlpha})`);
    tint.addColorStop(0.7, `rgba(${top.tint}, 0.02)`);
    tint.addColorStop(1, `rgba(${top.tint}, 0.02)`);
    ctx.fillStyle = tint;
    ctx.fillRect(x, y, w, h);
  }
  if (divider) {
    ctx.fillStyle = palette.line;
    ctx.fillRect(x, y + h - 1, w, 1);
  }
}
// As in the app (app/rank-badges.css): a 36px medal for the podium, otherwise the plain number, no circle behind it.
function drawImageRank(ctx: CanvasRenderingContext2D, medal: HTMLImageElement | null, rank: number, x: number, mid: number, palette: ImagePalette, ink?: string) {
  if (medal) {
    ctx.drawImage(medal, x - 18, mid - 18, 36, 36);
    return;
  }
  ctx.fillStyle = ink ?? palette.title;
  ctx.font = `800 16px ${bodyFont}`;
  ctx.textAlign = "center";
  ctx.fillText(String(rank), x, mid + 0.5);
}
// Avatar (or the blank one), name and Level pill.
function drawImageMember(ctx: CanvasRenderingContext2D, avatar: HTMLImageElement | null, name: string, level: number, x: number, mid: number, palette: ImagePalette) {
  ctx.save();
  ctx.shadowColor = palette.avatarShadow;
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  if (avatar) {
    ctx.drawImage(avatar, x, mid - 15, 30, 30);
  } else {
    ctx.fillStyle = palette.blankBack;
    ctx.beginPath();
    ctx.arc(x + 15, mid, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.clip();
    ctx.fillStyle = palette.blankShape;
    ctx.beginPath();
    ctx.arc(x + 15, mid - 4, 5.4, 0, Math.PI * 2);
    ctx.arc(x + 15, mid + 15, 10.5, Math.PI, 0);
    ctx.fill();
  }
  ctx.restore();
  ctx.textAlign = "left";
  ctx.fillStyle = palette.title;
  ctx.font = `800 15px ${bodyFont}`;
  ctx.letterSpacing = "-0.14px";
  const nameX = x + 40;
  ctx.fillText(name, nameX, mid + 0.5);
  const nameWidth = ctx.measureText(name).width;
  ctx.letterSpacing = "0px";
  // The Level chip in its Level's colour, as in the app (app/levels.css): L1 purple, L2 blue, no outline.
  const pillLabel = `L${level === 1 ? 1 : 2}`;
  const chip = palette.levelChips[level === 1 ? 0 : 1];
  ctx.font = `900 8px ${bodyFont}`;
  const pillW = ctx.measureText(pillLabel).width + 14;
  const pillX = nameX + nameWidth + 10;
  ctx.fillStyle = chip.back;
  fillRoundRect(ctx, pillX, mid - 9, pillW, 18, 9);
  ctx.fillStyle = chip.ink;
  ctx.textAlign = "center";
  ctx.fillText(pillLabel, pillX + pillW / 2, mid + 0.5);
}
function drawImageFooter(ctx: CanvasRenderingContext2D, x: number, width: number, height: number, palette: ImagePalette) {
  ctx.fillStyle = palette.footer;
  ctx.font = `600 12px ${bodyFont}`;
  ctx.textAlign = "left";
  ctx.fillText(`Xuất lúc ${new Date().toLocaleString("vi-VN")}`, x + 4, height - 26);
  ctx.textAlign = "right";
  ctx.fillText("anh-em-it-badminton.vercel.app", width - x - 4, height - 26);
}
function saveImage(canvas: HTMLCanvasElement, fileName: string) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.rel = "noopener";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 1500);
  }, "image/png", 0.96);
}

// Draws the monthly ranking exactly like the desktop BXH table in the app (same columns, colours,
// medals, avatars, Level pills and form icons), at a fixed 1200px width whatever device saves it.
async function downloadRankingImage(month: string, rows: RankingRow[], form: FormByUsername, elo: Record<string, number>) {
  if (typeof document === "undefined") return;
  await loadImageFonts();
  const palette = imagePalette();

  const visibleRows: RankingRow[] = rows.length ? rows : [{ name: "Chưa có dữ liệu", initials: "—", level: 2, points: 0, pointsWon: 0, pointsLost: 0, pointDiff: 0, matches: 0, color: "#b8760e", placeholder: true }];
  const hasRankingData = visibleRows.some((row) => !row.placeholder && row.matches > 0);
  const [medals, winIcon, lossIcon, avatars] = await Promise.all([
    Promise.all([1, 2, 3].map((rank) => loadCanvasImage(`/app-icons/rank-${rank}.png?v=ranking-medals-nobg-20260904`))),
    loadCanvasImage("/app-icons/form-win.png?v=form-icons-20261011"),
    loadCanvasImage("/app-icons/form-loss.png?v=form-icons-20261011"),
    Promise.all(visibleRows.map((row) => (hasAvatarArt(row.username) ? loadCanvasImage(avatarImageUrl(row.username)!) : Promise.resolve(null)))),
  ]);

  // Layout (CSS px, mirrors ranking-table-header.css at desktop width).
  const width = 1200;
  const cardX = 24;
  const cardW = width - cardX * 2;
  const cardY = 112;
  const headH = 36;
  const rowHeights = visibleRows.map((_, index) => (hasRankingData && index < 3 ? 69 : 60));
  const cardH = headH + rowHeights.reduce((sum, h) => sum + h, 0);
  const height = cardY + cardH + 58;
  const fixed = [56, 70, 86, 82, 76, 70, 84, 116];
  const gap = 10;
  const innerX = cardX + 1 + 20;
  const innerW = cardW - 2 - 40;
  const nameW = innerW - fixed.reduce((sum, w) => sum + w, 0) - gap * 8;
  const widths = [fixed[0], nameW, ...fixed.slice(1)];
  const columns = widths.map((w, index) => ({ x: innerX + widths.slice(0, index).reduce((sum, value) => sum + value + gap, 0), w }));
  const center = (index: number) => columns[index].x + columns[index].w / 2;

  const image = createImageCanvas(width, height, palette);
  if (!image) return;
  const { canvas, ctx } = image;

  // Title.
  const { display, file } = rankingMonthForFile(month);
  drawImageTitle(ctx, `Bảng xếp hạng ${display.replace(/^Tháng/, "tháng")}`, cardX, palette);

  drawImageCard(ctx, cardX, cardY, cardW, cardH, headH, palette);
  ctx.fillStyle = palette.headText;
  ctx.font = `800 10.5px ${bodyFont}`;
  ctx.letterSpacing = "0.735px";
  ["Vị trí", "Thành viên", "Điểm", "Điểm thắng", "Điểm thua", "Hiệu số", "Số trận", "ELO", "Phong độ"].forEach((label, index) => {
    ctx.textAlign = index === 1 ? "left" : "center";
    ctx.fillText(label.toUpperCase(), index === 1 ? columns[1].x : center(index), cardY + headH / 2 + 0.5);
  });
  ctx.letterSpacing = "0px";

  // Member rows.
  let y = cardY + headH;
  visibleRows.forEach((row, index) => {
    const h = rowHeights[index];
    const mid = y + h / 2;
    const top = hasRankingData && index < 3 ? palette.podium[index] : null;
    drawImageRow(ctx, cardX, cardW, y, h, top, index < visibleRows.length - 1, palette);

    // Rank: medal for the podium, numbered circle otherwise.
    drawImageRank(ctx, top ? medals[index] : null, index + 1, center(0), mid, palette);

    // Avatar, name and Level pill.
    const avatarX = columns[1].x;
    drawImageMember(ctx, avatars[index], row.name, row.level, avatarX, mid, palette);

    // Numbers.
    ctx.textAlign = "center";
    ctx.fillStyle = top ? top.points : palette.title;
    ctx.font = top ? `700 26px ${numberFont}` : `700 19px ${numberFont}`;
    ctx.fillText(String(row.points), center(2), mid + 1);
    ctx.font = `700 14px ${bodyFont}`;
    ctx.fillStyle = palette.cell;
    ctx.fillText(String(row.pointsWon), center(3), mid + 0.5);
    ctx.fillText(String(row.pointsLost), center(4), mid + 0.5);
    ctx.fillStyle = row.pointDiff >= 0 ? palette.positive : palette.negative;
    ctx.fillText(`${row.pointDiff > 0 ? "+" : ""}${row.pointDiff}`, center(5), mid + 0.5);
    ctx.fillStyle = palette.cell;
    ctx.fillText(String(row.matches), center(6), mid + 0.5);
    ctx.fillStyle = palette.elo;
    ctx.font = `700 14px ${numberFont}`;
    ctx.fillText(formatElo(row.username ? elo[row.username] : undefined), center(7), mid + 0.5);

    // Form: last four results, oldest → newest, empty dashed slots when fewer.
    const recent = [...((row.username && form[row.username]) || [])].slice(0, 4).reverse();
    const badge = 22;
    const badgeGap = 4;
    const startX = center(8) - (badge * 4 + badgeGap * 3) / 2;
    for (let slot = 0; slot < 4; slot += 1) {
      const bx = startX + slot * (badge + badgeGap);
      const entry = recent[slot];
      const icon = entry ? (entry.result === "W" ? winIcon : lossIcon) : null;
      if (icon) {
        ctx.drawImage(icon, bx, mid - badge / 2, badge, badge);
      } else if (entry) {
        ctx.fillStyle = entry.result === "W" ? "#1f9d55" : "#d64545";
        ctx.beginPath();
        ctx.arc(bx + badge / 2, mid, badge / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = `800 10.5px ${bodyFont}`;
        ctx.fillText(entry.result, bx + badge / 2, mid + 0.5);
      } else {
        ctx.save();
        ctx.setLineDash([2.5, 2.5]);
        ctx.strokeStyle = palette.emptySlot;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(bx + badge / 2, mid, badge / 2 - 0.75, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.textAlign = "left";
    y += h;
  });
  ctx.restore();

  drawImageFooter(ctx, cardX, width, height, palette);

  saveImage(canvas, `Bảng xếp hạng tháng ${file}.png`);
}

// The ELO table as an image, in the same style as the ranking one.
async function downloadEloImage(rows: EloRankingRow[]) {
  if (typeof document === "undefined") return;
  await loadImageFonts();
  const palette = imagePalette();
  const sorted = [...rows].sort((a, b) => a.rank - b.rank);
  const avatars = await Promise.all(sorted.map((row) => (hasAvatarArt(row.username) ? loadCanvasImage(avatarImageUrl(row.username)!) : Promise.resolve(null))));
  const width = 900;
  const cardX = 24;
  const cardW = width - cardX * 2;
  const cardY = 112;
  const headH = 36;
  const rowHeights = sorted.map(() => 60);
  const cardH = headH + rowHeights.reduce((sum, h) => sum + h, 0);
  const height = cardY + cardH + 58;
  const rankX = cardX + 48;
  const memberX = cardX + 96;
  const eloX = cardX + cardW - 280;
  const matchesX = cardX + cardW - 150;
  const levelX = cardX + cardW - 56;

  const image = createImageCanvas(width, height, palette);
  if (!image) return;
  const { canvas, ctx } = image;
  drawImageTitle(ctx, "Bảng ELO thành viên", cardX, palette);
  drawImageCard(ctx, cardX, cardY, cardW, cardH, headH, palette);
  ctx.fillStyle = palette.headText;
  ctx.font = `800 10.5px ${bodyFont}`;
  ctx.letterSpacing = "0.735px";
  ([["HẠNG", rankX], ["THÀNH VIÊN", memberX], ["ELO", eloX], ["SỐ TRẬN", matchesX], ["LEVEL", levelX]] as const).forEach(([label, x]) => {
    ctx.textAlign = label === "THÀNH VIÊN" ? "left" : "center";
    ctx.fillText(label, x, cardY + headH / 2 + 0.5);
  });
  ctx.letterSpacing = "0px";

  let y = cardY + headH;
  sorted.forEach((row, index) => {
    const h = rowHeights[index];
    const mid = y + h / 2;
    const group = palette.levels[row.level === 1 ? 0 : 1];
    drawImageRow(ctx, cardX, cardW, y, h, null, index < sorted.length - 1, palette);
    drawImageRank(ctx, null, row.rank, rankX, mid, palette, group.points);
    drawImageMember(ctx, avatars[index], row.name, row.level, memberX, mid, palette);
    ctx.textAlign = "center";
    ctx.fillStyle = group.points;
    ctx.font = `700 20px ${numberFont}`;
    ctx.fillText(formatElo(row.eloRating), eloX, mid + 1);
    ctx.fillStyle = palette.cell;
    ctx.font = `700 14px ${bodyFont}`;
    ctx.fillText(String(row.matches), matchesX, mid + 0.5);
    ctx.fillStyle = group.points;
    ctx.font = `800 14px ${bodyFont}`;
    ctx.fillText(`Level ${row.level}`, levelX, mid + 0.5);
    y += h;
  });
  ctx.restore();
  drawImageFooter(ctx, cardX, width, height, palette);
  saveImage(canvas, `Bảng ELO ${new Date().toLocaleDateString("vi-VN").replaceAll("/", "-")}.png`);
}
// Phones: the month table as on desktop, in one of three views (short, full, form). The rank and the
// member stay pinned while the other columns swipe sideways; the scrollbar itself is hidden.
type MobileRankView = "short" | "full" | "form";
const mobileRankViewKey = "aemit-ranking-mobile-view";
const mobileRankViews: { key: MobileRankView; label: string }[] = [{ key: "short", label: "Cơ bản" }, { key: "full", label: "Đầy đủ" }, { key: "form", label: "Phong độ" }];
function MobileRankTable({ rows, moves, form, elo, hasRankingData }: { rows: RankingRow[]; moves?: RankMoves; form: FormByUsername; elo: Record<string, number>; hasRankingData: boolean }) {
  const [view, setView] = useState<MobileRankView>("short");
  const tabsRef = useSlidingIndicator<HTMLDivElement>(view);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(mobileRankViewKey);
      if (saved === "full" || saved === "form") window.queueMicrotask(() => setView(saved));
    } catch {}
  }, []);
  const choose = (next: MobileRankView) => {
    setView(next);
    try { localStorage.setItem(mobileRankViewKey, next); } catch {}
  };
  const signed = (value: number) => `${value > 0 ? "+" : ""}${value}`;
  const columns: { key: string; label: string; cell: (row: RankingRow) => ReactNode }[] = view === "form"
    ? [{ key: "form", label: "Phong độ", cell: (row) => <FormBadges form={row.username ? form[row.username] : undefined} className="bxh-form" /> }]
    : [
      { key: "points", label: "Điểm", cell: (row) => <b className="bxh-points">{row.points}</b> },
      ...(view === "full" ? [
        { key: "won", label: "Điểm thắng", cell: (row: RankingRow) => row.pointsWon },
        { key: "lost", label: "Điểm thua", cell: (row: RankingRow) => row.pointsLost },
      ] : []),
      { key: "diff", label: "Hiệu số", cell: (row) => <span className={row.pointDiff >= 0 ? "positive" : "negative"}>{signed(row.pointDiff)}</span> },
      { key: "matches", label: "Số trận", cell: (row) => row.matches },
      ...(view === "full" ? [{ key: "elo", label: "ELO", cell: (row: RankingRow) => <span className="bxh-elo">{formatElo(row.username ? elo[row.username] : undefined)}</span> }] : []),
    ];
  return <div className="bxh-m">
    <div ref={tabsRef} className="bxh-tabs" role="tablist" aria-label="Kiểu hiển thị BXH">
      {mobileRankViews.map((item) => <button key={item.key} type="button" role="tab" aria-selected={view === item.key} className={view === item.key ? "active" : ""} onClick={() => choose(item.key)}>{item.label}</button>)}
      <i className="slide-indicator" aria-hidden="true" />
    </div>
    <div className={`bxh-split view-${view}`}>
      {hasRankingData && [1, 2, 3].slice(0, rows.length).map((place) => <i key={place} className={`bxh-band band-${place}`} aria-hidden="true" />)}
      <table className={"bxh-table bxh-fixed" + (moves ? " has-moves" : "")}>
        <thead><tr><th className="c-pos">Vị trí</th><th className="c-name">Thành viên</th></tr></thead>
        <tbody>{rows.map((row, i) => {
          const top = hasRankingData && i < 3 ? i + 1 : 0;
          return <tr key={row.name} className={top ? `bxh-top-${top}` : undefined}>
            <td className="c-pos"><span className="rank-pos">{top ? <span className={`bxh-medal bxh-medal-${top}`} aria-label={`Hạng ${top}`} /> : <span className="bxh-rank">{i + 1}</span>}{moves && <RankMove move={row.username ? moves[row.username] : undefined} />}</span></td>
            <td className="c-name"><span className="bxh-person"><span className={avatarClassName("avatar small", row)} style={avatarStyle(row)}>{row.initials}</span><b>{row.name}</b><span className={`level level-chip-${row.level === 1 ? 1 : 2}`}>L{row.level}</span></span></td>
          </tr>;
        })}</tbody>
      </table>
      <div className="bxh-scroll">
        <table className="bxh-table bxh-cols">
          <thead><tr>{columns.map((column) => <th key={column.key} className={`c-${column.key}`}>{column.label}</th>)}</tr></thead>
          <tbody>{rows.map((row, i) => {
            const top = hasRankingData && i < 3 ? i + 1 : 0;
            return <tr key={row.name} className={top ? `bxh-top-${top}` : undefined}>{columns.map((column) => <td key={column.key} className={`c-${column.key}`}>{column.cell(row)}</td>)}</tr>;
          })}</tbody>
        </table>
      </div>
    </div>
  </div>;
}

function Ranking({ month, rows, moves, form, elo, onMonthChange, monthOptions, isAdmin, closeStatus, closeNotice, closingMonth, onCloseMonth }: { month: string; rows: RankingRow[]; moves: RankMoves; form: FormByUsername; elo: Record<string, number>; onMonthChange: (month: string) => void; monthOptions: string[]; isAdmin: boolean; closeStatus: MonthCloseStatus | null; closeNotice: string; closingMonth: boolean; onCloseMonth: () => void }) {
  const hasRankingData = rows.some((row) => !row.placeholder && row.matches > 0);
  const hasMoves = hasRankingData && Object.keys(moves).length > 0;
  return <section className="ranking">
    <PageHero
      eyebrow="BẢNG XẾP HẠNG"
      title="Bảng xếp hạng tháng"
      description="Cuộc đua điểm thưởng của các thành viên trong tháng. Người đứng đầu khi tháng khép lại là nhà vô địch."
    />
    <section className="panel ranking-panel">
      <div className="panel-head elo-panel-head ranking-panel-head">
        <div><h2>Thứ hạng {month}</h2><p>{closeStatus?.closed ? <span className="ranking-closed-note">BXH tháng này đã chốt.</span> : closeNotice ? <span aria-live="polite">{closeNotice}</span> : "Cập nhật sau mỗi trận đã lưu."}</p></div>
        <div className="elo-head-actions ranking-head-actions"><GlassSelect value={month} options={monthOptions} onChange={onMonthChange} ariaLabel="Tháng" /><button type="button" className="soft-btn elo-guide-btn ranking-export-btn" onClick={() => void downloadRankingImage(month, rows, form, elo)}><span className="ranking-export-full">Lưu ảnh BXH</span><span className="ranking-export-short">Lưu ảnh</span></button>{isAdmin && closeStatus && !closeStatus.closed && <button type="button" className="primary ranking-close-btn" disabled={!closeStatus.eligible || closingMonth} title={closeStatus.eligible ? `Chốt BXH ${closeStatus.monthLabel} để mở ${closeStatus.nextMonthLabel}` : closeStatus.message} onClick={onCloseMonth}>{closingMonth ? "Đang chốt..." : <><span className="ranking-close-full">Chốt BXH</span><span className="ranking-close-short">Chốt</span></>}</button>}</div>
      </div>
    <div className={"rank-table rank-table-form" + (hasMoves ? " has-moves" : "")}><div className="rank-head rank-columns"><span>Vị trí</span><span>Thành viên</span><span>Điểm</span><span>Điểm thắng</span><span>Điểm thua</span><span>Hiệu số</span><span>Số trận</span><span>ELO</span><span>Phong độ</span></div>{rows.length ? rows.map((row, i) => {
      const isTopRank = hasRankingData && i < 3;
      return <div className={"rank-row rank-columns " + (isTopRank ? "top-rank top-" + (i + 1) : "")} key={row.name}><b className={isTopRank ? "medal m" + i : "rank-number"}>{i + 1}{hasMoves && <RankMove move={row.username ? moves[row.username] : undefined} />}</b><div className="person"><div className={avatarClassName("avatar small", row)} style={avatarStyle(row)}>{row.initials}</div><b>{row.name}</b><span className={`level level-chip-${row.level === 1 ? 1 : 2}`}>L{row.level}</span><span className="rank-elo-chip">ELO {formatElo(row.username ? elo[row.username] : undefined)}</span></div><b className="point-value">{row.points}</b><span>{row.pointsWon}</span><span>{row.pointsLost}</span><span className={row.pointDiff >= 0 ? "positive" : "negative"}>{row.pointDiff > 0 ? "+" : ""}{row.pointDiff}</span><span>{row.matches}</span><div className="rank-elo">{formatElo(row.username ? elo[row.username] : undefined)}</div><FormBadges form={row.username ? form[row.username] : undefined} className="rank-form" /><div className="rank-mobile-stats" aria-hidden="true"><span><em>Thắng</em><b>{row.pointsWon}</b></span><span><em>Thua</em><b>{row.pointsLost}</b></span><span><em>Hiệu</em><b className={row.pointDiff >= 0 ? "positive" : "negative"}>{row.pointDiff > 0 ? "+" : ""}{row.pointDiff}</b></span><span><em>Trận</em><b>{row.matches}</b></span><span className="rank-mobile-elo"><em>ELO</em><b>{formatElo(row.username ? elo[row.username] : undefined)}</b></span></div></div>;
    }) : <div className="empty-ranking">Chưa có thành viên hoạt động để hiển thị BXH {month}.</div>}</div>
      {rows.length > 0 && <MobileRankTable rows={rows} moves={hasMoves ? moves : undefined} form={form} elo={elo} hasRankingData={hasRankingData} />}
    </section>
  </section>;
}
function EloGuideModal({ onClose }: { onClose: () => void }) {
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="elo-guide-title">
    <section className="elo-guide-modal">
      <header className="elo-guide-header">
        <p className="eyebrow">ELO RATING</p>
        <h2 id="elo-guide-title">Cách tính điểm ELO</h2>
        <button className="modal-close" onClick={onClose} aria-label="Đóng">×</button>
      </header>
      <div className="elo-guide-body">
      <p className="elo-guide-lead">ELO đo trình độ của từng thành viên và được cập nhật sau mỗi trận đã lưu. ELO tách riêng với BXH điểm thưởng tháng.</p>

      <div className="elo-guide-section">
        <h3>1. Điểm khởi đầu</h3>
        <p>Mọi thành viên bắt đầu với <b>1000</b> điểm ELO.</p>
      </div>

      <div className="elo-guide-section">
        <h3>2. Tính cho mỗi trận đánh đôi</h3>
        <ol className="elo-guide-steps">
          <li><b>ELO đội</b> = trung bình ELO của 2 người trong đội.</li>
          <li><b>Khả năng thắng kỳ vọng</b> của đội: <code>E = 1 / (1 + 10^((ELO đối thủ − ELO đội) / 400))</code></li>
          <li><b>Tổng điểm của trận</b>: đội thắng được cộng <code>2 × 32 × (1 − E đội thắng)</code>, đội thua bị trừ đúng bằng số đó.</li>
          <li><b>Chia trong đội</b> theo độ chênh ELO giữa 2 đồng đội: <code>Mức chia = chênh ELO ÷ 2000</code> (tối đa 100%).
            <ul className="elo-guide-list">
              <li>Đồng đội gần bằng điểm → chia gần như đều.</li>
              <li>Đồng đội càng lệch → đội thắng: người ELO <b>thấp</b> hơn được cộng nhiều hơn; đội thua: người ELO <b>cao</b> hơn bị trừ nhiều hơn.</li>
            </ul>
          </li>
        </ol>
      </div>

      <div className="elo-guide-section">
        <h3>3. Ví dụ</h3>
        <div className="elo-guide-example">
          <p className="elo-guide-example-title">Hai đội ngang nhau (1000 + 1000 vs 1000 + 1000)</p>
          <p>Mỗi người đội thắng <b className="positive">+16</b>, mỗi người đội thua <b className="negative">−16</b>.</p>
        </div>
        <div className="elo-guide-example">
          <p className="elo-guide-example-title">Đội mạnh hơn (1100 + 1100) thắng đội 1000 + 1000</p>
          <p>Mỗi người đội thắng <b className="positive">+11,5</b>, mỗi người đội thua <b className="negative">−11,5</b> — thắng đội yếu hơn được cộng ít.</p>
        </div>
        <div className="elo-guide-example">
          <p className="elo-guide-example-title">Đồng đội lệch trình: A (750) + B (1200) vs C (1100) + D (980)</p>
          <div className="elo-guide-table" role="table">
            <div role="row" className="elo-guide-table-head"><span role="columnheader">Người chơi</span><span role="columnheader">A + B thắng</span><span role="columnheader">A + B thua</span></div>
            <div role="row"><span role="cell">A (750)</span><span role="cell" className="positive">+21,1</span><span role="cell" className="negative">−11,2</span></div>
            <div role="row"><span role="cell">B (1200)</span><span role="cell" className="positive">+16,8</span><span role="cell" className="negative">−14,9</span></div>
            <div role="row"><span role="cell">C (1100)</span><span role="cell" className="negative">−19,1</span><span role="cell" className="positive">+12,9</span></div>
            <div role="row"><span role="cell">D (980)</span><span role="cell" className="negative">−18,8</span><span role="cell" className="positive">+13,2</span></div>
          </div>
          <p className="elo-guide-note">Tổng điểm cộng của đội thắng luôn bằng tổng điểm trừ của đội thua: khi A + B thắng là 37,9 điểm, khi A + B thua là 26,1 điểm.</p>
        </div>
      </div>

      <div className="elo-guide-section">
        <h3>4. Lưu ý</h3>
        <ul className="elo-guide-list">
          <li>Chỉ tính <b>thắng / thua</b>, không tính cách biệt điểm số của trận. Trận không có kết quả hòa.</li>
          <li>Điểm được làm tròn đến <b>0,1</b> sao cho tổng thay đổi của 4 người trong trận <b>luôn bằng 0</b>.</li>
          <li>Mỗi khi lưu hoặc sửa kết quả, ELO được <b>tính lại</b> theo thứ tự các trận (ngày thi đấu, số trận), nên sửa một trận cũ sẽ cập nhật lại các trận sau.</li>
        </ul>
      </div>

      <div className="elo-guide-section">
        <h3>5. Xếp Level</h3>
        <p><b>{ELO_LEVEL_ONE_SIZE} thành viên đang hoạt động có ELO cao nhất</b> là Level 1, các thành viên còn lại là Level 2. Level được cập nhật sau mỗi trận để buổi sau xếp lịch đúng trình độ.</p>
      </div>

      </div>
      <div className="modal-actions"><button className="primary" onClick={onClose}>Đã hiểu</button></div>
    </section>
  </div>;
}

function EloRanking({ rows, moves, status }: { rows: EloRankingRow[]; moves: RankMoves; status: EloStatus | null }) {
  const [guideOpen, setGuideOpen] = useState(false);
  const hasMoves = Object.keys(moves).length > 0;
  return <section className="elo-page">
    <PageHero
      eyebrow="ELO RATING"
      title="Bảng ELO thành viên"
      description="ELO là điểm đánh giá trình độ của mỗi thành viên: thắng thì tăng, thua thì giảm, thắng đối thủ mạnh hơn được cộng nhiều hơn. Điểm càng cao, phong độ càng tốt."
    />

    <section className="panel elo-ranking-panel">
      <div className="panel-head elo-panel-head">
        <div><h2>Thứ hạng ELO</h2><p>Trình độ hiện tại của các thành viên trong CLB.</p></div>
        <div className="elo-head-actions">
          <div className="elo-head-actions"><button type="button" className="soft-btn elo-guide-btn" onClick={() => void downloadEloImage(rows)}>Lưu ảnh ELO</button><button type="button" className="soft-btn elo-guide-btn" onClick={() => setGuideOpen(true)}>Cách tính ELO</button></div>
        </div>
      </div>
      {status?.source === "unavailable" && <div className={`elo-status elo-${status.source}`}>{status.message}</div>}
      <div className={"elo-list" + (hasMoves ? " has-moves" : "")}>
        {rows.length > 0 && <div className="elo-head" aria-hidden="true"><span>Hạng</span><span>Thành viên</span><span>ELO</span><span>Số trận</span><span>Level</span></div>}
        {rows.length ? rows.map((row, index) => {
          // Not a podium: the top four ELO are Level 1 (purple), everyone else Level 2 (blue); colours: app/levels.css.
          return <article className={`elo-row level-${row.level === 1 ? 1 : 2}`} key={row.memberId}>
            <div className="elo-rank" aria-label={`Hạng ${row.rank}`}>{row.rank}{hasMoves && <RankMove move={moves[row.username]} />}</div>
            <div className="person elo-person"><div className={avatarClassName("avatar small", row)} style={avatarStyle(row)}>{row.initials}</div><div><b>{row.name}</b></div></div>
            <div className="elo-rating-value"><span>ELO</span><b>{row.eloRating.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</b></div>
            <div className="elo-row-meta"><span className="elo-matches">{row.matches}<small>{"\u00a0"}trận</small></span><b>{row.level === 1 ? "Level 1" : "Level 2"}</b></div>
          </article>;
        }) : <div className="empty-ranking">Chưa có thành viên hoạt động để hiển thị ELO.</div>}
      </div>
      {rows.length > 0 && <div className="bxh-m elo-m">
        <div className="bxh-split view-short">
          <table className={"bxh-table bxh-fixed" + (hasMoves ? " has-moves" : "")}>
            <thead><tr><th className="c-pos">Hạng</th><th className="c-name">Thành viên</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.memberId} className={`elo-level-${row.level === 1 ? 1 : 2}`}>
              <td className="c-pos"><span className="rank-pos"><span className="bxh-rank">{row.rank}</span>{hasMoves && <RankMove move={moves[row.username]} />}</span></td>
              <td className="c-name"><span className="bxh-person"><span className={avatarClassName("avatar small", row)} style={avatarStyle(row)}>{row.initials}</span><b>{row.name}</b></span></td>
            </tr>)}</tbody>
          </table>
          <div className="bxh-scroll">
            <table className="bxh-table bxh-cols">
              <thead><tr><th>ELO</th><th>Số trận</th><th>Level</th></tr></thead>
              <tbody>{rows.map((row) => <tr key={row.memberId} className={`elo-level-${row.level === 1 ? 1 : 2}`}>
                <td><b className="elo-m-value">{formatElo(row.eloRating)}</b></td>
                <td>{row.matches}</td>
                <td><b className="elo-m-level"><span className="lv-word">Level </span><span className="lv-short">L</span>{row.level === 1 ? 1 : 2}</b></td>
              </tr>)}</tbody>
            </table>
          </div>
        </div>
      </div>}
    </section>
    <Presence show={guideOpen}>{guideOpen && <EloGuideModal onClose={() => setGuideOpen(false)} />}</Presence>
  </section>;
}
type SessionMatch = { no: number; a: string; b: string; sa: number; sb: number };

/** A session's matches. Every team is shown in full on one line: a team too long for its place, on a small
    screen, gets smaller type just enough to fit; the others keep theirs. */
function SessionResults({ rows }: { rows: SessionMatch[] }) {
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const fit = () => {
      const teams = [...list.querySelectorAll<HTMLElement>(".session-result-team")];
      teams.forEach((team) => team.style.removeProperty("font-size"));
      // Read every width first, then write, so the list is laid out once.
      const sizes = teams.map((team) => team.scrollWidth > team.clientWidth ? parseFloat(getComputedStyle(team).fontSize) * team.clientWidth / team.scrollWidth : 0);
      teams.forEach((team, i) => { if (sizes[i]) team.style.fontSize = `${Math.floor(sizes[i] * 10) / 10}px`; });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(list);
    void document.fonts?.ready.then(fit);
    return () => observer.disconnect();
  }, [rows]);
  return <div className="session-results" ref={listRef}>{rows.map((match) => <SessionResult key={match.no} match={match} />)}</div>;
}

/** One match in a session's results: the winners bright with their points in gold, the losers dimmed. */
function SessionResult({ match }: { match: SessionMatch }) {
  const played = Number.isFinite(match.sa) && Number.isFinite(match.sb) && match.sa !== match.sb;
  const winA = played && match.sa > match.sb;
  const winB = played && match.sb > match.sa;
  return <article className="session-result" aria-label={`Trận ${match.no}: ${match.a} ${match.sa ?? "–"}, ${match.b} ${match.sb ?? "–"}`}>
    <span className="session-result-no" aria-hidden="true"><small>TRẬN</small>{String(match.no).padStart(2, "0")}</span>
    <span className={"session-result-team is-a" + (winA ? " is-win" : "")} aria-hidden="true">{match.a}</span>
    <strong className="session-result-score" aria-hidden="true"><span className={winB ? "is-lose" : ""}>{match.sa ?? "–"}</span><i>:</i><span className={winA ? "is-lose" : ""}>{match.sb ?? "–"}</span></strong>
    <span className={"session-result-team" + (winB ? " is-win" : "")} aria-hidden="true">{match.b}</span>
  </article>;
}

function History({ sessions, currentMonth }: { sessions: HistorySession[]; currentMonth: string }) {
  // Until a month is picked, the latest month that has results (sessions load after the page opens).
  const [month, setMonth] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ id: string; title: string; recap: string; rows: { no: number; a: string; b: string; sa: number; sb: number }[] } | null>(null);
  const monthOptions = [...new Set([currentMonth, ...sessions.map((session) => monthLabel(new Date(`${session.date}T00:00:00`)))])];
  const latestDate = sessions.reduce<string | null>((latest, session) => (!latest || session.date > latest ? session.date : latest), null);
  const latestMonth = latestDate ? monthLabel(new Date(`${latestDate}T00:00:00`)) : currentMonth;
  const selectedMonth = month && monthOptions.includes(month) ? month : latestMonth;
  const entries = sessions
    .filter((session) => monthLabel(new Date(`${session.date}T00:00:00`)) === selectedMonth)
    .map((session) => {
      const date = new Date(`${session.date}T00:00:00`);
      return {
        ...session,
        week: `Tuần ${sessionWeekInMonth(date)} · ${sessionWeekdayLabel(date)} ${date.toLocaleDateString("vi-VN")}`,
        title: sessionTitle(date),
        detail: `${session.matches} trận · ${session.attendees} tham gia`,
      };
    });
  // The selected month as "YYYY-MM-01", for its summary ("Tháng 11, 2026" → "2026-11-01").
  const monthMatch = /(\d{1,2}),\s*(\d{4})/.exec(selectedMonth);
  const selectedMonthKey = monthMatch ? `${monthMatch[2]}-${monthMatch[1].padStart(2, "0")}-01` : null;
  // Live: while a session's detail is open, a review written or removed by anyone shows up at once.
  const detailId = detail?.id;
  useEffect(() => {
    if (!supabase || !detailId) return;
    const client = supabase;
    const channel = client
      .channel(liveChannelName("session-recap-live"))
      .on("postgres_changes", { event: "*", schema: "public", table: "session_recaps", filter: `session_id=eq.${detailId}` }, (change) => {
        const recap = change.eventType === "DELETE" ? "" : String((change.new as { content?: string }).content ?? "");
        setDetail((current) => current && current.id === detailId ? { ...current, recap } : current);
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [detailId]);
  const showDetail = async (session: typeof entries[number]) => {
    if (!supabase) return;
    const [{ data: matches }, { data: profiles }, { data: recap }] = await Promise.all([
      supabase.from("matches").select("match_no,team_a,team_b,score_a,score_b").eq("session_id", session.id).order("match_no"),
      supabase.from("profiles").select("id,full_name"),
      // Missing until migration 017 is run; the modal then simply has no recap.
      supabase.from("session_recaps").select("content").eq("session_id", session.id).maybeSingle(),
    ]);
    const names: Record<string, string> = Object.fromEntries(((profiles || []) as ProfileRow[]).map((profile) => [profile.id, profile.full_name]));
    setDetail({
      id: session.id,
      title: session.title,
      recap: (recap as { content?: string } | null)?.content ?? "",
      rows: ((matches || []) as MatchRow[]).map((match) => ({
        no: match.match_no,
        a: match.team_a.map((id: string) => names[id] || "?").join(" - "),
        b: match.team_b.map((id: string) => names[id] || "?").join(" - "),
        sa: match.score_a,
        sb: match.score_b,
      })),
    });
  };
  return <>
    <section className="panel history-panel">
      <div className="panel-head"><div><h2>Lịch sử thi đấu</h2><p>Kết quả các buổi chơi đã qua của CLB.</p></div></div>
      <div className="history-filters">
        <label>Tháng<GlassSelect value={selectedMonth} options={monthOptions} onChange={setMonth} ariaLabel="Tháng" /></label>
      </div>
      {/* The month's AI summary, its own for every month (a running one while the month is in progress). */}
      {selectedMonthKey && entries.length > 0 && <MonthSummaryCard key={selectedMonthKey} month={selectedMonthKey} />}
      <div className="history-list">{entries.length ? entries.map((session) => <article key={session.id}><div><span>{session.week}</span><h3>{session.title}</h3><p>{session.detail}</p></div><button className="soft-btn history-detail-btn" onClick={() => void showDetail(session)}>Xem chi tiết</button></article>) : <div className="empty-ranking">Chưa có dữ liệu cho bộ lọc này.</div>}</div>
    </section>
    <Presence show={Boolean(detail)}>{detail && <div className="modal-backdrop" role="dialog" aria-modal="true"><section className="history-detail"><header className="history-detail-header"><p className="eyebrow">KẾT QUẢ THI ĐẤU</p><h2>{detail.title}</h2><button className="modal-close" onClick={() => setDetail(null)} aria-label="Đóng">×</button></header><div className="history-detail-body"><AiReview key={detail.id} text={detail.recap} endpoint="/api/session-recap" payload={{ sessionId: detail.id }} labels={SESSION_REVIEW_LABELS} onChange={(recap) => setDetail((current) => current && current.id === detail.id ? { ...current, recap } : current)} /><SessionResults rows={detail.rows} /></div></section></div>}</Presence>
  </>;
}
// Password input with a show / hide toggle.
function PasswordField({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (value: string) => void; placeholder?: string; autoFocus?: boolean }) {
  const [visible, setVisible] = useState(false);
  return <span className="password-field">
    <input type={visible ? "text" : "password"} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} autoComplete="new-password" autoFocus={autoFocus} />
    <button type="button" className="password-toggle" onClick={() => setVisible((current) => !current)} aria-label={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"} title={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"}>
      {visible
        ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3l18 18" /><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2.5 12S6 19 12 19a9.8 9.8 0 0 0 4.4-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>
        : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7S2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></svg>}
    </button>
  </span>;
}

// A photo chosen for a member: cropped round, kept here until the form is saved.
function useAvatarPicker() {
  const [picked, setPicked] = useState<{ blob: Blob; preview: string } | null>(null);
  // Each picked photo gets a preview address; the previous one is released when it is replaced or the picker closes.
  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked.preview); }, [picked]);
  const [error, setError] = useState("");
  const pick = async (file?: File) => {
    if (!file) return false;
    setError("");
    try {
      const blob = await roundAvatarImage(file);
      setPicked({ blob, preview: URL.createObjectURL(blob) });
      return true;
    } catch (pickError) {
      setError(pickError instanceof Error ? pickError.message : "Không đọc được ảnh này.");
      return false;
    }
  };
  const reset = () => { setPicked(null); setError(""); };
  return { picked, error, pick, reset };
}

// The celebration picture chosen for a member, kept here until the form is saved.
function useCardArtPicker() {
  const [picked, setPicked] = useState<{ blob: Blob; preview: string } | null>(null);
  // Each picked photo gets a preview address; the previous one is released when it is replaced or the picker closes.
  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked.preview); }, [picked]);
  const [error, setError] = useState("");
  const pick = async (file?: File) => {
    if (!file) return false;
    setError("");
    try {
      const blob = await cardArtImage(file);
      setPicked({ blob, preview: URL.createObjectURL(blob) });
      return true;
    } catch (pickError) {
      setError(pickError instanceof Error ? pickError.message : "Không đọc được ảnh này.");
      return false;
    }
  };
  const reset = () => { setPicked(null); setError(""); };
  return { picked, error, pick, reset };
}

// Admin requests from the member pages, sent with the signed-in admin's token.
async function adminPost(path: string, body: Record<string, unknown>, fallbackError: string) {
  if (!supabase) throw new Error("Chưa kết nối Supabase.");
  const { data: { session } } = await supabase.auth.getSession();
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({ error: fallbackError })) as { error?: string };
  if (!response.ok) throw new Error(payload.error || fallbackError);
  return payload as Record<string, unknown>;
}
// Direct browser -> Cloudinary upload of an avatar or a celebration picture; returns Cloudinary's address.
async function uploadToCloudinary(username: string, blob: Blob, kind: "avatar" | "card") {
  const signed = await adminPost("/api/member-avatar/sign", { username, kind }, "Không thể tải ảnh lên.") as Record<string, string>;
  const form = new FormData();
  form.append("file", blob, "avatar.png");
  form.append("api_key", signed.apiKey);
  for (const field of ["signature", "folder", "public_id", "overwrite", "invalidate", "allowed_formats", "timestamp"]) form.append(field, String(signed[field]));
  const response = await fetch(signed.uploadUrl, { method: "POST", body: form }).catch(() => null);
  if (!response) throw new Error("Mất kết nối khi tải ảnh lên Cloudinary.");
  const result = await response.json().catch(() => null) as { secure_url?: string; error?: { message?: string } } | null;
  if (!response.ok || !result?.secure_url) throw new Error(result?.error?.message ? `Cloudinary: ${result.error.message}` : "Cloudinary từ chối ảnh.");
  return result.secure_url;
}
// Then the profile keeps the delivery URL.
async function uploadAvatar(username: string, blob: Blob) {
  const avatarUrl = await uploadToCloudinary(username, blob, "avatar");
  await adminPost("/api/member-avatar", { username, avatarUrl }, "Không thể lưu ảnh đại diện.");
  return avatarUrl;
}
async function uploadCardArt(username: string, blob: Blob) {
  const uploaded = await uploadToCloudinary(username, blob, "card");
  const saved = await adminPost("/api/member-card", { username, cardUrl: uploaded }, "Không thể lưu ảnh ăn mừng.") as { cardUrl?: string | null };
  return saved.cardUrl ?? null;
}

// One of a member's two pictures on Sửa / Thêm thành viên: its preview, its name, and change / remove.
function MemberPhotoTile({ kind, url, canRemove, error, onPick, onRemove }: { kind: "avatar" | "card"; url: string | null; canRemove: boolean; error: string; onPick: (file?: File) => void; onRemove: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <div className="mq-tile">
    <div className={"mq-prev" + (kind === "card" ? " mq-prev-card" : "")}>
      {url
        ? <img className={kind === "avatar" ? "mq-prev-ava" : undefined} src={url} alt="" />
        : <span className={"field-empty-icon " + (kind === "avatar" ? "avatar-empty mq-empty-ava" : "photo-empty mq-empty-card")} aria-hidden="true" />}
    </div>
    <div className="mq-tile-text">
      <b>{kind === "avatar" ? "Ảnh đại diện" : "Ảnh ăn mừng"}</b>
      <small>{kind === "avatar" ? "Cắt tròn, hiện ở mọi nơi" : "PNG nền trong suốt, hiện trên thẻ thành viên và khi vô địch"}</small>
      {error && <small className="mq-error">{error}</small>}
    </div>
    <div className="mq-tile-btns">
      <button type="button" className="soft-btn" onClick={() => input.current?.click()}>{url ? "Đổi ảnh" : "Chọn ảnh"}</button>
      {canRemove && <button type="button" className="mq-link" onClick={onRemove}>Xóa</button>}
    </div>
    <input ref={input} type="file" accept={kind === "card" ? "image/png,image/webp,image/*" : "image/*"} hidden onChange={(event) => { onPick(event.target.files?.[0]); event.target.value = ""; }} />
  </div>;
}

type MemberSaved = { reload: boolean; notice?: string };

// Sửa thành viên (with `member`) and Thêm thành viên (without): one card with who it is, the details, the two
// pictures and the actions. Styles: app/member-form.css (classes start "mq-").
function MemberFormPage({ member, onBack, onSaved, onDelete, onRoleUpdated, onAvatarUpdated, onCardArtUpdated }: {
  member: Member | null;
  onBack: () => void;
  onSaved: (result: MemberSaved) => void;
  onDelete: (member: Member) => void;
  onRoleUpdated: (username: string, role: MemberRole) => void;
  onAvatarUpdated: (username: string, avatarUrl: string | null) => void;
  onCardArtUpdated: (username: string, cardUrl: string | null) => void;
}) {
  const adding = !member;
  const [name, setName] = useState(member?.name ?? "");
  const currentRole = member ? effectiveRole(member.role) : "member";
  const roleLocked = Boolean(member) && (currentRole === "admin" || member?.username === "manh");
  const [role, setRole] = useState<"member" | "sub-admin">(currentRole === "sub-admin" ? "sub-admin" : "member");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const photo = useAvatarPicker();
  const card = useCardArtPicker();
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [cardRemoved, setCardRemoved] = useState(false);
  const username = member?.username ?? usernameFromName(name);
  const savedAvatar = member && !avatarRemoved ? avatarImageUrl(member.username) : null;
  const savedCard = member && !cardRemoved ? cardArtUrl(member.username) : null;
  const avatarUrl = photo.picked?.preview ?? savedAvatar;
  const cardUrl = card.picked?.preview ?? savedCard;
  const color = member?.color || "#2f9c9f";
  const initials = memberInitials(name || member?.name || "?");

  const submit = async () => {
    const trimmed = name.trim();
    if (trimmed.length < 2 || username.length < 2) return setError("Nhập tên thành viên (ít nhất 2 ký tự).");
    if ((adding || password) && password.length < MEMBER_PASSWORD_MIN) return setError(`Mật khẩu ${adding ? "" : "mới "}cần ít nhất ${MEMBER_PASSWORD_MIN} ký tự.`);
    setBusy(true);
    setError("");
    try {
      if (!member) {
        const created = await adminPost("/api/member-create", { name: trimmed, role, password }, "Không thể thêm thành viên.") as { username?: string };
        const createdUsername = created.username ?? username;
        // The member exists from here on, so a failed picture only needs another try from Sửa thành viên.
        const failed: string[] = [];
        if (photo.picked) await uploadAvatar(createdUsername, photo.picked.blob).catch(() => failed.push("ảnh đại diện"));
        if (card.picked) await uploadCardArt(createdUsername, card.picked.blob).catch(() => failed.push("ảnh ăn mừng"));
        onSaved({ reload: true, notice: failed.length ? `Đã thêm ${trimmed}, nhưng chưa tải được ${failed.join(" và ")}. Thử lại ở Sửa thành viên.` : `Đã thêm ${trimmed}.` });
        return;
      }
      const nameChanged = trimmed !== member.name;
      if (supabase) {
        if (nameChanged) { const { error: nameError } = await supabase.rpc("admin_update_member", { p_username: member.username, p_full_name: trimmed }); if (nameError) throw nameError; }
        if (!roleLocked && role !== currentRole) {
          const saved = await adminPost("/api/member-role", { username: member.username, role }, "Không thể lưu phân quyền.") as { role?: MemberRole };
          onRoleUpdated(member.username, saved.role || role);
        }
        if (photo.picked) onAvatarUpdated(member.username, await uploadAvatar(member.username, photo.picked.blob));
        else if (avatarRemoved) { await adminPost("/api/member-avatar", { username: member.username, avatarUrl: null }, "Không thể xóa ảnh đại diện."); onAvatarUpdated(member.username, null); }
        if (card.picked) onCardArtUpdated(member.username, await uploadCardArt(member.username, card.picked.blob));
        else if (cardRemoved) { await adminPost("/api/member-card", { username: member.username, cardUrl: null }, "Không thể xóa ảnh ăn mừng."); onCardArtUpdated(member.username, null); }
        if (password) await adminPost("/api/member-password", { username: member.username, password }, "Không thể đổi mật khẩu.");
      }
      onSaved({ reload: nameChanged, notice: `Đã lưu thông tin của ${trimmed}.` });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : adding ? "Không thể thêm thành viên." : "Không thể lưu thông tin thành viên.");
      setBusy(false);
    }
  };

  return <div className="mq">
    <div><button type="button" className="st-back" onClick={onBack}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>Thành viên</button></div>
    <form className="panel mq-card" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="mq-sec mq-who">
        {avatarUrl ? <img className="mq-ava" src={avatarUrl} alt="" /> : member ? <span className="mq-ava" style={{ background: color }}>{initials}</span> : <span className="field-empty-icon avatar-empty mq-ava mq-ava-empty" aria-hidden="true" />}
        <div className="mq-who-text">
          <h2>{name.trim() || member?.name || "Thành viên mới"}{member && <span className={`mq-tag lv-chip lv-${liveLevelOf(member) === 1 ? 1 : 2}`}>Level {liveLevelOf(member)}</span>}</h2>
          <p>{member ? `@${member.username} · ${memberRoleLabel(currentRole)}` : username ? `@${username}` : "Nhập tên để tạo tên đăng nhập"}</p>
        </div>
      </div>
      <div className="mq-sec mq-fields">
        <label className="mq-f"><span>{adding ? "Tên" : "Họ và tên"}</span><input className="mq-in" value={name} onChange={(event) => setName(event.target.value)} maxLength={40} placeholder="Ví dụ: Tuấn" disabled={busy} autoFocus={adding} /></label>
        <div className="mq-f"><span>Quyền</span>{roleLocked
          ? <span className="mq-in ro">{memberRoleLabel(currentRole)}<span className="end">Cố định</span></span>
          : <GlassSelect className="mq-select" value={role} options={[{ value: "member", label: "Thành viên" }, { value: "sub-admin", label: "Sub-admin" }]} disabled={busy} onChange={(next) => setRole(next as "member" | "sub-admin")} ariaLabel="Quyền" />}</div>
        <div className="mq-f"><span>Tên đăng nhập</span><span className="mq-in ro">{username || "—"}<span className="end">{adding ? "Tự tạo từ tên" : "Cố định"}</span></span></div>
        <label className="mq-f mq-pass"><span>{adding ? "Mật khẩu" : "Mật khẩu mới"}</span><PasswordField value={password} onChange={setPassword} placeholder={adding ? `Ít nhất ${MEMBER_PASSWORD_MIN} ký tự` : "Để trống nếu giữ nguyên"} /></label>
      </div>
      <div className="mq-sec"><div className="mq-media">
        <MemberPhotoTile kind="avatar" url={avatarUrl} canRemove={Boolean(photo.picked) || Boolean(savedAvatar)} error={photo.error}
          onPick={(file) => void photo.pick(file).then((ok) => { if (ok) setAvatarRemoved(false); })}
          onRemove={() => { photo.reset(); setAvatarRemoved(Boolean(member && memberAvatars.has(member.username))); }} />
        <MemberPhotoTile kind="card" url={cardUrl} canRemove={Boolean(card.picked) || Boolean(savedCard)} error={card.error}
          onPick={(file) => void card.pick(file).then((ok) => { if (ok) setCardRemoved(false); })}
          onRemove={() => { card.reset(); setCardRemoved(Boolean(member && cardArtUrl(member.username))); }} />
      </div></div>
      <div className="mq-sec mq-foot">
        {error && <p className="mq-error mq-form-error" role="alert">{error}</p>}
        <div className="mq-actions">
          {member && currentRole === "member" && <button type="button" className="mq-del" onClick={() => onDelete(member)} disabled={busy}>Xóa thành viên</button>}
          <span className="gap" />
          <button type="button" className="soft-btn" onClick={onBack} disabled={busy}>Hủy</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? "Đang lưu…" : "Lưu"}</button>
        </div>
      </div>
    </form>
  </div>;
}

// Removing a member takes typing their username: it signs them out of the club for good (their results stay).
function DeleteMemberModal({ member, onCancel, onDeleted }: { member: Member; onCancel: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const matches = typed.trim().toLowerCase() === member.username.toLowerCase();
  const confirm = async () => {
    if (!matches || busy) return;
    setBusy(true);
    setError("");
    try {
      await adminPost("/api/member-remove", { username: member.username }, "Không thể xóa thành viên.");
      onDeleted();
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Không thể xóa thành viên.");
      setBusy(false);
    }
  };
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Xóa thành viên ${member.name}`} {...backdropDismissProps(() => { if (!busy) onCancel(); })}>
    <form className="mq-confirm" onSubmit={(event) => { event.preventDefault(); void confirm(); }}>
      <span className="mq-confirm-icon" aria-hidden="true">!</span>
      <h2>Xóa thành viên {member.name}?</h2>
      <ul>
        <li>{member.name} sẽ không đăng nhập được nữa và không còn trong danh sách thành viên, điểm danh.</li>
        <li>Kết quả các trận đã đấu vẫn được giữ nguyên.</li>
        <li>Muốn mở lại: thêm thành viên với đúng tên đăng nhập <b>{member.username}</b>.</li>
      </ul>
      <label className="mq-f"><span>Nhập <b className="mq-code">{member.username}</b> để xác nhận</span>
        <input className={"mq-in" + (matches ? " is-match" : "")} value={typed} onChange={(event) => setTyped(event.target.value)} autoFocus autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={busy} /></label>
      {error && <p className="mq-error" role="alert">{error}</p>}
      <div className="mq-confirm-btns">
        <button type="button" className="soft-btn" onClick={onCancel} disabled={busy}>Hủy</button>
        <button type="submit" className="mq-danger-btn" disabled={!matches || busy}>{busy ? "Đang xóa…" : `Xóa ${member.name}`}</button>
      </div>
    </form>
  </div>;
}

function Members({ canManage, members, onOpenMember, onEdit, onAdd, notice }: { canManage: boolean; members: Member[]; onOpenMember: (username: string) => void; onEdit: (username: string) => void; onAdd: () => void; notice: string }) {
  const [searchTerm, setSearchTerm] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  useEffect(() => {
    try { if (localStorage.getItem(membersViewKey) === "grid") window.queueMicrotask(() => setViewMode("grid")); } catch {}
  }, []);
  const chooseView = (next: "list" | "grid") => {
    setViewMode(next);
    try { localStorage.setItem(membersViewKey, next); } catch {}
  };
  const normalizeSearch = (value: string) => value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
  const normalizedSearch = normalizeSearch(searchTerm);
  const visibleMembers = normalizedSearch
    ? members.filter((member) => normalizeSearch(`${member.name} ${member.username} ${member.initials} ${memberRoleLabel(member.role)} level ${liveLevelOf(member)} l${liveLevelOf(member)}`).includes(normalizedSearch))
    : members;
  // The admin's way into Sửa thành viên (removing a member happens there, behind a typed confirmation).
  const editButton = (member: Member) => <div className="member-actions"><button type="button" className="member-edit-btn" onClick={() => onEdit(member.username)} title="Sửa thành viên" aria-label={`Sửa thành viên ${member.name}`}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4.2L19.1 9.1a2.9 2.9 0 0 0-4.2-4.2L4 15.8V20Z" /><path d="m13.4 6.4 4.2 4.2" /></svg></button></div>;
  return <>
    <PageHero
      eyebrow="THÀNH VIÊN CLB"
      title="Đại gia đình Anh Em IT"
      description="Những người cùng ra sân mỗi thứ Bảy, cùng tranh tài và cùng vui."
      statsLabel="Tóm tắt thành viên"
      stats={[
        { label: "Tổng thành viên", value: members.length },
        { label: normalizedSearch ? "Kết quả tìm kiếm" : "Đang hoạt động", value: visibleMembers.length },
      ]}
    />
    <section className="panel">
      {/* Title, tools and the main button share one row where there is room (app/tools-head.css, as on Kho ảnh). */}
      <div className="panel-head member-panel-head tools-head">
        <div><h2>Danh sách thành viên</h2><p>{canManage ? "Quản lý thông tin các thành viên CLB." : "Các thành viên đang sinh hoạt cùng CLB."}</p></div>
        <div className="photo-toolbar member-toolbar">
          <label className="photo-search">
            <span className="search-glyph" aria-hidden="true" />
            <input type="search" placeholder="Tìm tên…" aria-label="Tìm thành viên" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} />
          </label>
          <div className="photo-view-toggle member-view-toggle" role="group" aria-label="Chế độ xem">
            <button type="button" className={viewMode === "grid" ? "active" : ""} aria-pressed={viewMode === "grid"} onClick={() => chooseView("grid")} title="Dạng lưới" aria-label="Dạng lưới">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /></svg>
            </button>
            <button type="button" className={viewMode === "list" ? "active" : ""} aria-pressed={viewMode === "list"} onClick={() => chooseView("list")} title="Dạng danh sách" aria-label="Dạng danh sách">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="3" y="4" width="5" height="5" rx="1.5" /><rect x="10" y="5.5" width="11" height="2" rx="1" /><rect x="3" y="15" width="5" height="5" rx="1.5" /><rect x="10" y="16.5" width="11" height="2" rx="1" /></svg>
            </button>
          </div>
        </div>
        {canManage && <div className="member-head-actions">
          <button type="button" className="primary member-add-btn" onClick={onAdd} aria-label="Thêm thành viên"><span className="plus-icon" aria-hidden="true" /><span className="member-add-full">Thêm thành viên</span><span className="member-add-short">Thêm</span></button>
        </div>}
      </div>
      {notice && <div className="member-role-notice" role="status">{notice}</div>}
      {visibleMembers.length === 0 ? <div className="member-table"><div className="empty-ranking">Không tìm thấy thành viên phù hợp với “{searchTerm}”.</div></div> : viewMode === "list" ? <div className="member-table">{visibleMembers.map((member) => <div key={member.username}>
        <button type="button" className="person member-person-btn" aria-label={`Xem thông tin ${member.name}`} onClick={() => onOpenMember(member.username)}><div className={avatarClassName("avatar", member)} style={avatarStyle(member)}>{member.initials}</div><div><b>{member.name}{effectiveRole(member.role) !== "member" && <span className={"member-card-role " + effectiveRole(member.role)}>{effectiveRole(member.role) === "admin" ? "Admin" : "Sub-admin"}</span>}</b><small>{canManage ? `@${member.username}` : <span className={`lv-text lv-${liveLevelOf(member) === 1 ? 1 : 2}`}>Level {liveLevelOf(member)}</span>}</small></div></button>
        <span className="status">● Hoạt động</span>
        {canManage && editButton(member)}
      </div>)}</div> : <div className="member-cards">{visibleMembers.map((member) => {
        const art = cardArtUrl(member.username);
        const role = effectiveRole(member.role);
        return <article key={member.username} className={"member-card-tile" + (art ? " has-art" : "")} style={{ "--avatar-color": member.color || "#6846e8" } as CSSProperties}>
          <button type="button" className="member-card-open" aria-label={`Xem thông tin ${member.name}`} onClick={() => onOpenMember(member.username)}>
            <span className="member-card-stage" aria-hidden="true">
              <i className="member-card-glow" />
              {art ? <img className="member-card-art" src={art} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.closest(".member-card-tile")?.classList.remove("has-art"); event.currentTarget.remove(); }} /> : null}
              <span className={avatarClassName("avatar member-card-avatar", member)} style={avatarStyle(member)}>{member.initials}</span>
            </span>
            <span className="member-card-info">
              <b>{member.name}</b>
              {role !== "member" && <span className={"member-card-role " + role}>{role === "admin" ? "Admin" : "Sub-admin"}</span>}
            </span>
          </button>
          {canManage && editButton(member)}
        </article>;
      })}</div>}
    </section>
  </>;
}

function Login({ onLogin, error }: { onLogin: (username: string, password: string) => void | Promise<void>; error: string }) {
  return <LoginScreen error={error} onSubmit={(username, password, remember) => { setRememberLogin(remember); return onLogin(username, password); }} />;
}

// The check-in prompt: who you are (your Level on the ring), the question, who has said yes so far, and the answer.
function CheckinModal({ member, members, venue, eyebrow, time, onAnswer, onSkip }: { member: Member; members: Member[]; venue: SessionVenue | null; eyebrow: string; time: string; onAnswer: (attending: boolean) => void; onSkip: () => void }) {
  const level = member.level === 1 ? 1 : 2;
  const coming = members.filter((m) => m.present && m.username !== member.username);
  const comingL1 = coming.filter((m) => m.level === 1).length;
  return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Điểm danh buổi chơi" {...backdropDismissProps(onSkip)}><section className="checkin-modal"><button className="modal-close" onClick={onSkip} aria-label="Đóng">×</button>
    <div className={`cm-me lv-${level}`}><div className={avatarClassName("avatar", member)} style={avatarStyle(member)}>{member.initials}</div><b>Level {level}</b></div>
    <p className="eyebrow">{eyebrow}</p><h2>Chào {member.name}, bạn có tham gia không?</h2>{venue && <VenueLine venue={venue} time={time} />}<p>Chưa quyết định? Bấm × để điểm danh sau ở Trang chủ.</p>
    {coming.length > 0 && <div className="cm-who"><span className="cm-who-faces" aria-hidden="true">{coming.slice(0, 4).map((m) => <span key={m.username || m.name} className={avatarClassName("avatar", m)} style={avatarStyle(m)}>{m.initials}</span>)}</span><span><b>{coming.length} người</b> đã tham gia · <span className="lv-text lv-1">{comingL1} L1</span> · <span className="lv-text lv-2">{coming.length - comingL1} L2</span></span></div>}
    <div className="modal-actions"><button className="primary" onClick={() => onAnswer(true)}>Tôi tham gia</button><button className="secondary" onClick={() => onAnswer(false)}>Tôi không tham gia</button></div></section></div>;
}
function ConfirmActionModal({ title, message, onCancel, onConfirm, icon = "confirm", confirmLabel = "Có, xác nhận", cancelLabel = "Hủy" }: { title: string; message: string; onCancel: () => void; onConfirm: () => void | Promise<void>; icon?: AppIconName; confirmLabel?: string; cancelLabel?: string }) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try { await onConfirm(); } finally { setBusy(false); }
  };
  return <div className="modal-backdrop" role="dialog" aria-modal="true" {...backdropDismissProps(onCancel)}><section className={`confirm-modal confirm-modal-${icon}`}><span className={`modal-icon app-icon app-icon-${icon}`} aria-hidden="true" /><h2>{title}</h2><p>{message}</p><div className="modal-actions confirm-actions"><button className="secondary" onClick={onCancel}>{cancelLabel}</button><button className="primary" disabled={busy} aria-busy={busy} onClick={() => void confirm()}>{confirmLabel}</button></div></section></div>;
}
