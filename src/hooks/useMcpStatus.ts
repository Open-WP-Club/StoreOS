import { useEffect, useState } from 'react';
import type { McpStatus } from '../types/electron';

/** Live MCP status from Go (null until known, or without the bridge). */
export function useMcpStatus(): [McpStatus | null, (s: McpStatus) => void] {
  const [status, setStatus] = useState<McpStatus | null>(null);
  useEffect(() => {
    const mcp = window.electronAPI?.mcp;
    if (!mcp) return;
    let live = true;
    mcp.status().then(
      (s) => live && setStatus((cur) => cur ?? s),
      () => {}
    );
    const off = mcp.onStatus((s) => live && setStatus(s));
    return () => {
      live = false;
      off();
    };
  }, []);
  return [status, setStatus];
}
