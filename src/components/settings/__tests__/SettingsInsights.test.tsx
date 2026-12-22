import { render, screen, fireEvent } from '@testing-library/react';
import SettingsInsights from '../SettingsInsights';
import useAppSettings from '../../../stores/appSettingsStore';
import { DEFAULT_INSIGHT_THRESHOLDS } from '../../../utils/insights';
import { setCurrentLanguage } from '../../../utils/i18n';

describe('SettingsInsights', () => {
  beforeEach(() => {
    setCurrentLanguage('en');
    useAppSettings.setState({ insightThresholds: { ...DEFAULT_INSIGHT_THRESHOLDS } });
  });
  it('changes thresholds and clamps on blur', () => {
    render(<SettingsInsights />);
    const days = screen.getByLabelText('Stagnant after (days)');
    fireEvent.change(days, { target: { value: '90' } });
    expect(useAppSettings.getState().insightThresholds.stagnantDays).toBe(90);
    fireEvent.change(days, { target: { value: '9999' } });
    fireEvent.blur(days);
    expect(useAppSettings.getState().insightThresholds.stagnantDays).toBe(365);
    fireEvent.change(days, { target: { value: '' } });
    fireEvent.blur(days);
    expect(useAppSettings.getState().insightThresholds.stagnantDays).toBe(60);
  });
});
