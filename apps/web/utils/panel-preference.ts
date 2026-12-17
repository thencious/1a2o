const ONE_YEAR_IN_SECONDS = 60 * 60 * 24 * 365;

export const SIDEBAR_GROUP_COOKIES = {
  mail: "sidebar-mail-open",
  tools: "sidebar-tools-open",
} as const;

export function sidebarStateCookie(name: string) {
  return `${name}:state`;
}

// The layout reads these preferences before the first paint. Plain HTTP
// installations cannot set Secure cookies.
export function persistPanelPreference(
  name: string,
  value: number | boolean | null,
) {
  const maxAge = value === null ? 0 : ONE_YEAR_IN_SECONDS;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${value ?? ""}; path=/; max-age=${maxAge}; SameSite=Lax${secure}`;
}
