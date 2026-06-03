// Blocks cross-origin (drive-by CSRF) writes against the locally bound server.
// Browsers send Sec-Fetch-Site on every request; reject anything cross-site or
// cross-origin. A missing header means a non-browser client (the user's own curl),
// which is allowed. The legitimate UI uses relative-path fetches, which are
// same-origin and pass.
const ALLOWED_ORIGINS = new Set([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
])

export function isSameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site")
  if (site && site !== "same-origin" && site !== "same-site" && site !== "none") {
    return false
  }
  const origin = req.headers.get("origin")
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return false
  }
  return true
}
