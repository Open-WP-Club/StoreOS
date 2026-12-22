import { render } from '@testing-library/react';
import ResultsSummary from '../ResultsSummary';
import { setCurrentLanguage } from '../../utils/i18n';

describe('ResultsSummary', () => {
  afterEach(() => setCurrentLanguage('en'));

  it('keeps the spaces between the text and the numbers (en)', () => {
    setCurrentLanguage('en');
    const { container } = render(<ResultsSummary shown={6} total={6} noun="customers" />);
    expect(container.textContent).toBe('Showing 6 of 6 customers');
  });

  it('keeps the spaces in Bulgarian and trims a padded noun', () => {
    setCurrentLanguage('bg');
    const { container } = render(<ResultsSummary shown={3} total={9} noun=" поръчки" />);
    expect(container.textContent).toBe('Показани 3 от 9 поръчки');
  });
});
