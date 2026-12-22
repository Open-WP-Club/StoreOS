import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { createSecureStorage } from '../utils/secureStorage';
import { getCurrentLanguage, setCurrentLanguage, type Language } from '../utils/i18n';
import { MAX_DISCOUNT_PERCENT } from '../utils/posPricing';
import { hashPin, verifyPinHash, isLegacyHash } from '../utils/pinHash';
import { SCAN_MAX_GAP_MS, clampScanGap } from '../utils/barcodeScanner';
import { DEFAULT_VAT_MAP } from '../utils/fiscal';
import {
  DEFAULT_INSIGHT_THRESHOLDS,
  clampThresholds,
  type InsightKind,
  type InsightThresholds,
} from '../utils/insights';

const DISMISS_MS = 7 * 86_400_000;
const MAX_DISMISSALS = 100;

/** Serializes verifyPin calls. */
let pinQueue: Promise<void> = Promise.resolve();

export interface FiscalSettings {
  enabled: boolean;
  port: string;
  baud: number;
  operator: string;
  password: string;
  vatMap: string;
}
export const DEFAULT_FISCAL: FiscalSettings = {
  enabled: false,
  port: '',
  baud: 115200,
  operator: '1',
  password: '0000',
  vatMap: DEFAULT_VAT_MAP,
};

// ============================================
// Types
// ============================================

interface NoteTemplate {
  id: string;
  text: string;
}

export interface AppSettingsState {
  // Canned order-note templates
  noteTemplates: NoteTemplate[];

  // Language
  language: Language;

  // Printer
  defaultPrinter: string | null;
  autoPrintReceipt: boolean; // POS: print on checkout
  receiptShowLogo: boolean; // Receipt: print the store logo at the top
  receiptVatRate: number; // Receipt: VAT % included in prices; 0 hides the VAT line
  scannerEnabled: boolean; // POS: hardware barcode scanner listener
  scannerMaxGapMs: number; // POS: max gap between scanner keystrokes (20-200)
  maxDiscountPercent: number; // POS: highest % discount a cashier can apply (0-100)
  openCashDrawer: boolean; // POS: ESC/POS kick with the receipt (needs a named printer)
  fiscal: FiscalSettings; // Bulgarian fiscal device (Datecs FP, serial); untested on hardware

  insightThresholds: InsightThresholds; // Dashboard insights limits
  dismissedInsights: Record<string, number>; // `${storeId}:${kind}` -> hidden until (epoch ms); never backed up

  // Customers
  syncCustomerProfile: boolean; // Push/pull local tags+notes via WooCommerce customer meta_data (default OFF)

  csvExcelSepLine: boolean; // CSV exports start with `sep=,` so Excel in semicolon locales splits columns (default ON)

  // PIN Lock
  pinEnabled: boolean;
  pinCode: string | null; // Stored as hashed value
  pinLength: number; // Digits in the PIN (4-6); the lock screen auto-submits at this length. 0 = unknown (restored from an old backup): explicit Unlock
  pinTimeout: number; // Minutes of inactivity before lock (default 30)
  lastActivity: number | null; // Timestamp of last activity
  isLocked: boolean;
  failedPinAttempts: number;
  pinLockedUntil: number | null; // epoch ms; verifyPin refuses until then

  // App initialization
  isInitialized: boolean;
}

interface AppSettingsActions {
  // Language
  setLanguage: (language: Language) => void;

  // Printer
  setDefaultPrinter: (printer: string | null) => void;
  setAutoPrintReceipt: (v: boolean) => void;
  setReceiptVatRate: (v: number) => void;
  setMaxDiscountPercent: (v: number) => void;
  setScannerEnabled: (v: boolean) => void;
  setScannerMaxGapMs: (v: number) => void;
  setReceiptShowLogo: (v: boolean) => void;
  setOpenCashDrawer: (v: boolean) => void;
  setFiscal: (patch: Partial<FiscalSettings>) => void;

  setSyncCustomerProfile: (v: boolean) => void;
  setCsvExcelSepLine: (v: boolean) => void;
  setInsightThresholds: (patch: Partial<InsightThresholds>) => void;
  dismissInsight: (storeId: string, kind: InsightKind, now?: number) => void;
  isInsightDismissed: (storeId: string, kind: InsightKind, now?: number) => boolean;

  // PIN Lock
  setPinEnabled: (enabled: boolean) => void;
  setPinCode: (code: string | null) => Promise<void>;
  setPinTimeout: (minutes: number) => void;
  updateLastActivity: () => void;
  checkPinTimeout: () => boolean; // Returns true if should be locked
  lock: () => void;
  unlock: () => void;
  /** Throttled: after repeated failures returns false without checking until pinLockedUntil. */
  verifyPin: (code: string) => Promise<boolean>;

  // Note templates
  addNoteTemplate: (text: string) => void;
  updateNoteTemplate: (id: string, text: string) => void;
  deleteNoteTemplate: (id: string) => void;

  // App initialization
  setInitialized: (initialized: boolean) => void;

  // Reset
  resetAppSettings: () => void;
}

export type AppSettingsStore = AppSettingsState & AppSettingsActions;

// ============================================
// Helper Functions
// ============================================

const FREE_ATTEMPTS = 5;
const BASE_LOCKOUT_MS = 30_000;
const MAX_LOCKOUT_MS = 15 * 60_000;

// 30s after the 5th failure, doubling each further failure, capped at 15 min.
export function lockoutMs(failures: number): number {
  if (failures < FREE_ATTEMPTS) return 0;
  return Math.min(BASE_LOCKOUT_MS * 2 ** (failures - FREE_ATTEMPTS), MAX_LOCKOUT_MS);
}

// ============================================
// Store
// ============================================

const useAppSettings = create<AppSettingsStore>()(
  persist(
    (set, get) => ({
      // Initial state
      language: getCurrentLanguage(),
      defaultPrinter: null,
      autoPrintReceipt: false,
      receiptShowLogo: false,
      receiptVatRate: 20,
      maxDiscountPercent: MAX_DISCOUNT_PERCENT,
      scannerEnabled: true,
      scannerMaxGapMs: SCAN_MAX_GAP_MS,
      openCashDrawer: false,
      fiscal: DEFAULT_FISCAL,
      setFiscal: (patch) => set((s) => ({ fiscal: { ...s.fiscal, ...patch } })),
      syncCustomerProfile: false,
      csvExcelSepLine: true,
      insightThresholds: DEFAULT_INSIGHT_THRESHOLDS,
      dismissedInsights: {},
      setInsightThresholds: (patch) =>
        set((s) => ({ insightThresholds: { ...s.insightThresholds, ...clampThresholds(patch) } })),
      dismissInsight: (storeId, kind, now = Date.now()) =>
        set((s) => {
          const live = Object.entries(s.dismissedInsights).filter(
            ([, until]) => typeof until === 'number' && until > now
          );
          live.push([`${storeId}:${kind}`, now + DISMISS_MS]);
          // Newest expiry last; keep only the most recent entries so the map cannot grow without bound.
          const kept = Object.fromEntries(
            [...new Map(live).entries()].sort((a, b) => a[1] - b[1]).slice(-MAX_DISMISSALS)
          );
          return { dismissedInsights: kept };
        }),
      isInsightDismissed: (storeId, kind, now = Date.now()) => {
        const until = get().dismissedInsights?.[`${storeId}:${kind}`];
        return typeof until === 'number' && until > now;
      },
      pinEnabled: false,
      pinCode: null,
      pinLength: 4,
      pinTimeout: 30, // 30 minutes default
      lastActivity: null,
      isLocked: false,
      failedPinAttempts: 0,
      pinLockedUntil: null,
      isInitialized: false,
      noteTemplates: [],

      addNoteTemplate: (text: string) => {
        const t = text.trim();
        if (!t) return;
        set((s) => ({ noteTemplates: [...s.noteTemplates, { id: crypto.randomUUID(), text: t }] }));
      },
      updateNoteTemplate: (id: string, text: string) => {
        const t = text.trim();
        if (!t) return;
        set((s) => ({
          noteTemplates: s.noteTemplates.map((n) => (n.id === id ? { ...n, text: t } : n)),
        }));
      },
      deleteNoteTemplate: (id: string) => {
        set((s) => ({ noteTemplates: s.noteTemplates.filter((n) => n.id !== id) }));
      },

      // Language
      setLanguage: (language: Language) => {
        set({ language });
      },

      // Printer
      setDefaultPrinter: (printer: string | null) => {
        set({ defaultPrinter: printer });
      },
      setAutoPrintReceipt: (v: boolean) => set({ autoPrintReceipt: v }),
      setReceiptVatRate: (v: number) => set({ receiptVatRate: v }),
      setMaxDiscountPercent: (v: number) =>
        set({ maxDiscountPercent: Math.min(100, Math.max(0, Number.isFinite(v) ? v : 0)) }),
      setScannerEnabled: (v: boolean) => set({ scannerEnabled: v }),
      setScannerMaxGapMs: (v: number) => set({ scannerMaxGapMs: clampScanGap(v) }),
      setReceiptShowLogo: (v: boolean) => set({ receiptShowLogo: v }),
      setOpenCashDrawer: (v: boolean) => set({ openCashDrawer: v }),
      setSyncCustomerProfile: (v: boolean) => set({ syncCustomerProfile: v }),
      setCsvExcelSepLine: (v: boolean) => set({ csvExcelSepLine: v }),

      // PIN Lock
      setPinEnabled: (enabled: boolean) => {
        set({ pinEnabled: enabled });
        if (!enabled) {
          set({ pinCode: null, isLocked: false });
        }
      },

      setPinCode: async (code: string | null) => {
        set({
          pinCode: code ? await hashPin(code) : null,
          pinLength: code ? code.length : 4,
          failedPinAttempts: 0,
          pinLockedUntil: null,
        });
      },

      setPinTimeout: (minutes: number) => {
        set({ pinTimeout: Math.max(1, Math.min(120, minutes)) });
      },

      updateLastActivity: () => {
        set({ lastActivity: Date.now() });
      },

      checkPinTimeout: (): boolean => {
        const state = get();
        if (!state.pinEnabled || !state.pinCode) return false;
        if (!state.lastActivity) return true; // No activity recorded, should lock

        const timeoutMs = state.pinTimeout * 60 * 1000;
        const timeSinceActivity = Date.now() - state.lastActivity;

        if (timeSinceActivity > timeoutMs) {
          set({ isLocked: true });
          return true;
        }
        return false;
      },

      lock: () => {
        const state = get();
        if (state.pinEnabled && state.pinCode) {
          set({ isLocked: true });
        }
      },

      unlock: () => {
        set({ isLocked: false, lastActivity: Date.now() });
      },

      verifyPin: (code: string): Promise<boolean> => {
        // One check at a time, each reading the counters when its turn starts: overlapping calls
        // (rapid submits) cannot all read the same failedPinAttempts and dodge the lockout.
        const run = pinQueue.then(async (): Promise<boolean> => {
          const { pinCode, pinLockedUntil, failedPinAttempts } = get();
          if (!pinCode) return true;
          if (pinLockedUntil && Date.now() < pinLockedUntil) return false;

          if (await verifyPinHash(code, pinCode)) {
            set({ failedPinAttempts: 0, pinLockedUntil: null });
            // Migrate legacy 32-bit hash to salted PBKDF2 on successful unlock.
            if (isLegacyHash(pinCode)) set({ pinCode: await hashPin(code) });
            return true;
          }
          const failures = failedPinAttempts + 1;
          const wait = lockoutMs(failures);
          set({ failedPinAttempts: failures, pinLockedUntil: wait ? Date.now() + wait : null });
          return false;
        });
        pinQueue = run.then(
          () => undefined,
          () => undefined
        );
        return run;
      },

      // App initialization
      setInitialized: (initialized: boolean) => {
        set({ isInitialized: initialized });
      },

      // Reset
      resetAppSettings: () => {
        set({
          language: 'bg',
          defaultPrinter: null,
          autoPrintReceipt: false,
          receiptShowLogo: false,
          receiptVatRate: 20,
          maxDiscountPercent: MAX_DISCOUNT_PERCENT,
          scannerEnabled: true,
          scannerMaxGapMs: SCAN_MAX_GAP_MS,
          openCashDrawer: false,
          fiscal: DEFAULT_FISCAL,
          syncCustomerProfile: false,
          csvExcelSepLine: true,
          insightThresholds: DEFAULT_INSIGHT_THRESHOLDS,
          dismissedInsights: {},
          pinEnabled: false,
          pinCode: null,
          pinLength: 4,
          pinTimeout: 30,
          lastActivity: null,
          isLocked: false,
          failedPinAttempts: 0,
          pinLockedUntil: null,
          noteTemplates: [],
        });
      },
    }),
    {
      name: 'woocommerce-app-settings',
      // Encrypted via OS keychain (fiscal password, PIN hash); plaintext fallback without the desktop bridge.
      storage: createJSONStorage(() => createSecureStorage()),
      // Hydration happens before the language subscriber below exists, so push the saved language
      // to tx() here; otherwise a saved English UI starts in Bulgarian.
      // Stored values are untrusted: a corrupt insights field must never reach the UI.
      merge: (persisted, current) => {
        const p = (
          persisted && typeof persisted === 'object' ? persisted : {}
        ) as Partial<AppSettingsState>;
        const rawDismissed = p.dismissedInsights;
        const dismissedInsights: Record<string, number> = {};
        if (rawDismissed && typeof rawDismissed === 'object' && !Array.isArray(rawDismissed)) {
          const horizon = Date.now() + DISMISS_MS;
          for (const [k, v] of Object.entries(rawDismissed).slice(0, MAX_DISMISSALS)) {
            // A timestamp beyond now + 7 days cannot come from dismissInsight: drop it.
            if (typeof v === 'number' && Number.isFinite(v) && v <= horizon)
              dismissedInsights[k] = v;
          }
        }
        return {
          ...current,
          ...p,
          insightThresholds: {
            ...DEFAULT_INSIGHT_THRESHOLDS,
            ...clampThresholds(p.insightThresholds),
          },
          dismissedInsights,
        };
      },
      onRehydrateStorage: () => (state) => {
        if (state) setCurrentLanguage(state.language);
      },
      partialize: (state): Omit<AppSettingsState, 'isInitialized' | 'isLocked'> => ({
        language: state.language,
        defaultPrinter: state.defaultPrinter,
        autoPrintReceipt: state.autoPrintReceipt,
        receiptShowLogo: state.receiptShowLogo,
        receiptVatRate: state.receiptVatRate,
        maxDiscountPercent: state.maxDiscountPercent,
        scannerEnabled: state.scannerEnabled,
        scannerMaxGapMs: state.scannerMaxGapMs,
        openCashDrawer: state.openCashDrawer,
        fiscal: state.fiscal,
        syncCustomerProfile: state.syncCustomerProfile,
        csvExcelSepLine: state.csvExcelSepLine,
        insightThresholds: state.insightThresholds,
        dismissedInsights: state.dismissedInsights,
        pinEnabled: state.pinEnabled,
        pinCode: state.pinCode,
        pinLength: state.pinLength,
        pinTimeout: state.pinTimeout,
        lastActivity: state.lastActivity,
        failedPinAttempts: state.failedPinAttempts,
        pinLockedUntil: state.pinLockedUntil,
        noteTemplates: state.noteTemplates,
      }),
    }
  )
);

export default useAppSettings;

useAppSettings.subscribe?.((state, prev) => {
  if (state.language !== prev.language) setCurrentLanguage(state.language);
});

/** True while the PIN lock screen is up. Read at event time so stale closures can't act behind it. */
export const isAppLocked = (): boolean => {
  const s = useAppSettings.getState();
  return s.isLocked && s.pinEnabled && !!s.pinCode;
};
