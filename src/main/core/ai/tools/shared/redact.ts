const GITLAB_TOKEN = /\bgl[a-z]{2,8}-[A-Za-z0-9_-]{8,}/g;
const GITHUB_TOKEN = /\bgh[pousr]_[A-Za-z0-9_]{8,}|\bgithub_pat_[A-Za-z0-9_]{8,}/g;
const QNOTE_TOKEN = /\bqnrelay_[A-Za-z0-9_-]{8,}/g;
const AUTH_HEADER = /(Authorization\s*[:=]\s*)(Bearer\s+)?(\S+)/gi;
const PRIVATE_TOKEN_HEADER = /(PRIVATE-TOKEN\s*[:=]\s*)(\S+)/gi;
const TOKEN_QUERY = /([?&](?:private_token|access_token|token)=)([^&\s]+)/gi;

export function redactSecrets(text: string): string {
  if (!text) return text;
  return text
    .replace(GITLAB_TOKEN, '[已脱敏的令牌]')
    .replace(GITHUB_TOKEN, '[已脱敏的令牌]')
    .replace(QNOTE_TOKEN, '[已脱敏的令牌]')
    .replace(AUTH_HEADER, '$1$2[已脱敏的令牌]')
    .replace(PRIVATE_TOKEN_HEADER, '$1[已脱敏的令牌]')
    .replace(TOKEN_QUERY, '$1[已脱敏的令牌]');
}
