export interface UpdateState {
  status:
    | 'disabled'
    | 'idle'
    | 'checking'
    | 'available'
    | 'up-to-date'
    | 'downloading'
    | 'downloaded'
    | 'error';
  currentVersion: string;
  version?: string;
  percent?: number;
  error?: string;
}

/** In-app MCP server settings, held by Go (mcp.json); JSON is snake_case. */
export interface McpConfig {
  store_ids: string[];
  show_personal_data: boolean;
  allow_writes: boolean;
  start_at_launch: boolean;
  /** 5..240 (0 → 30). */
  idle_minutes: number;
  /** 0 = random, else 1024..65535. */
  port: number;
}

/** Never carries the token. */
export interface McpStatus {
  running: boolean;
  port: number;
  connections: number;
  /** "launch"|"disabled"|"locked"|"window-closed"|"quit"|"idle"|"auth-failures"|"rotated"|"" */
  stopReason: string;
  authFailures: number;
  config: McpConfig;
  /** "" when stopped, else http://127.0.0.1:<port>/mcp */
  url: string;
  execPath: string;
  writesSuspended: boolean;
  fixedPort: boolean;
  saveFailed: boolean;
}

/** A relay request from Go: data only, executed by src/platform/mcpRelay.ts from a fixed table. */
export interface McpCall {
  id: string;
  op: string;
  storeId: string;
  /** The store's URL as Go granted it; a store with another URL is refused. */
  storeUrl?: string;
  args: Record<string, unknown>;
}

export interface McpAudit {
  tool: string;
  storeId: string;
  write: boolean;
  approved: boolean;
  ok: boolean;
  millis: number;
  error: string;
}

/**
 * The bridge between the app and the desktop shell (Wails, see src/platform/wails.ts). It keeps the name
 * `window.electronAPI` from the Electron app; renaming it is a separate, mechanical change.
 */
declare global {
  interface Window {
    electronAPI?: {
      /** Returns an unsubscribe function. */
      onClearCache: (callback: () => void) => () => void;
      showNotification: (payload: { title: string; body: string; route?: string }) => void;
      /** Returns an unsubscribe function. */
      onNotificationClicked: (callback: (data: { route?: string }) => void) => () => void;
      /** Opens WP Admin in the system browser (https, or http on localhost). Resolves false if rejected. */
      openWpAdmin: (url: string) => Promise<boolean>;
      /** Scheduled-report output; the folder is chosen natively and held by the main process. */
      reports: {
        getDir: () => Promise<string | null>;
        chooseDir: () => Promise<string | null>;
        save: (
          filename: string,
          data: string | Uint8Array
        ) => Promise<{ success: boolean; path?: string; error?: string }>;
      };
      /** Wails only: blob downloads do not work there, so this asks where to save. */
      saveFile?: (filename: string, data: Blob) => Promise<void>;
      /** Wails only: window.print() does nothing in WKWebView, so this opens the native print dialog. */
      printWindow?: () => Promise<void>;
      /** System printer names (empty when unavailable). */
      getPrinters: () => Promise<string[]>;
      /** 80mm receipt print; openDrawer sends ESC/POS kick (needs a named printer; untested on hardware). */
      receipt: {
        print: (payload: {
          html: string;
          printer: string | null;
          openDrawer: boolean;
        }) => Promise<{ success: boolean; error?: string }>;
      };
      /** Bulgarian fiscal device (Datecs FP over serial); untested on hardware. */
      fiscal: {
        sale: (
          payload: unknown
        ) => Promise<{ success: boolean; error?: string; ambiguous?: boolean }>;
        report: (payload: unknown) => Promise<{ success: boolean; error?: string }>;
      };
      /** Auto-backup output (separate folder; names are patterned and validated in main). */
      backups: {
        getDir: () => Promise<string | null>;
        chooseDir: () => Promise<string | null>;
        save: (
          filename: string,
          data: string,
          keep: number
        ) => Promise<{ success: boolean; path?: string; error?: string }>;
        readLatest: () => Promise<{
          success: boolean;
          name?: string;
          data?: string;
          error?: string;
        }>;
      };
      /** Auto-update via GitHub Releases; nothing downloads/installs without an explicit call. */
      updater: {
        getState: () => Promise<UpdateState | null>;
        check: () => Promise<void>;
        download: () => Promise<void>;
        install: () => Promise<void>;
        /** Returns an unsubscribe function. */
        onStatus: (callback: (state: UpdateState) => void) => () => void;
      };
      /**
       * Wails only: the in-app MCP server. Every widening call (enable, configure, rotate, token)
       * shows a native confirmation in Go and rejects when refused, busy or locked.
       */
      mcp?: {
        status: () => Promise<McpStatus>;
        enable: (lang: string) => Promise<McpStatus>;
        configure: (cfg: McpConfig, lang: string) => Promise<McpStatus>;
        disable: () => Promise<McpStatus>;
        rotate: (lang: string) => Promise<McpStatus>;
        /** "" while stopped. */
        token: (lang: string) => Promise<string>;
        /** Call when the PIN lock engages. */
        locked: () => Promise<McpStatus>;
        /** Call when mounted unlocked and after every unlock (it is the unlock signal). */
        autoStart: () => Promise<McpStatus>;
        respond: (id: string, ok: boolean, data: string, error: string) => Promise<boolean>;
        /** Each returns an unsubscribe function. */
        onCall: (callback: (call: McpCall) => void) => () => void;
        onStatus: (callback: (status: McpStatus) => void) => () => void;
        onAudit: (callback: (audit: McpAudit) => void) => () => void;
      };
      /** Synchronous bridge variant (the Electron app's; no current shell provides it); both return null when unavailable. */
      secureStorage?: {
        encrypt: (text: string) => string | null;
        decrypt: (b64: string) => string | null;
      };
      /** Wails only: OS-keychain encryption over async calls that reject on failure. */
      secureStorageAsync?: {
        encrypt: (text: string) => Promise<string>;
        decrypt: (b64: string) => Promise<string>;
      };
    };
  }
}
