import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { AlertTriangle, CheckCircle2, LogOut, ScanLine, Utensils } from 'lucide-react';
import { ApiError, api } from '../api';

interface ServedOrder {
  id: number;
  orderReference: string;
  status: 'served';
  student: {
    fullName: string;
    registrationNumber: string;
  };
  items: {
    mealId: number;
    name: string;
    quantity: number;
  }[];
}

type VerificationResult =
  | { valid: true; message: string; order: ServedOrder }
  | { valid: false; code: string; message: string };

type DisplayState =
  | { type: 'idle' }
  | { type: 'checking'; id: number }
  | { type: 'verified'; id: number; order: ServedOrder }
  | { type: 'warning'; id: number; code: string; message: string };

interface RecentOrder {
  id: number;
  order: ServedOrder;
  servedAt: number;
}

function playTone(contextRef: { current: AudioContext | null }, kind: 'success' | 'error') {
  try {
    const AudioContextConstructor = window.AudioContext;
    if (!AudioContextConstructor) return;
    const context = contextRef.current ?? new AudioContextConstructor();
    contextRef.current = context;
    void context.resume().then(() => {
      const start = context.currentTime;
      const notes = kind === 'success'
        ? [{ frequency: 880, offset: 0 }, { frequency: 1174, offset: 0.13 }]
        : [{ frequency: 180, offset: 0 }, { frequency: 130, offset: 0.18 }];
      for (const note of notes) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = kind === 'success' ? 'sine' : 'sawtooth';
        oscillator.frequency.setValueAtTime(note.frequency, start + note.offset);
        gain.gain.setValueAtTime(0.0001, start + note.offset);
        gain.gain.exponentialRampToValueAtTime(kind === 'success' ? 0.24 : 0.3, start + note.offset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + note.offset + (kind === 'success' ? 0.34 : 0.42));
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(start + note.offset);
        oscillator.stop(start + note.offset + (kind === 'success' ? 0.35 : 0.43));
      }
    }).catch((error: unknown) => {
      console.error('Counter audio playback could not start.', error);
    });
  } catch (error) {
    console.error('Counter audio is unavailable.', error);
  }
}

function orderedItems(items: ServedOrder['items']): string {
  return items.map((item) => `${item.quantity}x ${item.name}`).join(', ');
}

function warningTitle(code: string): string {
  if (code === 'USED') return 'ALREADY USED';
  if (code === 'EXPIRED') return 'TICKET EXPIRED';
  if (code === 'UNPAID') return 'PAYMENT NOT CONFIRMED';
  if (code === 'STAFF_NOT_MAPPED') return 'COUNTER NOT LINKED';
  if (code === 'INVALID') return 'INVALID TICKET';
  return 'VERIFICATION FAILED';
}

export function CounterView() {
  const [counterAuthorized, setCounterAuthorized] = useState(false);
  const [checkingCounterSession, setCheckingCounterSession] = useState(true);
  const [counterPin, setCounterPin] = useState('');
  const [counterAuthError, setCounterAuthError] = useState('');
  const [authenticatingCounter, setAuthenticatingCounter] = useState(false);
  const [lockingCounter, setLockingCounter] = useState(false);
  const [display, setDisplay] = useState<DisplayState>({ type: 'idle' });
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [cameraStatus, setCameraStatus] = useState('Starting optional camera scanner…');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraRetryCount, setCameraRetryCount] = useState(0);
  const [manualToken, setManualToken] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const scanInputRef = useRef<HTMLInputElement>(null);
  const manualInputRef = useRef<HTMLInputElement>(null);
  const sequenceRef = useRef(0);
  const timeoutRef = useRef<number | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const audioContextRef = useRef<AudioContext | null>(null);
  const cameraTokenRef = useRef('');
  const cameraLastSeenRef = useRef(0);
  const cameraClearTimerRef = useRef<number | null>(null);
  const activeTokensRef = useRef(new Set<string>());

  useEffect(() => {
    let cancelled = false;
    void api<{ authenticated: boolean }>('/api/counter/session')
      .then(() => {
        if (!cancelled) setCounterAuthorized(true);
      })
      .catch((error: unknown) => {
        if (!cancelled && (!(error instanceof ApiError) || error.status !== 401)) {
          setCounterAuthError(error instanceof Error ? error.message : 'Could not check the counter session.');
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingCounterSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const unlockCounter = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!/^\d{4}$/.test(counterPin)) {
      setCounterAuthError('Enter the four-digit Counter PIN.');
      return;
    }
    setAuthenticatingCounter(true);
    setCounterAuthError('');
    try {
      await api<{ authenticated: boolean }>('/api/counter/authenticate', {
        method: 'POST',
        body: JSON.stringify({ pin: counterPin }),
      });
      setCounterAuthorized(true);
      setCounterPin('');
      setCounterAuthError('');
    } catch (error) {
      setCounterAuthError(error instanceof Error ? error.message : 'Could not unlock the serving counter.');
    } finally {
      setAuthenticatingCounter(false);
    }
  };

  const lockCounter = async () => {
    setLockingCounter(true);
    setCounterAuthError('');
    try {
      await api('/api/counter/logout', { method: 'POST' });
      setCounterAuthorized(false);
      setCounterPin('');
      setRecentOrders([]);
      setDisplay({ type: 'idle' });
      setPendingCount(0);
      setManualToken('');
      setCameraActive(false);
      setCameraStatus('Camera stopped · USB scanner ready');
    } catch (error) {
      setCounterAuthError(error instanceof Error ? error.message : 'Could not lock the Serving Counter.');
    } finally {
      setLockingCounter(false);
    }
  };

  const focusScannerInput = useCallback(() => {
    if (
      counterAuthorized
      && document.visibilityState === 'visible'
      && document.activeElement !== manualInputRef.current
    ) {
      scanInputRef.current?.focus({ preventScroll: true });
    }
  }, [counterAuthorized]);

  const queueVerification = useCallback((rawToken: string, source: 'camera' | 'usb' | 'manual') => {
    if (!counterAuthorized) return;
    const token = rawToken.trim();
    if (!token || token.length > 512) return;

    if (source === 'camera') {
      const now = Date.now();
      const alreadySeen = cameraTokenRef.current === token && now - cameraLastSeenRef.current < 1200;
      cameraTokenRef.current = token;
      cameraLastSeenRef.current = now;
      if (cameraClearTimerRef.current !== null) window.clearTimeout(cameraClearTimerRef.current);
      cameraClearTimerRef.current = window.setTimeout(() => {
        cameraTokenRef.current = '';
      }, 700);
      if (alreadySeen) return;
    }
    if (activeTokensRef.current.has(token)) return;
    activeTokensRef.current.add(token);

    try {
      const AudioContextConstructor = window.AudioContext;
      if (AudioContextConstructor) {
        audioContextRef.current ??= new AudioContextConstructor();
        void audioContextRef.current.resume().catch((error: unknown) => {
          console.error('Counter audio playback could not be unlocked.', error);
        });
      }
    } catch (error) {
      console.error('Counter audio is unavailable.', error);
    }

    const id = ++sequenceRef.current;
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
    setDisplay({ type: 'checking', id });
    setPendingCount((count) => count + 1);
    queueRef.current = queueRef.current.then(async () => {
      try {
        const result = await api<VerificationResult>('/api/qr-tickets/verify', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        if (result.valid) {
          const servedAt = Date.now();
          setRecentOrders((orders) => [
            { id: servedAt + id, order: result.order, servedAt },
            ...orders,
          ].slice(0, 4));
          playTone(audioContextRef, 'success');
          if (id === sequenceRef.current) {
            setDisplay({ type: 'verified', id, order: result.order });
            timeoutRef.current = window.setTimeout(() => {
              if (sequenceRef.current === id) setDisplay({ type: 'idle' });
            }, 15_000);
          }
        } else if (id === sequenceRef.current) {
          playTone(audioContextRef, 'error');
          setDisplay({ type: 'warning', id, code: result.code, message: result.message });
          timeoutRef.current = window.setTimeout(() => {
            if (sequenceRef.current === id) setDisplay({ type: 'idle' });
          }, 5_000);
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          setCounterAuthorized(false);
          setCounterAuthError('Counter access expired. Enter the PIN again.');
        }
        if (id === sequenceRef.current) {
          const code = error instanceof ApiError ? error.code ?? 'ERROR' : 'ERROR';
          const message = code === 'STAFF_NOT_MAPPED'
            ? 'Link this counter to exactly one UniCafe staff username using COUNTER_STAFF_USERNAME.'
            : error instanceof Error ? error.message : 'Ticket verification failed.';
          playTone(audioContextRef, 'error');
          setDisplay({ type: 'warning', id, code, message });
          timeoutRef.current = window.setTimeout(() => {
            if (sequenceRef.current === id) setDisplay({ type: 'idle' });
          }, 5_000);
        }
      } finally {
        activeTokensRef.current.delete(token);
        setPendingCount((count) => Math.max(0, count - 1));
      }
    });
  }, [counterAuthorized]);

  useEffect(() => {
    if (!counterAuthorized) return;
    focusScannerInput();
    const refocus = (event?: Event) => {
      const target = event?.target;
      if (target instanceof Element && target.closest('[data-manual-entry]')) return;
      focusScannerInput();
    };
    window.addEventListener('focus', refocus);
    document.addEventListener('click', refocus);
    const keepFocused = window.setInterval(refocus, 1500);
    return () => {
      window.removeEventListener('focus', refocus);
      document.removeEventListener('click', refocus);
      window.clearInterval(keepFocused);
    };
  }, [counterAuthorized, focusScannerInput]);

  useEffect(() => {
    if (!counterAuthorized) return;
    let disposed = false;
    let started = false;
    let scanner: Html5Qrcode | undefined;

    const startCamera = async () => {
      try {
        const cameras = await Html5Qrcode.getCameras();
        if (disposed) return;
        if (!cameras.length) {
          setCameraStatus('Webcam unavailable · USB scanner ready');
          return;
        }
        const camera = cameras.find(({ label }) => /back|rear|environment/i.test(label)) ?? cameras[0];
        scanner = new Html5Qrcode('counter-camera-reader', { verbose: false });
        await scanner.start(
          camera.id,
          { fps: 8, qrbox: { width: 220, height: 220 } },
          (decodedText) => queueVerification(decodedText, 'camera'),
          () => undefined,
        );
        started = true;
        if (disposed) {
          await scanner.stop();
          started = false;
          scanner.clear();
          return;
        }
        setCameraActive(true);
        setCameraStatus('Webcam scanner active · USB scanner ready');
      } catch (error) {
        if (scanner && started) {
          try {
            await scanner.stop();
          } catch (stopError) {
            console.error('Could not stop the counter camera after an error.', stopError);
          }
        }
        try {
          scanner?.clear();
        } catch (clearError) {
          console.error('Could not clear the counter camera after an error.', clearError);
        }
        if (!disposed) {
          setCameraActive(false);
          setCameraStatus(
            `${error instanceof Error ? error.message : 'Webcam unavailable'} · USB scanner ready`,
          );
        }
      }
    };

    void startCamera();
    return () => {
      disposed = true;
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
      if (cameraClearTimerRef.current !== null) window.clearTimeout(cameraClearTimerRef.current);
      if (scanner && started) {
        void scanner.stop().then(() => scanner?.clear()).catch((error: unknown) => {
          console.error('Could not stop the counter camera cleanly.', error);
        });
      }
      const audioContext = audioContextRef.current;
      audioContextRef.current = null;
      void audioContext?.close();
    };
  }, [cameraRetryCount, counterAuthorized, queueVerification]);

  const handleScannerKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const input = event.currentTarget;
    const token = input.value;
    input.value = '';
    queueVerification(token, 'usb');
  };

  const handleManualVerification = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = manualToken.trim();
    if (!token) return;
    queueVerification(token, 'manual');
    setManualToken('');
    manualInputRef.current?.blur();
    focusScannerInput();
  };

  const isWarning = display.type === 'warning';
  const activeOrder = display.type === 'verified' ? display.order : null;

  if (checkingCounterSession) {
    return (
      <main className="fixed inset-0 flex items-center justify-center bg-[#08120F] px-5 text-white">
        <p className="text-sm text-white/60">Checking Serving Counter access…</p>
      </main>
    );
  }

  if (!counterAuthorized) {
    return (
      <main className="fixed inset-0 flex items-center justify-center bg-[#08120F] px-5 text-white">
        <form
          onSubmit={(event) => void unlockCounter(event)}
          className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0D1B16] p-7 shadow-2xl"
        >
          <div className="mb-6 text-center">
            <Utensils className="mx-auto mb-4 h-10 w-10 text-emerald-300" />
            <h1 className="font-display text-2xl font-black">SERVING COUNTER</h1>
            <p className="mt-2 text-sm text-white/55">
              Enter the four-digit server Counter PIN (COUNTER_PIN) to unlock this collection station.
            </p>
          </div>
          <label htmlFor="counter-pin" className="mb-2 block text-xs font-bold uppercase tracking-wider text-white/65">
            Counter PIN
          </label>
          <input
            id="counter-pin"
            type="password"
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            autoComplete="one-time-code"
            autoFocus
            value={counterPin}
            onChange={(event) => setCounterPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
            className="w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3 text-center font-mono text-2xl tracking-[0.5em] text-white outline-none focus:border-emerald-400"
            aria-describedby="counter-pin-error"
            required
          />
          <p id="counter-pin-error" className="mt-3 min-h-5 text-center text-sm text-red-300" role="alert">
            {counterAuthError}
          </p>
          <button
            type="submit"
            disabled={authenticatingCounter || counterPin.length !== 4}
            className="mt-3 w-full rounded-xl bg-emerald-400 px-4 py-3 font-bold text-[#08120F] transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {authenticatingCounter ? 'Unlocking…' : 'Unlock Serving Counter'}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-[#08120F] text-white">
      <label htmlFor="counter-usb-scanner-input" className="sr-only">
        Focused input for the counter USB QR scanner
      </label>
      <input
        id="counter-usb-scanner-input"
        ref={scanInputRef}
        type="text"
        autoFocus
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        onKeyDown={handleScannerKeyDown}
        onBlur={() => window.setTimeout(focusScannerInput, 0)}
        className="fixed left-0 top-0 h-px w-px opacity-0"
        aria-label="USB QR scanner input"
      />

      <header className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 bg-[#0D1B16] px-5 sm:px-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
            <Utensils className="h-5 w-5" />
          </span>
          <div>
            <h1 className="font-display text-lg font-bold tracking-wide sm:text-xl">SERVING COUNTER</h1>
            <p className="text-[11px] text-emerald-100/60">Tharaka UniCafe · Hands-free collection</p>
          </div>
        </div>
        <div className="flex items-center gap-3 text-right">
          {counterAuthError && (
            <p className="hidden max-w-64 text-xs text-red-300 lg:block" role="alert">
              {counterAuthError}
            </p>
          )}
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${cameraActive ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <span className="hidden text-xs text-white/65 sm:inline">{cameraStatus}</span>
          </div>
          <button
            type="button"
            onClick={() => void lockCounter()}
            disabled={lockingCounter}
            className="flex h-9 items-center gap-2 rounded-lg border border-white/15 px-3 text-xs font-semibold text-white/75 hover:bg-white/10 disabled:cursor-wait disabled:opacity-50"
            aria-label="Lock Serving Counter"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">{lockingCounter ? 'Locking…' : 'Lock counter'}</span>
          </button>
        </div>
      </header>

      {counterAuthError && (
        <p className="border-b border-red-400/20 bg-red-950 px-5 py-2 text-center text-xs text-red-200 lg:hidden" role="alert">
          {counterAuthError}
        </p>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,7fr)_minmax(18rem,3fr)] lg:grid-rows-1">
        <section
          className={`relative flex min-h-0 flex-col justify-center overflow-hidden px-6 py-8 transition-colors duration-300 sm:px-10 lg:px-14 ${
            isWarning ? 'bg-red-950' : activeOrder ? 'bg-emerald-950' : 'bg-[#0B1712]'
          }`}
          aria-live="assertive"
        >
          {display.type === 'idle' && (
            <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
              <span className="mb-8 flex h-28 w-28 items-center justify-center rounded-full border border-emerald-300/25 bg-emerald-300/10 text-emerald-200 shadow-[0_0_80px_rgba(16,185,129,0.12)] sm:h-36 sm:w-36">
                <ScanLine className="h-14 w-14 sm:h-20 sm:w-20" strokeWidth={1.5} />
              </span>
              <p className="mb-4 text-sm font-bold uppercase tracking-[0.3em] text-emerald-300/75">Now serving</p>
              <h2 className="font-display text-4xl font-black leading-tight tracking-tight sm:text-6xl lg:text-7xl">
                HOLD YOUR QR CODE
                <br />
                <span className="text-emerald-300">UNDER THE SCANNER</span>
              </h2>
              <p className="mt-6 text-lg text-white/55 sm:text-2xl">
                Scan a paid pickup QR with the camera or USB scanner, or enter its order reference manually.
              </p>
              <p className="mt-10 rounded-full border border-white/10 px-5 py-2 text-xs text-white/45">
                {pendingCount ? `Checking ${pendingCount} ticket${pendingCount === 1 ? '' : 's'}…` : 'Ready to scan'}
              </p>
            </div>
          )}

          {display.type === 'checking' && (
            <div className="mx-auto max-w-4xl text-center">
              <span className="mx-auto mb-7 flex h-24 w-24 items-center justify-center rounded-full border border-sky-300/30 bg-sky-300/10 text-sky-200">
                <ScanLine className="h-12 w-12 animate-pulse" />
              </span>
              <p className="mb-3 text-sm font-bold uppercase tracking-[0.3em] text-sky-200">Checking ticket</p>
              <h2 className="font-display text-4xl font-black sm:text-6xl">PLEASE WAIT</h2>
            </div>
          )}

          {activeOrder && (
            <div className="mx-auto w-full max-w-5xl">
              <div className="mb-7 flex items-center gap-4 text-emerald-300">
                <CheckCircle2 className="h-12 w-12 shrink-0 sm:h-16 sm:w-16" />
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.3em]">Now serving</p>
                  <p className="text-2xl font-black sm:text-4xl">VERIFIED · COLLECTED</p>
                </div>
              </div>
              <p className="text-sm font-bold uppercase tracking-[0.16em] text-white/55">Student</p>
              <h2 className="mt-1 break-words font-display text-4xl font-black leading-tight sm:text-6xl lg:text-7xl">
                {activeOrder.student.fullName}
              </h2>
              <p className="mt-3 font-mono text-lg text-emerald-100/75 sm:text-2xl">
                {activeOrder.student.registrationNumber}
              </p>
              <div className="my-7 h-px w-full bg-white/15" />
              <p className="mb-3 text-sm font-black uppercase tracking-[0.2em] text-emerald-200/75">Items to hand over</p>
              <p className="break-words text-3xl font-extrabold leading-snug sm:text-5xl lg:text-6xl">
                {orderedItems(activeOrder.items)}
              </p>
              <p className="mt-7 font-mono text-sm text-white/45 sm:text-lg">{activeOrder.orderReference}</p>
            </div>
          )}

          {isWarning && display.type === 'warning' && (
            <div className="mx-auto max-w-4xl text-center">
              <AlertTriangle className="mx-auto mb-7 h-20 w-20 text-red-300 sm:h-28 sm:w-28" />
              <p className="mb-3 text-sm font-black uppercase tracking-[0.3em] text-red-200">Ticket rejected</p>
              <h2 className="font-display text-4xl font-black leading-tight sm:text-6xl lg:text-7xl">
                {warningTitle(display.code)}
              </h2>
              <p className="mx-auto mt-5 max-w-3xl break-words text-xl font-bold text-red-100 sm:text-3xl">
                {display.message}
              </p>
              <p className="mt-8 text-sm font-semibold uppercase tracking-[0.2em] text-red-200/70">
                Please ask cafeteria staff for assistance
              </p>
            </div>
          )}
        </section>

        <aside className="flex min-h-0 flex-col border-t border-white/10 bg-[#101D18] px-4 py-5 sm:px-6 lg:border-l lg:border-t-0">
          <form
            onSubmit={handleManualVerification}
            data-manual-entry
            className="mb-5 rounded-xl border border-white/10 bg-white/[0.03] p-3"
          >
            <label htmlFor="counter-manual-token" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.16em] text-white/55">
              Manual ticket / order reference
            </label>
            <div className="flex gap-2">
              <input
                id="counter-manual-token"
                ref={manualInputRef}
                value={manualToken}
                onChange={(event) => setManualToken(event.target.value.slice(0, 512))}
                maxLength={512}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="Paste QR value or enter order reference"
                className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-emerald-300 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!manualToken.trim() || pendingCount >= 10}
                className="rounded-lg bg-emerald-400 px-3 py-2 text-xs font-bold text-[#08120F] hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Verify
              </button>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-white/35">
              Manual entry works when a camera or USB scanner is unavailable.
            </p>
          </form>

          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-black uppercase tracking-[0.22em] text-white/75">Recently served</h2>
            <span className="rounded-full bg-white/10 px-2.5 py-1 font-mono text-xs text-white/55">{recentOrders.length}/4</span>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
            {recentOrders.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/15 px-4 py-7 text-center text-sm text-white/35">
                Completed collections will appear here.
              </p>
            ) : recentOrders.map(({ id, order, servedAt }) => (
              <article key={id} className="rounded-xl border border-emerald-300/15 bg-emerald-300/[0.06] p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="break-words text-base font-extrabold text-white sm:text-lg">{order.student.fullName}</h3>
                    <p className="mt-0.5 font-mono text-xs text-emerald-100/55">{order.student.registrationNumber}</p>
                  </div>
                  <time className="shrink-0 text-xs tabular-nums text-white/45">
                    {new Date(servedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </time>
                </div>
                <p className="mt-3 break-words text-sm font-bold leading-relaxed text-emerald-100/90">
                  {orderedItems(order.items)}
                </p>
                <p className="mt-2 font-mono text-[10px] text-white/35">{order.orderReference}</p>
              </article>
            ))}
          </div>
          <div className="mt-5 border-t border-white/10 pt-4">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-white/35">Optional camera scanner</p>
            <div id="counter-camera-reader" className="max-h-40 overflow-hidden rounded-lg bg-black/30 [&_video]:max-h-40 [&_video]:object-cover" />
            <p className="mt-2 text-[11px] leading-relaxed text-white/40">{cameraStatus}</p>
            {!cameraActive && (
              <button
                type="button"
                onClick={() => {
                  setCameraStatus('Starting camera…');
                  setCameraRetryCount((count) => count + 1);
                }}
                disabled={cameraStatus.startsWith('Starting')}
                className="mt-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-white/65 hover:bg-white/10 disabled:cursor-wait disabled:opacity-40"
              >
                Retry camera
              </button>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
