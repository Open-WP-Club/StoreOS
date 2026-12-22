import { claudeDesktopSnippet, claudeCodeCommand } from '../mcpSnippets';

const url = 'http://127.0.0.1:41234/mcp';
const token = 'tok_test_0123456789abcdefghijklmnopqrstuv';

describe('mcpSnippets', () => {
  it('snippet JSON parses and contains the args and env', () => {
    const execPath = 'C:\\Program Files\\StoreOS\\StoreOS "x".exe';
    const parsed = JSON.parse(claudeDesktopSnippet({ execPath, url, token })) as {
      mcpServers: { storeos: { command: string; args: string[]; env: Record<string, string> } };
    };
    expect(parsed.mcpServers.storeos).toEqual({
      command: execPath,
      args: ['--mcp-stdio'],
      env: { STOREOS_MCP_URL: url, STOREOS_MCP_TOKEN: token },
    });
  });

  it('claudeCodeCommand quotes the header', () => {
    expect(claudeCodeCommand({ url, token })).toBe(
      `claude mcp add --transport http storeos '${url}' --header 'Authorization: Bearer ${token}'`
    );
    expect(claudeCodeCommand({ url: "http://x/'; rm -rf ~ #", token: 't' })).toContain(
      `'http://x/'\\''; rm -rf ~ #'`
    );
  });
});
