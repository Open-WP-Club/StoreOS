import { act } from '@testing-library/react';
import type { McpAudit, McpCall, McpConfig, McpStatus } from '../types/electron';

type Mcp = NonNullable<NonNullable<Window['electronAPI']>['mcp']>;

export const mcpConfig = (over: Partial<McpConfig> = {}): McpConfig => ({
  store_ids: [],
  show_personal_data: false,
  allow_writes: false,
  start_at_launch: false,
  idle_minutes: 30,
  port: 0,
  ...over,
});

export const mcpStatus = (over: Partial<McpStatus> = {}): McpStatus => ({
  running: false,
  port: 0,
  connections: 0,
  stopReason: '',
  authFailures: 0,
  config: mcpConfig(),
  url: '',
  execPath: '/Applications/StoreOS.app/Contents/MacOS/StoreOS',
  writesSuspended: false,
  fixedPort: false,
  saveFailed: false,
  ...over,
});

/** Installs window.electronAPI = { mcp } with vi.fn methods and event pushers. */
export function installFakeMcp(initial: McpStatus = mcpStatus()) {
  const subs = {
    call: new Set<(c: McpCall) => void>(),
    status: new Set<(s: McpStatus) => void>(),
    audit: new Set<(a: McpAudit) => void>(),
  };
  const on =
    <T>(set: Set<(v: T) => void>) =>
    (cb: (v: T) => void) => {
      set.add(cb);
      return () => void set.delete(cb);
    };
  const mcp = {
    status: vi.fn(() => Promise.resolve(initial)),
    enable: vi.fn(() => Promise.resolve(initial)),
    configure: vi.fn((cfg: McpConfig) => Promise.resolve({ ...initial, config: cfg })),
    disable: vi.fn(() => Promise.resolve(mcpStatus({ stopReason: 'disabled' }))),
    rotate: vi.fn(() => Promise.resolve(initial)),
    token: vi.fn(() => Promise.resolve('')),
    locked: vi.fn(() => Promise.resolve(initial)),
    autoStart: vi.fn(() => Promise.resolve(initial)),
    respond: vi.fn(() => Promise.resolve(true)),
    onCall: vi.fn(on(subs.call)),
    onStatus: vi.fn(on(subs.status)),
    onAudit: vi.fn(on(subs.audit)),
  } satisfies Mcp;
  (window as unknown as { electronAPI: unknown }).electronAPI = { mcp };
  return {
    mcp,
    pushStatus: (s: McpStatus) => act(() => subs.status.forEach((cb) => cb(s))),
    pushCall: (c: McpCall) => subs.call.forEach((cb) => cb(c)),
    pushAudit: (a: McpAudit) => act(() => subs.audit.forEach((cb) => cb(a))),
  };
}

export function removeFakeMcp(): void {
  delete (window as unknown as { electronAPI?: unknown }).electronAPI;
}
