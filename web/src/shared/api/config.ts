/** Base URL of the DCIM API, from web/.env.development (VITE_API_URL). */
export const apiBaseUrl: string = (import.meta.env.VITE_API_URL ?? "http://127.0.0.1:5180").replace(/\/+$/, "");

/** Web app version (package.json), shown in the status bar. */
export const appVersion: string = __APP_VERSION__;
