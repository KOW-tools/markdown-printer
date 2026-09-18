export function getGitHubAlertType(text: string): string | null {
  return text.trim().match(/^\\?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i)?.[1].toLowerCase() ?? null
}
