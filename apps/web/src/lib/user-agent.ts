/** A short, human name for a user-agent string. Display only; anything unrecognised stays generic. */
export function describeDevice(userAgent: string | null, fallback: { device: string; browser: string }): string {
  if (!userAgent) return fallback.device;
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /Firefox\/|FxiOS/.test(userAgent)
      ? "Firefox"
      : /Chrome\/|CriOS/.test(userAgent)
        ? "Chrome"
        : /Safari\//.test(userAgent)
          ? "Safari"
          : null;
  const system = /iPhone|iPad/.test(userAgent)
    ? "iOS"
    : /Android/.test(userAgent)
      ? "Android"
      : /Mac OS X/.test(userAgent)
        ? "macOS"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null;
  if (!browser && !system) return fallback.device;
  return [browser ?? fallback.browser, system].filter(Boolean).join(" · ");
}
