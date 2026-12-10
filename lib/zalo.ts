import { createHash } from "node:crypto";
import { normalizeZaloText } from "@/lib/zalo-command";
import { ApiError } from "@/lib/supabase-admin";

export const hashZaloCode = (code: string) => createHash("sha256").update(code).digest("hex");

// Zalo display names the club admin has confirmed for members of the configured group, kept out of the code (the
// repository is public): ZALO_DISPLAY_NAMES on Vercel holds them as JSON, {"zalo display name": "Name in the app"}.
// Only used to answer read-only questions from people who have not linked; anything that writes needs a link.
const clubZaloNames = (() => {
  try {
    const parsed = JSON.parse(process.env.ZALO_DISPLAY_NAMES || "{}") as Record<string, unknown>;
    return new Map(Object.entries(parsed)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")
      .map(([zaloName, clubName]) => [zaloName.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi"), clubName]));
  } catch {
    return new Map<string, string>();
  }
})();

export function clubNameFromZalo(displayName: string | undefined) {
  return displayName && clubZaloNames.get(displayName.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi"));
}

/** The confirmed Zalo names, as [zalo name, name in the app]. */
export const clubZaloAliases = () => [...clubZaloNames.entries()];

export function clubNameFromZaloAlias(subject: string) {
  for (const [alias, name] of clubZaloNames) {
    if (normalizeZaloText(alias) === subject) return name;
  }
  return undefined;
}

export const zaloWebhookSecret = () => process.env.ZALO_WEBHOOK_SECRET?.trim();

export async function zaloApi(method: "sendMessage" | "setWebhook" | "getMe" | "testWebhook" | "getWebhookInfo", body: Record<string, string>) {
  const token = process.env.ZALO_BOT_TOKEN?.trim();
  if (!token || !/^[A-Za-z0-9:_.=-]+$/.test(token)) {
    throw new ApiError(503, "ZALO_BOT_TOKEN cần chứa token lấy từ Zalo Bot Creator.");
  }
  const response = await fetch(`https://bot-api.zaloplatforms.com/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  }).catch(() => { throw new ApiError(502, "Không kết nối được với Zalo Bot API."); });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) {
    const code = String(data?.error_code ?? data?.code ?? "");
    const codeDetail = /^-?\d{1,6}$/.test(code) ? `Mã Zalo: ${code}.` : `HTTP: ${response.status}.`;
    const message = method === "getMe"
      ? "Zalo không xác nhận được Bot Token. Kiểm tra ZALO_BOT_TOKEN trên Vercel Production."
      : `Zalo từ chối yêu cầu ${method}.`;
    let description = method !== "sendMessage" && typeof data?.description === "string" ? data.description : "";
    for (const secret of [token, zaloWebhookSecret()]) {
      if (secret) description = description.replaceAll(secret, "[ẩn]").replaceAll(encodeURIComponent(secret), "[ẩn]");
    }
    description = description.replace(/\s+/g, " ").trim().slice(0, 240);
    throw new ApiError(502, [message, codeDetail, description].filter(Boolean).join(" "));
  }
  return data.result;
}

/** The webhook address this app expects Zalo to call. */
export const zaloWebhookUrl = () => {
  const hostname = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return hostname ? new URL("/api/zalo/webhook", `https://${hostname}`).href : null;
};
