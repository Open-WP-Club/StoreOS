import { ReactElement, useState, useEffect, useRef } from 'react';
import { Lock, X, AlertCircle } from 'lucide-react';
import useAppSettings from '../stores/appSettingsStore';
import appIcon from '../../assets/icon.svg';
import { tx } from '../utils/i18n';

// pinLength 0 = unknown (a PIN restored from a backup that did not record its length): nothing
// auto-submits, the user submits with the check key or Enter, and the length is learned on success.
const MAX_UNKNOWN_PIN = 12;

export default function PinLockScreen(): ReactElement | null {
  const isLocked = useAppSettings((state) => state.isLocked);
  const pinEnabled = useAppSettings((state) => state.pinEnabled);
  const pinCode = useAppSettings((state) => state.pinCode);
  const pinLength = useAppSettings((state) => state.pinLength);
  const verifyPin = useAppSettings((state) => state.verifyPin);
  const unlock = useAppSettings((state) => state.unlock);

  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);
  // Set synchronously when a check starts, cleared when it and the error display are done: rapid
  // Enter/clicks cannot start overlapping checks.
  const checking = useRef(false);

  const shouldShow = isLocked && pinEnabled && pinCode;

  // Take focus when the lock appears so nothing behind it keeps keyboard focus.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shouldShow) rootRef.current?.focus();
  }, [shouldShow]);

  const unknownLength = pinLength === 0;

  const submit = (candidate: string): void => {
    if (checking.current) return;
    checking.current = true;
    setTimeout(async () => {
      const ok = await verifyPin(candidate).catch(() => false);
      if (ok) {
        checking.current = false;
        if (unknownLength) useAppSettings.setState({ pinLength: candidate.length });
        unlock();
        setPin('');
      } else {
        const { pinLockedUntil } = useAppSettings.getState();
        const secs = pinLockedUntil ? Math.ceil((pinLockedUntil - Date.now()) / 1000) : 0;
        setError(
          secs > 0 ? tx('common.tooManyAttemptsTryAgain', secs) : tx('common.incorrectPinCode')
        );
        setShake(true);
        setTimeout(() => {
          setShake(false);
          setPin('');
          checking.current = false;
        }, 500);
      }
    }, 100);
  };

  const handleKeyPress = (key: string): void => {
    if (!shouldShow || checking.current) return;

    setError('');
    if (key === 'clear') {
      setPin('');
    } else if (key === 'backspace') {
      setPin((prev) => prev.slice(0, -1));
    } else if (key === 'submit') {
      if (unknownLength && pin.length > 0) submit(pin);
    } else if (pin.length < (unknownLength ? MAX_UNKNOWN_PIN : pinLength)) {
      const newPin = pin + key;
      setPin(newPin);
      if (!unknownLength && newPin.length === pinLength) submit(newPin);
    }
  };

  // Keyboard support
  useEffect(() => {
    if (!shouldShow) return;

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Tab') {
        // keep focus on the lock screen: nothing outside it may be reached
        e.preventDefault();
        const items = Array.from(
          rootRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []
        );
        const at = items.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : (at + 1) % items.length;
        (items[next] ?? rootRef.current)?.focus();
        return;
      }
      if (e.repeat && e.key === 'Enter') return;
      // a focused button handles Enter itself (click); don't also submit
      if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return;
      if (e.key >= '0' && e.key <= '9') {
        handleKeyPress(e.key);
      } else if (e.key === 'Backspace') {
        handleKeyPress('backspace');
      } else if (e.key === 'Enter') {
        handleKeyPress('submit');
      } else if (e.key === 'Escape') {
        handleKeyPress('clear');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  // Don't render if not locked or PIN not set up
  if (!shouldShow) {
    return null;
  }

  const numpadKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'backspace'];
  const dots = unknownLength ? Math.max(pin.length, 4) : pinLength;

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={tx('pos.pinLock')}
      className="fixed inset-0 outline-none bg-white dark:bg-gray-900 flex items-center justify-center z-[9999]"
    >
      <div className={`text-center ${shake ? 'animate-shake' : ''}`}>
        {/* Logo */}
        <div className="w-20 h-20 mx-auto mb-6 bg-gray-100 dark:bg-gray-800 rounded-xl flex items-center justify-center border border-gray-200 dark:border-gray-700">
          <img src={appIcon} alt="" aria-hidden="true" className="w-12 h-12 object-contain" />
        </div>

        {/* Lock Icon */}
        <div className="flex items-center justify-center gap-2 mb-2">
          <Lock className="w-5 h-5 text-gray-400" />
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
            {tx('common.locked')}
          </h2>
        </div>

        <p className="text-gray-500 dark:text-gray-400 mb-8">{tx('common.enterYourPinCodeTo')}</p>

        {/* PIN Display */}
        <div className="flex justify-center gap-3 mb-8">
          {Array.from({ length: dots }, (_, i) => (
            <div
              key={i}
              className={`w-4 h-4 rounded-full border-2 transition-all duration-200 ${
                pin.length > i
                  ? 'bg-blue-500 border-blue-500 scale-110'
                  : 'border-gray-300 dark:border-gray-600'
              }`}
            />
          ))}
        </div>

        {/* Error Message */}
        {error && (
          <div className="flex items-center justify-center gap-2 mb-4 text-red-500">
            <AlertCircle className="w-4 h-4" />
            <span className="text-sm">{error}</span>
          </div>
        )}

        {/* Numpad */}
        <div className="grid grid-cols-3 gap-3 w-64 mx-auto">
          {numpadKeys.map((key) => (
            <button
              key={key}
              onClick={() => handleKeyPress(key)}
              className={`h-16 rounded-xl font-semibold text-xl transition-all duration-150 active:scale-95 ${
                key === 'clear'
                  ? 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-900/50'
                  : key === 'backspace'
                    ? 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              {key === 'clear' ? (
                <X className="w-6 h-6 mx-auto" />
              ) : key === 'backspace' ? (
                '⌫'
              ) : (
                key
              )}
            </button>
          ))}
        </div>

        {unknownLength && (
          <button
            type="button"
            onClick={() => handleKeyPress('submit')}
            disabled={pin.length === 0}
            className="btn btn-primary mt-4 w-64"
          >
            {tx('common.unlock')}
          </button>
        )}

        {/* Hint */}
        <p className="text-gray-500 dark:text-gray-500 text-xs mt-6">
          {tx('common.typeDigitsOnTheKeyboard')}
        </p>
      </div>

      {/* CSS for shake animation */}
      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          10%, 30%, 50%, 70%, 90% { transform: translateX(-5px); }
          20%, 40%, 60%, 80% { transform: translateX(5px); }
        }
        .animate-shake {
          animation: shake 0.5s ease-in-out;
        }
      `}</style>
    </div>
  );
}
