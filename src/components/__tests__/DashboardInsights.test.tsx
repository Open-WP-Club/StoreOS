import { screen, fireEvent, within } from '@testing-library/react';
import { renderWithRouter, createMockProduct, createMockOrder } from '../../__test_utils__';
import DashboardInsights from '../dashboard/DashboardInsights';
import useAppSettings from '../../stores/appSettingsStore';
import useStoreConfig from '../../stores/storeConfigStore';
import useSettings from '../../stores/settingsStore';
import { setCurrentLanguage } from '../../utils/i18n';

const lowProducts = (n: number, name?: string) =>
  Array.from({ length: n }, (_, i) =>
    createMockProduct({
      id: 100 + i,
      name: name ?? `Low ${i}`,
      stock_quantity: 1,
      images: [{ id: 1, src: 'x' } as never],
    })
  );

beforeEach(() => {
  setCurrentLanguage('en');
  useAppSettings.setState({ dismissedInsights: {} });
  useSettings.setState({ lowStockThreshold: 5 });
  useStoreConfig.setState({ currentStoreId: 's1' });
});

describe('DashboardInsights', () => {
  it('shows one card per kind with count and up to 5 linked items', () => {
    renderWithRouter(<DashboardInsights products={lowProducts(8)} orders={[]} />);
    const card = screen.getByRole('article', { name: 'Low stock' });
    expect(within(card).getAllByRole('link')).toHaveLength(5);
    expect(within(card).getByText('8')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: /Low 0/ })).toHaveAttribute(
      'href',
      '/products/100'
    );
    expect(within(card).getByText('+3 more')).toBeInTheDocument();
  });

  it('dismiss hides the card and persists per store', () => {
    const { unmount } = renderWithRouter(
      <DashboardInsights products={lowProducts(2)} orders={[]} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hide "Low stock" for 7 days' }));
    expect(screen.queryByRole('article', { name: 'Low stock' })).toBeNull();
    expect(useAppSettings.getState().isInsightDismissed('s1', 'lowStock')).toBe(true);
    unmount();
    useStoreConfig.setState({ currentStoreId: 's2' });
    renderWithRouter(<DashboardInsights products={lowProducts(2)} orders={[]} />);
    expect(screen.getByRole('article', { name: 'Low stock' })).toBeInTheDocument();
  });

  it('renders nothing when there are no insights', () => {
    const { container } = renderWithRouter(<DashboardInsights products={[]} orders={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows "not enough history" instead of a stagnant list', () => {
    const p = createMockProduct({ stock_quantity: 50, images: [{ id: 1, src: 'x' } as never] });
    renderWithRouter(<DashboardInsights products={[p]} orders={[createMockOrder()]} />);
    expect(screen.getByText(/Not enough order history/)).toBeInTheDocument();
  });

  it('does not stretch a note-only card to its neighbour’s height', () => {
    const p = createMockProduct({ stock_quantity: 1, images: [{ id: 1, src: 'x' } as never] });
    renderWithRouter(<DashboardInsights products={[p]} orders={[createMockOrder()]} />);
    const stagnant = screen.getByRole('article', { name: 'Stagnant products' });
    expect(stagnant.parentElement).toHaveClass('items-start');
    expect(within(stagnant).queryByRole('list')).toBeNull();
  });

  it('renders store text as text, not HTML', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const { container } = renderWithRouter(
      <DashboardInsights products={lowProducts(1, evil)} orders={[]} />
    );
    expect(screen.getByText(new RegExp(evil.replace(/[()]/g, '\\$&')))).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('does not crash on a corrupt dismissedInsights', () => {
    useAppSettings.setState({ dismissedInsights: null as never });
    renderWithRouter(<DashboardInsights products={lowProducts(1)} orders={[]} />);
    expect(screen.getByRole('article', { name: 'Low stock' })).toBeInTheDocument();
  });

  it('moves focus to the next heading when the last card is dismissed', () => {
    renderWithRouter(
      <>
        <DashboardInsights products={lowProducts(2)} orders={[]} />
        <section>
          <h2>Next section</h2>
        </section>
      </>
    );
    // dismiss every card; the focus ends on the next heading when the section goes away
    while (screen.queryAllByRole('button', { name: /^Hide / }).length > 0) {
      fireEvent.click(screen.getAllByRole('button', { name: /^Hide / })[0]!);
    }
    expect(screen.queryByRole('region', { name: 'Insights' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Next section' })).toHaveFocus();
  });
});
