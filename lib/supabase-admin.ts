import { createClient } from "@supabase/supabase-js";
import { loadSessionChanges } from "@/lib/session-changes-server";

export type MemberRole = "admin" | "sub-admin" | "member";
export const SUB_ADMIN_ROLE_MARKER = "[aemit-role:sub-admin]";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secretKey) throw new ApiError(500, "Server chưa có Supabase secret để lưu kết quả.");
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type AuthProfile = {
  id: string;
  role: MemberRole;
  full_name?: string | null;
  username?: string | null;
  level?: "1" | "2" | number | string | null;
  description?: string | null;
};

export const effectiveMemberRole = (role?: string | null, description?: string | null): MemberRole => {
  if (role === "admin") return "admin";
  if (role === "sub-admin" || String(description || "").includes(SUB_ADMIN_ROLE_MARKER)) return "sub-admin";
  return "member";
};

// Databases without the 'sub-admin' enum value store the role as a marker in the description.
export const setSubAdminMarker = (description?: string | null) => {
  const text = String(description || "").trim();
  return text.includes(SUB_ADMIN_ROLE_MARKER) ? text : [text, SUB_ADMIN_ROLE_MARKER].filter(Boolean).join("\n");
};

export const clearSubAdminMarker = (description?: string | null) => {
  const text = String(description || "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && line !== SUB_ADMIN_ROLE_MARKER)
    .join("\n");
  return text || null;
};

export const isMissingEnumValueError = (error: unknown) => {
  const message = error instanceof Error
    ? error.message
    : typeof error === "object" && error
      ? Object.values(error).map(String).join(" ")
      : String(error || "");
  return /invalid input value for enum|22P02|sub-admin/i.test(message);
};

// Reads the (unverified) user id from a JWT so the profile lookup can start while Supabase verifies the token.
const claimedUserId = (token: string) => {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString("utf8")) as { sub?: unknown };
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
};

const profileColumns = "id, role, full_name, username, level, description, is_active";

export async function requireUser(request: Request) {
  const admin = createSupabaseAdmin();
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new ApiError(401, "Bạn cần đăng nhập lại.");

  const claimedId = claimedUserId(token);
  const [{ data: authData, error: authError }, claimedProfile] = await Promise.all([
    admin.auth.getUser(token),
    claimedId ? admin.from("profiles").select(profileColumns).eq("id", claimedId).single() : Promise.resolve(null),
    // Every signed-in request knows the moved / cancelled sessions before it works out a session date.
    loadSessionChanges(admin),
  ]);
  if (authError || !authData.user) throw new ApiError(401, "Phiên đăng nhập không hợp lệ.");

  // Only trust the early lookup when it belongs to the verified user; otherwise read the profile again.
  const { data: profile, error: profileError } = claimedProfile && claimedId === authData.user.id
    ? claimedProfile
    : await admin.from("profiles").select(profileColumns).eq("id", authData.user.id).single();
  if (profileError || !profile) throw new ApiError(403, "Không tìm thấy hồ sơ người dùng.");
  if (profile.is_active === false) throw new ApiError(403, "Tài khoản này đã ngừng hoạt động.");

  const normalizedProfile = {
    ...profile,
    role: effectiveMemberRole(profile.role, profile.description),
  } as AuthProfile;

  return { admin, user: authData.user, profile: normalizedProfile };
}

export async function requireAdmin(request: Request) {
  const context = await requireUser(request);
  if (context.profile.role !== "admin") throw new ApiError(403, "Chỉ Admin được thực hiện thao tác này.");

  return context;
}

export async function requireScoreManager(request: Request) {
  const context = await requireUser(request);
  if (!["admin", "sub-admin"].includes(context.profile.role)) throw new ApiError(403, "Chỉ Admin hoặc Sub-admin được nhập, sửa và xác nhận điểm.");

  return context;
}

export async function requireSessionManager(request: Request) {
  const context = await requireUser(request);
  if (!["admin", "sub-admin"].includes(context.profile.role)) throw new ApiError(403, "Chỉ Admin hoặc Sub-admin được điều phối buổi chơi.");

  return context;
}

export function jsonError(error: unknown) {
  if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status });
  // Database and library errors can name tables and constraints: keep them in the server log, show a plain message.
  console.error(error);
  return Response.json({ error: "Có lỗi máy chủ, vui lòng thử lại." }, { status: 500 });
}
