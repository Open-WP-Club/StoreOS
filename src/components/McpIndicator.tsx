import type { ReactElement } from 'react';
import { Square } from 'lucide-react';
import { useMcpStatus } from '../hooks/useMcpStatus';
import { tx } from '../utils/i18n';

/** Title-bar badge, shown whenever the MCP server runs; one click stops it. */
export default function McpIndicator(): ReactElement | null {
  const [status, setStatus] = useMcpStatus();
  const mcp = window.electronAPI?.mcp;
  if (!mcp || !status?.running) return null;
  return (
    <div className="flex items-center gap-1 rounded-lg bg-red-50 px-1 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/30 dark:text-red-300">
      <button
        type="button"
        className="flex items-center gap-1.5 rounded-lg px-1"
        aria-label={tx('settings.mcpIndicatorOpen', status.connections)}
        title={tx('settings.mcpIndicatorOpen', status.connections)}
        onClick={() => {
          window.location.hash = '#/settings#mcp';
        }}
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" aria-hidden="true" />
        {tx('settings.mcpIndicator', status.connections)}
      </button>
      <button
        type="button"
        className="rounded-lg p-0.5 hover:bg-red-100 dark:hover:bg-red-900/50"
        aria-label={tx('settings.mcpIndicatorStop')}
        title={tx('settings.mcpIndicatorStop')}
        onClick={() => void mcp.disable().then(setStatus, () => {})}
      >
        <Square className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  );
}
