// Client config for the in-app MCP server. Shown only while the token is revealed.

/** claude_desktop_config.json entry: the app's own --mcp-stdio shim (checks the server's identity). */
export function claudeDesktopSnippet(s: { execPath: string; url: string; token: string }): string {
  return JSON.stringify(
    {
      mcpServers: {
        storeos: {
          command: s.execPath,
          args: ['--mcp-stdio'],
          env: { STOREOS_MCP_URL: s.url, STOREOS_MCP_TOKEN: s.token },
        },
      },
    },
    null,
    2
  );
}

// POSIX shell single quotes (macOS/Linux shells, PowerShell).
const quote = (v: string): string => `'${v.replace(/'/g, `'\\''`)}'`;

/** Claude Code over HTTP. The token lands in shell history, and direct HTTP skips the identity check. */
export function claudeCodeCommand(s: { url: string; token: string }): string {
  return `claude mcp add --transport http storeos ${quote(s.url)} --header ${quote(`Authorization: Bearer ${s.token}`)}`;
}
