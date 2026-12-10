interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface ToneOptions {
  frequency: number;
  durationMs: number;
  startOffsetMs?: number;
  type?: OscillatorType;
  gain?: number;
  lowpassHz?: number;
}

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    if (!sharedAudioContext) {
      const AudioCtx =
        window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
      if (!AudioCtx) {
        return null;
      }
      sharedAudioContext = new AudioCtx();
    }

    if (sharedAudioContext.state === 'suspended') {
      void sharedAudioContext.resume().catch(() => undefined);
    }

    return sharedAudioContext;
  } catch {
    return null;
  }
}

function scheduleTone(ctx: AudioContext, options: ToneOptions): void {
  try {
    const startTime = ctx.currentTime + (options.startOffsetMs ?? 0) / 1000;
    const durationSec = Math.max(0.03, options.durationMs / 1000);
    const peakGain = options.gain ?? 0.16;

    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.type = options.type ?? 'sine';
    oscillator.frequency.setValueAtTime(options.frequency, startTime);

    gainNode.gain.setValueAtTime(0.0001, startTime);
    gainNode.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.015);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    if (typeof options.lowpassHz === 'number' && options.lowpassHz > 0) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(options.lowpassHz, startTime);
      oscillator.connect(filter);
      filter.connect(gainNode);
      oscillator.onended = () => {
        oscillator.disconnect();
        filter.disconnect();
        gainNode.disconnect();
      };
    } else {
      oscillator.connect(gainNode);
      oscillator.onended = () => {
        oscillator.disconnect();
        gainNode.disconnect();
      };
    }

    gainNode.connect(ctx.destination);
    oscillator.start(startTime);
    oscillator.stop(startTime + durationSec + 0.02);
  } catch {
    // Abaikan kegagalan Web Audio API
  }
}

export function playSuccessBeep(): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  scheduleTone(ctx, {
    frequency: 880,
    durationMs: 120,
    type: 'triangle',
    gain: 0.16,
  });
}

export function playTestButtonBeep(): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  scheduleTone(ctx, {
    frequency: 1046,
    durationMs: 90,
    type: 'sine',
    gain: 0.15,
  });
}

export function playErrorBeep(): void {
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  scheduleTone(ctx, {
    frequency: 280,
    durationMs: 350,
    startOffsetMs: 0,
    type: 'sawtooth',
    gain: 0.13,
    lowpassHz: 750,
  });
  scheduleTone(ctx, {
    frequency: 280,
    durationMs: 350,
    startOffsetMs: 420,
    type: 'sawtooth',
    gain: 0.13,
    lowpassHz: 750,
  });
}

export function speakTicketPrintedPrompt(enabled: boolean): void {
  if (!enabled) {
    return;
  }

  playSuccessBeep();

  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance('Karcis sedang dicetak, silakan diambil');
    utterance.lang = 'id-ID';
    utterance.rate = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const idVoice = voices.find((voice) => voice.lang.toLowerCase().startsWith('id'));
    if (idVoice) {
      utterance.voice = idVoice;
    }

    window.speechSynthesis.speak(utterance);
  } catch {
    // Fallback bersih: playSuccessBeep() sudah berbunyi
  }
}

export function testDispenserVoiceFeedback(): void {
  speakTicketPrintedPrompt(true);
}
