import { useEffect, useRef } from 'react';
import {
  createBurstDetector,
  createDuplicateFilter,
  isModalOpen,
  isTextEntryTarget,
} from '../utils/barcodeScanner';

/**
 * Global scanner listener. Bursts typed into regular text inputs, scans while a dialog is open
 * and scanner double-sends of the same code are ignored.
 */
export function useBarcodeScanner(
  onScan: (code: string) => void,
  enabled = true,
  opts: { maxGapMs?: number } = {}
): void {
  const handler = useRef(onScan);
  useEffect(() => {
    handler.current = onScan;
  });
  const { maxGapMs } = opts;
  useEffect(() => {
    if (!enabled) return;
    const detect = createBurstDetector({ maxGapMs });
    const isDuplicate = createDuplicateFilter();
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const code = detect(e.key, e.timeStamp);
      if (code && !isTextEntryTarget(e.target) && !isModalOpen()) {
        e.preventDefault();
        if (!isDuplicate(code, e.timeStamp)) handler.current(code);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [enabled, maxGapMs]);
}
