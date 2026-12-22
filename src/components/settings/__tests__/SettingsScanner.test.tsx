import { render, screen, fireEvent } from '@testing-library/react';
import SettingsScanner from '../SettingsScanner';
import SettingsPrinter from '../SettingsPrinter';
import useAppSettings from '../../../stores/appSettingsStore';
import { setCurrentLanguage } from '../../../utils/i18n';

describe('SettingsScanner', () => {
  beforeEach(() => {
    setCurrentLanguage('en');
    useAppSettings.setState({ scannerEnabled: true, scannerMaxGapMs: 50 });
  });

  it('is its own card with the toggle and the gap field', () => {
    render(<SettingsScanner />);
    expect(screen.getByRole('heading', { name: 'Barcode scanner' })).toBeInTheDocument();
    const gap = screen.getByLabelText('Gap between characters (ms)');
    fireEvent.change(gap, { target: { value: '999' } });
    fireEvent.blur(gap);
    expect(useAppSettings.getState().scannerMaxGapMs).toBe(200);
    fireEvent.click(screen.getByLabelText('Use a barcode scanner in POS'));
    expect(useAppSettings.getState().scannerEnabled).toBe(false);
    expect(gap).toBeDisabled();
  });

  it('shows Bulgarian text', () => {
    setCurrentLanguage('bg');
    render(<SettingsScanner />);
    expect(screen.getByRole('heading', { name: 'Баркод скенер' })).toBeInTheDocument();
    expect(screen.getByLabelText('Интервал между знаци (ms)')).toBeInTheDocument();
  });

  it('is no longer part of the printer card', () => {
    const noop = () => {};
    render(
      <SettingsPrinter
        language="en"
        defaultPrinter={null}
        setDefaultPrinter={noop}
        autoPrintReceipt={false}
        setAutoPrintReceipt={noop}
        receiptShowLogo={false}
        setReceiptShowLogo={noop}
        receiptVatRate={20}
        setReceiptVatRate={noop}
        maxDiscountPercent={10}
        setMaxDiscountPercent={noop}
        openCashDrawer={false}
        setOpenCashDrawer={noop}
      />
    );
    expect(screen.queryByText('Gap between characters (ms)')).not.toBeInTheDocument();
  });
});
