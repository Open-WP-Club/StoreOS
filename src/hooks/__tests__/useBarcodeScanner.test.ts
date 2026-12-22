import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useBarcodeScanner } from '../useBarcodeScanner';

/** Dispatches a code as keydowns `gap` ms apart (timeStamp is set explicitly), then Enter. */
function scan(code: string, gap: number, start = 1000): number {
  let t = start;
  for (const key of [...code, 'Enter']) {
    const e = new KeyboardEvent('keydown', { key, bubbles: true });
    Object.defineProperty(e, 'timeStamp', { value: t });
    document.body.dispatchEvent(e);
    t += gap;
  }
  return t;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('useBarcodeScanner', () => {
  it('ignores a scan while any aria-modal dialog is open', () => {
    const onScan = vi.fn();
    renderHook(() => useBarcodeScanner(onScan));
    document.body.innerHTML = '<div aria-modal="true"></div>';
    scan('TEE-001', 5);
    expect(onScan).not.toHaveBeenCalled();
    document.body.innerHTML = '';
    scan('TEE-001', 5, 5000);
    expect(onScan).toHaveBeenCalledWith('TEE-001');
  });

  it('uses maxGapMs from options', () => {
    const slow = vi.fn();
    const { unmount } = renderHook(() => useBarcodeScanner(slow, true, { maxGapMs: 100 }));
    scan('TEE-001', 80);
    expect(slow).toHaveBeenCalledTimes(1);
    unmount();
    const strict = vi.fn();
    renderHook(() => useBarcodeScanner(strict, true, { maxGapMs: 50 }));
    scan('TEE-001', 80);
    expect(strict).not.toHaveBeenCalled();
  });

  it('drops a double-send of the same code', () => {
    const onScan = vi.fn();
    renderHook(() => useBarcodeScanner(onScan));
    const end = scan('TEE-001', 5);
    scan('TEE-001', 5, end + 20);
    expect(onScan).toHaveBeenCalledTimes(1);
  });

  it('does nothing when disabled', () => {
    const onScan = vi.fn();
    renderHook(() => useBarcodeScanner(onScan, false));
    scan('TEE-001', 5);
    expect(onScan).not.toHaveBeenCalled();
  });
});
