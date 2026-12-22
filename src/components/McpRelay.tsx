import { useEffect } from 'react';
import useAppSettings, { isAppLocked } from '../stores/appSettingsStore';
import useStoreConfig from '../stores/storeConfigStore';
import useActivityLog from '../stores/activityLogStore';
import { runMcpCall } from '../platform/mcpRelay';
import type { McpAudit, McpStatus } from '../types/electron';

const quiet = (p: Promise<unknown>): void => void p.catch(() => {});

/**
 * Headless: answers MCP relay calls from Go, tells Go about the PIN lock (locked() / autoStart(),
 * the unlock signal) and writes MCP audit events to the activity log (tool name, store and result
 * only: never the tool's arguments). Does nothing without the Wails MCP bridge.
 */
export default function McpRelay(): null {
  useEffect(() => {
    const mcp = window.electronAPI?.mcp;
    if (!mcp) return;
    // Allowed store ids, from Go's status. Unknown until the first status: no store reachable.
    let allowed: string[] = [];
    let running: boolean | undefined;
    const storeName = (id: string) =>
      useStoreConfig.getState().stores.find((s) => s.id === id)?.name;
    const onStatus = (s: McpStatus): void => {
      allowed = Array.isArray(s?.config?.store_ids) ? s.config.store_ids : [];
      if (running !== undefined && running !== s.running) {
        useActivityLog.getState().logActivity({
          action: 'mcp_state',
          entityType: 'system',
          entityName: 'MCP',
          storeId: null,
          details: s.running ? `started, port ${s.port}` : `stopped: ${s.stopReason || '-'}`,
        });
      }
      running = s.running;
    };

    const offStatus = mcp.onStatus(onStatus);
    quiet(mcp.status().then(onStatus));

    const offCall = mcp.onCall((call) => {
      if (typeof call?.id !== 'string') return;
      const allStores = useStoreConfig.getState().stores;
      const stores = allStores.filter((s) => allowed.includes(s.id));
      void runMcpCall(call, { stores, allStores, isLocked: isAppLocked }).then((r) =>
        quiet(mcp.respond(call.id, r.ok, r.ok ? r.data : '', r.ok ? '' : r.error))
      );
    });

    const offAudit = mcp.onAudit((a: McpAudit) => {
      const result = a.ok ? 'ok' : a.write && !a.approved ? 'not approved' : 'failed';
      useActivityLog.getState().logActivity({
        action: a.write ? 'mcp_write' : 'mcp_call',
        entityType: 'system',
        entityName: String(a.tool).slice(0, 64),
        storeId: a.storeId || null,
        storeName: a.storeId ? storeName(a.storeId) : undefined,
        details: [result, a.error && String(a.error).slice(0, 200), `${a.millis} ms`]
          .filter(Boolean)
          .join(' · '),
      });
    });

    // Lock → stop MCP; unlock → autoStart (Go starts only with an approved start-at-launch).
    // The first check waits a tick so App's launch lock() has run (child effects run first).
    let last: boolean | undefined;
    const syncLock = (): void => {
      const locked = isAppLocked();
      if (locked === last) return;
      last = locked;
      quiet(locked ? mcp.locked() : mcp.autoStart());
    };
    const timer = setTimeout(syncLock, 0);
    const offLock = useAppSettings.subscribe(syncLock);

    return () => {
      clearTimeout(timer);
      offLock();
      offStatus();
      offCall();
      offAudit();
    };
  }, []);
  return null;
}
