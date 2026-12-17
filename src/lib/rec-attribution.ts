import type { RecommendationContextType } from "@/lib/recommendations.functions";

const REC_SESSION_ID_KEY = "riotous_rec_session_v1";
const REC_CLICK_ATTRIBUTION_KEY = "riotous_rec_click_attr_v1";

export function getRecSessionId(): string {
  if (typeof window === "undefined") return "ssr";
  try {
    const existing = window.sessionStorage.getItem(REC_SESSION_ID_KEY);
    if (existing) return existing;
    const id = `rs_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    window.sessionStorage.setItem(REC_SESSION_ID_KEY, id);
    return id;
  } catch {
    return `rs_${Date.now()}`;
  }
}

export function rememberClickedRecommendationProduct(
  productId: string,
  productHandle: string,
  contextType: RecommendationContextType,
) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.sessionStorage.getItem(REC_CLICK_ATTRIBUTION_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (productId) map[productId.toLowerCase()] = contextType;
    if (productHandle) map[productHandle.toLowerCase()] = contextType;
    window.sessionStorage.setItem(REC_CLICK_ATTRIBUTION_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage limits */
  }
}

export function getClickedRecommendationSource(
  productId?: string | null,
  productHandle?: string | null,
): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(REC_CLICK_ATTRIBUTION_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    if (productId && map[productId.toLowerCase()]) return map[productId.toLowerCase()];
    if (productHandle && map[productHandle.toLowerCase()]) return map[productHandle.toLowerCase()];
    return null;
  } catch {
    return null;
  }
}

export function clearClickedRecommendationAttribution() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(REC_CLICK_ATTRIBUTION_KEY);
  } catch {
    /* ignore */
  }
}
