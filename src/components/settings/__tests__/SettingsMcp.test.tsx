import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import SettingsMcp from '../SettingsMcp';
import useAppSettings from '../../../stores/appSettingsStore';
import useStoreConfig from '../../../stores/storeConfigStore';
import useActivityLog from '../../../stores/activityLogStore';
import { setCurrentLanguage } from '../../../utils/i18n';
import {
  installFakeMcp,
  removeFakeMcp,
  mcpStatus,
  mcpConfig,
} from '../../../__test_utils__/fakeMcp';
import type { Store } from '../../../types';

const store = (id: string): Store => ({
  id,
  name: `Shop ${id}`,
  url: `https://${id}.test`,
  consumerKey: `ck_test_${id}`,
  consumerSecret: `cs_test_${id}`,
  createdAt: '2026-01-01T00:00:00Z',
  loadingSettings: {} as Store['loadingSettings'],
});
const TOKEN = 'tok_test_abcdefghijklmnopqrstuvwxyz0123456789';
const running = (over = {}) =>
  mcpStatus({ running: true, port: 41234, url: 'http://127.0.0.1:41234/mcp', ...over });

beforeEach(() => {
  setCurrentLanguage('en');
  useAppSettings.setState({ language: 'en' });
  useStoreConfig.setState({ stores: [store('s1'), store('s2')] });
  useActivityLog.setState({ entries: [] });
});
afterEach(() => {
  removeFakeMcp();
  vi.useRealTimers();
});

describe('SettingsMcp', () => {
  it('hidden without the mcp bridge', () => {
    const { container } = render(<SettingsMcp />);
    expect(container).toBeEmptyDOMElement();
  });

  it('enable calls the bridge and shows running state from the status event', async () => {
    const fake = installFakeMcp();
    let resolve: (v: ReturnType<typeof running>) => void = () => {};
    fake.mcp.enable.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<SettingsMcp />);
    expect(await screen.findByText(/Before you turn it on/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on AI access' }));
    expect(fake.mcp.enable).toHaveBeenCalledWith('en');
    expect(screen.getByText(/Waiting for your confirmation/)).toBeInTheDocument();
    fake.pushStatus(running({ connections: 2 }));
    await act(async () => resolve(running({ connections: 2 })));
    expect(screen.getByText('On · port 41234 · connections: 2')).toBeInTheDocument();
    expect(screen.queryByText(/Waiting for your confirmation/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off and revoke token' }));
    expect(fake.mcp.disable).toHaveBeenCalled();
  });

  it('a refused enable shows why', async () => {
    const fake = installFakeMcp();
    fake.mcp.enable.mockRejectedValue(new Error('not confirmed'));
    render(<SettingsMcp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on AI access' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/not confirmed in the StoreOS/);
    fake.mcp.enable.mockRejectedValue(new Error('another StoreOS confirmation is open'));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on AI access' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Wait a few seconds/));
  });

  it('no store is selected by default', async () => {
    installFakeMcp();
    render(<SettingsMcp />);
    const s1 = await screen.findByRole('checkbox', { name: 'Shop s1' });
    expect(s1).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Shop s2' })).not.toBeChecked();
    expect(screen.getByText(/No store selected/)).toBeInTheDocument();
  });

  it('a declined widening restores the previous checkbox value', async () => {
    const fake = installFakeMcp(mcpStatus({ config: mcpConfig({ store_ids: ['s1'] }) }));
    let reject: (e: Error) => void = () => {};
    fake.mcp.configure.mockReturnValue(new Promise((_, r) => (reject = r)));
    render(<SettingsMcp />);
    const writes = await screen.findByRole('checkbox', { name: /Allow changes/ });
    fireEvent.click(writes);
    expect(fake.mcp.configure).toHaveBeenCalledWith(
      mcpConfig({ store_ids: ['s1'], allow_writes: true }),
      'en'
    );
    expect(writes).toBeChecked(); // shows the request while the dialog is open
    expect(screen.getByText(/Waiting for your confirmation/)).toBeInTheDocument();
    await act(async () => reject(new Error('not confirmed')));
    expect(writes).not.toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent(/not confirmed/);

    // A store tick sends the new allow-list.
    fake.mcp.configure.mockImplementation((cfg) => Promise.resolve(mcpStatus({ config: cfg })));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Shop s2' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Shop s2' })).toBeChecked());
    expect(fake.mcp.configure).toHaveBeenLastCalledWith(
      mcpConfig({ store_ids: ['s1', 's2'] }),
      'en'
    );
  });

  it('token stays hidden until Show, snippets only then', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fake = installFakeMcp(running());
    fake.mcp.token.mockResolvedValue(TOKEN);
    const { container } = render(<SettingsMcp />);
    const show = await screen.findByRole('button', { name: 'Show token' });
    expect(container.textContent).not.toContain(TOKEN);
    expect(screen.queryByText('Claude Desktop (recommended)')).toBeNull();
    expect(fake.mcp.token).not.toHaveBeenCalled();

    fireEvent.click(show);
    expect(fake.mcp.token).toHaveBeenCalledWith('en');
    expect(await screen.findByText('Claude Desktop (recommended)')).toBeInTheDocument();
    expect(container.textContent).toContain(TOKEN);
    expect(container.textContent).toContain('--mcp-stdio');
    expect(screen.getByText(/stays in your shell history/)).toBeInTheDocument();
    expect(screen.getByText(/skips the server identity check/)).toBeInTheDocument();
    expect(window.location.href).not.toContain(TOKEN);
    expect(JSON.stringify(localStorage)).not.toContain(TOKEN);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(container.textContent).not.toContain(TOKEN);
    expect(screen.queryByText('Claude Desktop (recommended)')).toBeNull();

    // A stop hides it at once.
    fireEvent.click(screen.getByRole('button', { name: 'Show token' }));
    await screen.findByText('Claude Desktop (recommended)');
    fake.pushStatus(mcpStatus({ stopReason: 'locked' }));
    expect(container.textContent).not.toContain(TOKEN);
  });

  it('shows the warnings Go reports', async () => {
    installFakeMcp(
      running({
        fixedPort: true,
        writesSuspended: true,
        saveFailed: true,
        config: mcpConfig({ port: 41234 }),
      })
    );
    render(<SettingsMcp />);
    expect(await screen.findByText(/A fixed port is weaker/)).toBeInTheDocument();
    expect(screen.getByText(/Changes are paused/)).toBeInTheDocument();
    expect(screen.getByText(/could not be saved/)).toBeInTheDocument();
  });

  it('explains an auth-failures stop and the need for a new token', async () => {
    installFakeMcp(mcpStatus({ stopReason: 'auth-failures', authFailures: 20 }));
    render(<SettingsMcp />);
    expect(await screen.findByText(/token was revoked/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn on AI access' })).toBeInTheDocument();
  });

  it('lists the last MCP entries from the activity log', async () => {
    installFakeMcp();
    const log = useActivityLog.getState().logActivity;
    log({ action: 'stock_updated', entityType: 'product', storeId: 's1', entityName: 'Mug' });
    for (let i = 0; i < 25; i++) {
      log({ action: 'mcp_call', entityType: 'system', storeId: 's1', entityName: `tool_${i}` });
    }
    render(<SettingsMcp />);
    expect(await screen.findByText('tool_24')).toBeInTheDocument();
    expect(screen.queryByText('tool_4')).toBeNull();
    expect(screen.getByText('tool_5')).toBeInTheDocument();
    expect(screen.queryByText('Mug')).toBeNull();
  });
});
