import { render, waitFor, act } from '@testing-library/react';
import McpRelay from '../McpRelay';
import useAppSettings from '../../stores/appSettingsStore';
import useStoreConfig from '../../stores/storeConfigStore';
import useActivityLog from '../../stores/activityLogStore';
import { installFakeMcp, removeFakeMcp, mcpStatus, mcpConfig } from '../../__test_utils__/fakeMcp';
import type { Store } from '../../types';

const store = (id: string): Store => ({
  id,
  name: `Shop ${id}`,
  url: `https://${id}.test`,
  consumerKey: `ck_test_${id}`,
  consumerSecret: `cs_test_${id}`,
  createdAt: '2026-01-01T00:00:00Z',
  loadingSettings: {} as Store['loadingSettings'],
});
const ID = '0123456789abcdef0123456789abcdef';

beforeEach(() => {
  useStoreConfig.setState({ stores: [store('s1'), store('s2')] });
  useAppSettings.setState({ isLocked: false, pinEnabled: false, pinCode: null });
  useActivityLog.setState({ entries: [] });
});
afterEach(removeFakeMcp);

describe('McpRelay', () => {
  it('renders nothing and does nothing without the bridge', () => {
    const { container } = render(<McpRelay />);
    expect(container).toBeEmptyDOMElement();
  });

  it('answers a call through respond, only with allowed stores', async () => {
    const fake = installFakeMcp(
      mcpStatus({ running: true, config: mcpConfig({ store_ids: ['s2'] }) })
    );
    render(<McpRelay />);
    await waitFor(() => expect(fake.mcp.status).toHaveBeenCalled());
    await act(async () => {});
    fake.pushCall({ id: ID, op: 'stores', storeId: '', args: {} });
    await waitFor(() =>
      expect(fake.mcp.respond).toHaveBeenCalledWith(
        ID,
        true,
        '[{"id":"s2","name":"Shop s2","url":"https://s2.test"}]',
        ''
      )
    );
    fake.pushCall({ id: ID, op: 'orders.get', storeId: 's1', args: { id: 1 } });
    await waitFor(() =>
      expect(fake.mcp.respond).toHaveBeenLastCalledWith(ID, false, '', 'unknown store')
    );
    fake.pushCall({ id: ID, op: 'constructor', storeId: 's2', args: {} });
    await waitFor(() =>
      expect(fake.mcp.respond).toHaveBeenLastCalledWith(ID, false, '', 'unknown operation')
    );
  });

  it('refuses calls while locked', async () => {
    const fake = installFakeMcp(
      mcpStatus({ running: true, config: mcpConfig({ store_ids: ['s1'] }) })
    );
    useAppSettings.setState({ isLocked: true, pinEnabled: true, pinCode: 'hash' });
    render(<McpRelay />);
    await act(async () => {});
    fake.pushCall({ id: ID, op: 'stores', storeId: '', args: {} });
    await waitFor(() => expect(fake.mcp.respond).toHaveBeenCalledWith(ID, false, '', 'locked'));
  });

  it('calls autoStart when mounted unlocked, locked() when the PIN lock engages', async () => {
    const fake = installFakeMcp();
    useAppSettings.setState({ pinEnabled: true, pinCode: 'hash' });
    render(<McpRelay />);
    await waitFor(() => expect(fake.mcp.autoStart).toHaveBeenCalledTimes(1));
    expect(fake.mcp.locked).not.toHaveBeenCalled();
    act(() => useAppSettings.getState().lock());
    expect(fake.mcp.locked).toHaveBeenCalledTimes(1);
    act(() => useAppSettings.getState().unlock());
    expect(fake.mcp.autoStart).toHaveBeenCalledTimes(2);
  });

  it('never calls autoStart before the launch lock engages', async () => {
    const fake = installFakeMcp();
    useAppSettings.setState({ pinEnabled: true, pinCode: 'hash' });
    render(<McpRelay />);
    // What App does in its own (parent) mount effect, right after the children's effects.
    act(() => useAppSettings.getState().lock());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    expect(fake.mcp.locked).toHaveBeenCalledTimes(1);
    expect(fake.mcp.autoStart).not.toHaveBeenCalled();
  });

  it('logs audit events without tool arguments', async () => {
    const fake = installFakeMcp();
    render(<McpRelay />);
    fake.pushAudit({
      tool: 'update_stock',
      storeId: 's1',
      write: true,
      approved: false,
      ok: false,
      millis: 1200,
      error: 'not confirmed',
      // An unexpected field must not reach the log.
      ...({ args: { note: 'secret-arg' } } as object),
    });
    fake.pushAudit({
      tool: 'list_orders',
      storeId: 's1',
      write: false,
      approved: false,
      ok: true,
      millis: 30,
      error: '',
    });
    const [read, write] = useActivityLog.getState().entries;
    expect(write).toMatchObject({
      action: 'mcp_write',
      entityName: 'update_stock',
      storeId: 's1',
      storeName: 'Shop s1',
    });
    expect(write?.details).toContain('not approved');
    expect(read).toMatchObject({ action: 'mcp_call', entityName: 'list_orders' });
    expect(JSON.stringify(useActivityLog.getState().entries)).not.toMatch(
      /secret-arg|ck_test|cs_test/
    );
  });

  it('logs start and stop transitions', async () => {
    const fake = installFakeMcp();
    render(<McpRelay />);
    await act(async () => {});
    fake.pushStatus(mcpStatus({ running: true, port: 4100 }));
    fake.pushStatus(mcpStatus({ running: false, stopReason: 'locked' }));
    const details = useActivityLog.getState().entries.map((e) => [e.action, e.details]);
    expect(details).toEqual([
      ['mcp_state', 'stopped: locked'],
      ['mcp_state', 'started, port 4100'],
    ]);
  });
});
