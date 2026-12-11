export function getApiBase(viteApiUrl) {
  if (typeof viteApiUrl === "string" && viteApiUrl.trim().length > 0) {
    return viteApiUrl.trim().replace(/\/+$/, "");
  }
  return "";
}

export const API_BASE = getApiBase(import.meta.env?.VITE_API_URL);
