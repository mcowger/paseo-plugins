/**
 * Scheme-less loopback addresses in Markdown prose, such as `localhost:5173/admin`.
 * Paseo owns `http(s)://` and authored links, so those never reach a plugin matcher.
 * A port is required so a plain mention of "localhost" stays plain text.
 * The lookbehind excludes every path character, which the host requires for linear matching.
 */
export const LOCALHOST_LINK_PATTERN =
  /(?<![\w~:/?#@!$&*+,;=%.\x2d\x5b\x5d])(?:localhost|127\.0\.0\.1|\[::1\]):\d{1,5}(?![\w@-])(?:[/?#](?:[\w~:/?#@!$&*+,;=%.\x2d\x5b\x5d]*[\w~/#@$&*+=%\x2d\x5d])?)?/;

const WHOLE_MATCH = new RegExp(`^(?:${LOCALHOST_LINK_PATTERN.source})$`);

/** The HTTP URL a matched address names, or null when it is not a usable loopback address. */
export function localhostLinkUrl(text: string): string | null {
  if (!WHOLE_MATCH.test(text)) return null;
  // React Native's URL implementation doesn't enforce the port range.
  const port = Number(/:(\d+)(?:[/?#]|$)/.exec(text)?.[1]);
  return port > 0 && port <= 65535 ? `http://${text}` : null;
}
