import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The app's own pages (app/web/), served as they are: no build step. They hold no data — everything
// personal comes from /api/, behind the token — so they are served to anyone who can reach the server,
// which is only the owner's own devices (Tailscale).
//
// Only the files that are in the folder when the server starts, by their exact name: a request is looked
// up in that list, never turned into a path, so nothing outside the folder can be asked for.

export type WebFile = { type: string; body: Buffer };

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

export const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), "web");

/** "/name" → the file, for every servable file directly in `dir`; "/" is index.html. */
export function loadWebFiles(dir = WEB_DIR): Map<string, WebFile> {
  const files = new Map<string, WebFile>();
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return files; // no folder: the API still works, the pages are simply not there
  }
  for (const name of names) {
    const type = TYPES[extname(name)];
    const full = join(dir, name);
    if (!type || name.startsWith(".") || !statSync(full).isFile()) continue;
    files.set(`/${name}`, { type, body: readFileSync(full) });
  }
  const index = files.get("/index.html");
  if (index) files.set("/", index);
  return files;
}

// The pages load nothing from elsewhere except the font, and are never framed.
export const WEB_HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
    "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  // Small files, changed by deploys: always ask whether they changed.
  "Cache-Control": "no-cache",
};
