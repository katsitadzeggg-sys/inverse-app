'use client';

/**
 * A short buzz (and beep) when a code is read.
 *
 * iPhone Safari has no navigator.vibrate. Since iOS 18 a tap on the label of
 * an <input type="checkbox" switch> gives a haptic tick, and a click from
 * script counts, so that is used there. A short beep goes with it, so the
 * counter also hears that the scan went through.
 */
let label: HTMLLabelElement | null = null;
let audio: AudioContext | null = null;

function iosTick() {
  if (!label) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.id = 'haptic-switch';
    input.style.display = 'none';
    label = document.createElement('label');
    label.htmlFor = input.id;
    label.style.display = 'none';
    document.body.append(input, label);
  }
  label.click();
}

function ctx(): AudioContext | null {
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  audio ??= new Ctx();
  if (audio.state === 'suspended') audio.resume();
  return audio;
}

/** Call from a tap (camera button): iPhone only lets sound play after one. */
export function primeAudio() {
  try {
    ctx();
  } catch {}
}

/**
 * Code found, not yet taken: a soft low double "tu-tu", clearly unlike the
 * high OK beep.
 */
export function foundFeedback() {
  // Buzz: two short taps (iPhone: one tick).
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate([30, 50, 30]);
    else iosTick();
  } catch {}
  try {
    const a = ctx();
    if (!a) return;
    [0, 0.09].forEach((t, i) => {
      const osc = a.createOscillator();
      const gain = a.createGain();
      osc.type = 'sine';
      osc.frequency.value = i ? 880 : 660;
      const t0 = a.currentTime + t;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.35, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
      osc.connect(gain).connect(a.destination);
      osc.start(t0);
      osc.stop(t0 + 0.08);
    });
  } catch {}
}

function beep() {
  try {
    const a = ctx();
    if (!a) return;
    audio = a;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = 1700;
    gain.gain.setValueAtTime(0.4, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.12);
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.12);
  } catch {}
}

export function scanFeedback() {
  try {
    // Taken: one long buzz (iPhone: two ticks), unlike the found buzz.
    if (typeof navigator.vibrate === 'function') navigator.vibrate(120);
    else {
      iosTick();
      setTimeout(iosTick, 90);
    }
  } catch {}
  beep();
}
