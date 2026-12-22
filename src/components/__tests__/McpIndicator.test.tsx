import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import McpIndicator from '../McpIndicator';
import { setCurrentLanguage } from '../../utils/i18n';
import { installFakeMcp, removeFakeMcp, mcpStatus } from '../../__test_utils__/fakeMcp';

beforeEach(() => setCurrentLanguage('en'));
afterEach(removeFakeMcp);

describe('McpIndicator', () => {
  it('is absent without the bridge or while stopped', async () => {
    const { container, unmount } = render(<McpIndicator />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    const fake = installFakeMcp();
    const r = render(<McpIndicator />);
    await waitFor(() => expect(fake.mcp.status).toHaveBeenCalled());
    expect(r.container).toBeEmptyDOMElement();
  });

  it('indicator shows connection count and stops on click', async () => {
    const fake = installFakeMcp();
    render(<McpIndicator />);
    fake.pushStatus(mcpStatus({ running: true, port: 4000, connections: 3 }));
    const open = await screen.findByRole('button', { name: /AI access is on, 3 connections/ });
    expect(open).toHaveTextContent('AI access · 3');
    fireEvent.click(open);
    expect(window.location.hash).toBe('#/settings#mcp');
    fireEvent.click(screen.getByRole('button', { name: 'Stop AI access' }));
    expect(fake.mcp.disable).toHaveBeenCalled();
    fake.pushStatus(mcpStatus({ running: false, stopReason: 'disabled' }));
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull());
  });
});
