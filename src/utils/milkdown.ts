/** Restore GitHub alert markers escaped by Milkdown's CommonMark serializer. */
export function normalizeGitHubAlertMarkers(markdown: string): string {
  const alertMarker = /^(\s*>\s*)\\?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/gim
  return markdown.replace(alertMarker, (_match, prefix: string, type: string) => `${prefix}[!${type.toUpperCase()}]`)
}
