/** Express app.use('*') consumes req.path; use the original path for page metadata/cache. */
export function originalPagePath(originalUrl: string) {
  return originalUrl.split(/[?#]/, 1)[0] || "/";
}
