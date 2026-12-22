import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Bot, Copy, Check } from 'lucide-react';
import NumberInput from '../NumberInput';
import useAppSettings from '../../stores/appSettingsStore';
import useStoreConfig from '../../stores/storeConfigStore';
import useActivityLog from '../../stores/activityLogStore';
import { useMcpStatus } from '../../hooks/useMcpStatus';
import { claudeCodeCommand, claudeDesktopSnippet } from '../../utils/mcpSnippets';
import { tx, type TextKey } from '../../utils/i18n';
import type { McpConfig, McpStatus } from '../../types/electron';

const TOKEN_VISIBLE_MS = 60_000;

const REASONS: Record<string, TextKey> = {
  disabled: 'settings.mcpReasonDisabled',
  locked: 'settings.mcpReasonLocked',
  'window-closed': 'settings.mcpReasonWindowClosed',
  quit: 'settings.mcpReasonQuit',
  idle: 'settings.mcpReasonIdle',
  rotated: 'settings.mcpReasonRotated',
  'auth-failures': 'settings.mcpReasonAuthFailures',
};

// Go's errors are fixed English strings (internal/app/mcp.go); show our own text, never the raw message.
function errorText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/confirmation is open|wait a moment/i.test(m)) return tx('settings.mcpErrBusy');
  if (/not confirmed/i.test(m)) return tx('settings.mcpErrDeclined');
  if (/changed while/i.test(m)) return tx('settings.mcpErrChanged');
  if (/locked|window is closed/i.test(m)) return tx('settings.mcpErrLocked');
  if (/could not start/i.test(m)) return tx('settings.mcpErrStart');
  return tx('settings.mcpErrGeneric');
}

function CopyButton({ text, label }: { text: string; label: string }): ReactElement {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      aria-label={`${tx('settings.mcpCopy')}: ${label}`}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })
      }
    >
      {copied ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? tx('settings.mcpCopied') : tx('settings.mcpCopy')}
    </button>
  );
}

const pre =
  'mt-2 overflow-x-auto whitespace-pre rounded-lg bg-gray-100 p-3 text-xs text-gray-800 dark:bg-gray-900 dark:text-gray-200';
const note = 'text-sm text-gray-600 dark:text-gray-400';
const warn =
  'rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-300';
const danger =
  'rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-700 dark:bg-red-900/30 dark:text-red-300';

function NetworkForm({
  cfg,
  disabled,
  onSave,
}: {
  cfg: McpConfig;
  disabled: boolean;
  onSave: (patch: Partial<McpConfig>) => void;
}): ReactElement {
  const [fixed, setFixed] = useState(cfg.port !== 0);
  const [port, setPort] = useState(cfg.port || 41234);
  const [idle, setIdle] = useState(cfg.idle_minutes || 30);
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-300">
          {tx('settings.mcpPort')}
        </legend>
        <div className="flex flex-wrap items-center gap-4 text-sm text-gray-700 dark:text-gray-300">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="mcp-port"
              checked={!fixed}
              disabled={disabled}
              onChange={() => setFixed(false)}
            />
            {tx('settings.mcpPortRandom')}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="mcp-port"
              checked={fixed}
              disabled={disabled}
              onChange={() => setFixed(true)}
            />
            {tx('settings.mcpPortFixed')}
          </label>
          {fixed && (
            <NumberInput
              className="input input-sm w-28"
              aria-label={tx('settings.mcpPort')}
              value={port}
              min={1024}
              max={65535}
              fallback={41234}
              disabled={disabled}
              onValueChange={setPort}
            />
          )}
        </div>
      </fieldset>
      <div>
        <label
          htmlFor="mcp-idle"
          className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300"
        >
          {tx('settings.mcpIdle')}
        </label>
        <NumberInput
          id="mcp-idle"
          className="input input-sm w-28"
          value={idle}
          min={5}
          max={240}
          fallback={30}
          disabled={disabled}
          onValueChange={setIdle}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={disabled}
          onClick={() => onSave({ port: fixed ? port : 0, idle_minutes: idle })}
        >
          {tx('settings.mcpSaveNetwork')}
        </button>
        <span className={note}>{tx('settings.mcpNextStart')}</span>
      </div>
    </div>
  );
}

/**
 * Settings for the in-app MCP server. The page only asks: every widening (enable, more stores,
 * personal data, writes, start at launch, a new fixed port, token reveal, rotation) is confirmed
 * in a native dialog by Go, and a refusal leaves Go's config, which the UI shows, unchanged.
 * The token lives only in this component's state while shown, and hides after 60 s.
 */
export default function SettingsMcp(): ReactElement | null {
  const mcp = window.electronAPI?.mcp;
  const [status, setStatus] = useMcpStatus();
  const language = useAppSettings((s) => s.language);
  const stores = useStoreConfig((s) => s.stores);
  const entries = useActivityLog((s) => s.entries);
  const recent = useMemo(
    () => entries.filter((e) => e.action.startsWith('mcp_')).slice(0, 20),
    [entries]
  );
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<McpConfig | null>(null);
  const [error, setError] = useState('');
  const [token, setToken] = useState('');
  const section = useRef<HTMLElement>(null);
  const loaded = status !== null;

  useEffect(() => {
    if (!token) return;
    const t = setTimeout(() => setToken(''), TOKEN_VISIBLE_MS);
    return () => clearTimeout(t);
  }, [token]);

  useEffect(() => {
    if (!mcp) return;
    return mcp.onStatus((s) => {
      if (!s.running) setToken('');
    });
  }, [mcp]);

  useEffect(() => {
    if (loaded && window.location.hash.endsWith('#mcp')) section.current?.scrollIntoView?.();
  }, [loaded]);

  if (!mcp) return null;

  const request = async (fn: () => Promise<McpStatus | void>): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      const s = await fn();
      if (s) setStatus(s);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setDraft(null);
    }
  };

  const cfg = draft ?? status?.config;
  const change = (patch: Partial<McpConfig>): void => {
    if (!status) return;
    const next = { ...status.config, ...patch };
    setDraft(next);
    void request(() => mcp.configure(next, language));
  };
  const toggleStore = (id: string, on: boolean): void => {
    if (!cfg) return;
    change({ store_ids: on ? [...cfg.store_ids, id] : cfg.store_ids.filter((s) => s !== id) });
  };

  const isRunning = !!status?.running;
  const shownToken = isRunning ? token : '';
  const reason = !isRunning && status ? REASONS[status.stopReason] : undefined;

  return (
    <section
      id="mcp"
      ref={section}
      aria-labelledby="mcp-title"
      className="card space-y-4 p-6"
      aria-busy={busy}
    >
      <div className="flex items-center gap-3">
        <Bot className="h-5 w-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        <h2 id="mcp-title" className="text-lg font-semibold text-gray-900 dark:text-white">
          {tx('settings.mcpTitle')}
        </h2>
      </div>
      <p className={note}>{tx('settings.mcpIntro')}</p>

      {status && (
        <p role="status" className="text-sm font-medium text-gray-900 dark:text-white">
          {isRunning ? (
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />
              {tx('settings.mcpRunning', status.port, status.connections)}
            </span>
          ) : (
            tx('settings.mcpStopped')
          )}
          {reason && (
            <span className="ml-2 font-normal text-gray-600 dark:text-gray-400">
              {tx('settings.mcpStopReason', tx(reason))}
            </span>
          )}
        </p>
      )}

      {status && !isRunning && status.stopReason === 'auth-failures' && (
        <p className={danger}>{tx('settings.mcpAuthFailures')}</p>
      )}
      {status?.saveFailed && <p className={danger}>{tx('settings.mcpSaveFailed')}</p>}
      {status?.writesSuspended && <p className={warn}>{tx('settings.mcpWritesSuspended')}</p>}
      {(status?.fixedPort || (cfg && cfg.port !== 0)) && (
        <p className={warn}>{tx('settings.mcpFixedPortWarning')}</p>
      )}

      {busy && (
        <p role="status" className="text-sm text-blue-700 dark:text-blue-300">
          {tx('settings.mcpWaiting')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {status && !isRunning && (
        <>
          <p className={warn}>{tx('settings.mcpRisk')}</p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void request(() => mcp.enable(language))}
          >
            {tx('settings.mcpEnable')}
          </button>
        </>
      )}

      {status && (isRunning || status.config.start_at_launch) && (
        <div className="flex flex-wrap gap-2">
          {isRunning && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() =>
                  shownToken
                    ? setToken('')
                    : void request(async () => setToken(await mcp.token(language)))
                }
              >
                {shownToken ? tx('settings.mcpHideToken') : tx('settings.mcpShowToken')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => {
                  setToken('');
                  void request(() => mcp.rotate(language));
                }}
              >
                {tx('settings.mcpRotate')}
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={() => {
              setToken('');
              void request(() => mcp.disable());
            }}
          >
            {tx('settings.mcpDisable')}
          </button>
        </div>
      )}

      {isRunning && !shownToken && <p className={note}>{tx('settings.mcpTokenHidden')}</p>}

      {status && shownToken && (
        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                {tx('settings.mcpTokenLabel')}
              </span>
              <CopyButton text={shownToken} label={tx('settings.mcpTokenLabel')} />
            </div>
            <pre className={pre}>{shownToken}</pre>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                {tx('settings.mcpDesktopTitle')}
              </h3>
              <CopyButton
                text={claudeDesktopSnippet({
                  execPath: status.execPath,
                  url: status.url,
                  token: shownToken,
                })}
                label={tx('settings.mcpDesktopTitle')}
              />
            </div>
            <p className={note}>{tx('settings.mcpDesktopHelp')}</p>
            <pre className={pre}>
              {claudeDesktopSnippet({
                execPath: status.execPath,
                url: status.url,
                token: shownToken,
              })}
            </pre>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                {tx('settings.mcpCodeTitle')}
              </h3>
              <CopyButton
                text={claudeCodeCommand({ url: status.url, token: shownToken })}
                label={tx('settings.mcpCodeTitle')}
              />
            </div>
            <pre className={pre}>{claudeCodeCommand({ url: status.url, token: shownToken })}</pre>
            <p className={`${warn} mt-2`}>{tx('settings.mcpCodeWarning')}</p>
          </div>
        </div>
      )}

      {cfg && (
        <div className="space-y-4 border-t border-gray-200 pt-4 dark:border-gray-700">
          <fieldset disabled={busy}>
            <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
              {tx('settings.mcpStores')}
            </legend>
            <div className="space-y-1">
              {stores.map((s) => (
                <label
                  key={s.id}
                  className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300"
                >
                  <input
                    type="checkbox"
                    checked={cfg.store_ids.includes(s.id)}
                    onChange={(e) => toggleStore(s.id, e.target.checked)}
                  />
                  {s.name}
                </label>
              ))}
            </div>
            {cfg.store_ids.length === 0 && (
              <p className={`${note} mt-1`}>{tx('settings.mcpNoStores')}</p>
            )}
          </fieldset>

          <fieldset disabled={busy} className="space-y-2">
            {(
              [
                ['show_personal_data', 'settings.mcpPersonalData'],
                ['allow_writes', 'settings.mcpWrites'],
                ['start_at_launch', 'settings.mcpStartAtLaunch'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300"
              >
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={cfg[key]}
                  onChange={(e) => change({ [key]: e.target.checked })}
                />
                <span>{tx(label)}</span>
              </label>
            ))}
          </fieldset>

          <NetworkForm
            key={`${cfg.port}-${cfg.idle_minutes}`}
            cfg={cfg}
            disabled={busy}
            onSave={change}
          />
        </div>
      )}

      <div className="border-t border-gray-200 pt-4 dark:border-gray-700">
        <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-white">
          {tx('settings.mcpRecent')}
        </h3>
        {recent.length === 0 ? (
          <p className={note}>{tx('settings.mcpNoRecent')}</p>
        ) : (
          <ul className="space-y-1 text-xs text-gray-700 dark:text-gray-300">
            {recent.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-2">
                <time className="text-gray-500 dark:text-gray-400" dateTime={e.timestamp}>
                  {new Date(e.timestamp).toLocaleString()}
                </time>
                <span className="font-medium">{e.entityName}</span>
                {e.storeName && <span>{e.storeName}</span>}
                {e.details && <span className="text-gray-500 dark:text-gray-400">{e.details}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
