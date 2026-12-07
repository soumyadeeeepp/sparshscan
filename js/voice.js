// Spoken instructions (Web Speech API) and a beep (Web Audio).
// Speaking matters: the person cannot read the screen with their eyes closed.

let enabled = true;
let audioCtx = null;

export function setVoiceEnabled(v) {
  enabled = !!v;
  if (!enabled && 'speechSynthesis' in globalThis) globalThis.speechSynthesis.cancel();
}

function pickVoice(langTag) {
  const voices = globalThis.speechSynthesis?.getVoices?.() || [];
  return (
    voices.find((v) => v.lang === langTag) ||
    voices.find((v) => v.lang && v.lang.startsWith(langTag.slice(0, 2))) ||
    null
  );
}

/** Speak text; resolves when finished (or after a safety timeout). */
export function speak(text, lang = 'en') {
  if (!enabled || !('speechSynthesis' in globalThis) || !text) return Promise.resolve();
  return new Promise((resolve) => {
    const tag = lang === 'hi' ? 'hi-IN' : 'en-IN';
    const u = new SpeechSynthesisUtterance(text);
    u.lang = tag;
    const v = pickVoice(tag);
    if (v) u.voice = v;
    u.rate = 0.95;
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    u.onend = finish;
    u.onerror = finish;
    // safety net: some browsers never fire onend
    setTimeout(finish, Math.min(12000, 1500 + text.length * 90));
    globalThis.speechSynthesis.cancel();
    globalThis.speechSynthesis.speak(u);
  });
}

export function beep(freq = 880, ms = 300) {
  try {
    audioCtx = audioCtx || new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = freq;
    g.gain.value = 0.2;
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + ms / 1000);
  } catch {
    /* audio not available */
  }
}

/** Must be called from a user tap so mobile browsers allow audio later. */
export function unlockAudio() {
  try {
    audioCtx = audioCtx || new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch {
    /* ignore */
  }
  if ('speechSynthesis' in globalThis) globalThis.speechSynthesis.getVoices();
}
