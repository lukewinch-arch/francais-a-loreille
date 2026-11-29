// Listening for Voice Coach: Chrome's speech recogniser (French), plus an optional recording
// of the attempt so it can be played back next to the model answer.

import { log } from "./audio.js";

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const recogniserAvailable = () => !!SR;
const REC_KEY = "fo-record";          // "off" once this phone has shown it can't record and recognise together

export const recordingWanted = () => { try { return localStorage.getItem(REC_KEY) !== "off"; } catch (e) { return true; } };
export const setRecording = on => { try { localStorage.setItem(REC_KEY, on ? "on" : "off"); } catch (e) { /* ignore */ } };

export async function micPermission() {
  try { return (await navigator.permissions.query({ name: "microphone" })).state; } catch (e) { return "unknown"; }
}

const MESSAGES = {
  "not-allowed": "The microphone is blocked for this app. In Chrome, tap the icon left of the address › Permissions › Microphone › Allow, then try again.",
  "service-not-allowed": "Chrome's speech recogniser isn't available. Check Chrome is up to date and Google's speech services are on.",
  "network": "Voice Coach needs an internet connection: Chrome sends your speech to Google to turn it into text.",
  "no-speech": "Didn't hear anything. Tap the mic and speak a little louder, closer to the phone.",
  "audio-capture": "No microphone could be used. Close other apps that might be using it and try again.",
  "language-not-supported": "This phone's recogniser doesn't support French.",
  "timeout": "Didn't get a result in time. Try again."
};
export const errorText = code => MESSAGES[code] || `The recogniser stopped (${code}). Try again.`;

// Starts listening. Call from a tap. Resolves when listening ends with
// { alts: [{transcript, confidence}], recording: Blob|null, error: code|null, recordingError: string|null }.
// handle.stop() ends listening early; onPartial(text) gets the live guess.
export function listen({ onPartial, onStart, maxMs = 8000, record = recordingWanted() } = {}) {
  let stopFn = () => {};
  const done = new Promise(resolve => {
    if (!SR) return resolve({ alts: [], recording: null, error: "service-not-allowed", recordingError: null });
    const rec = new SR();
    rec.lang = "fr-FR"; rec.interimResults = true; rec.maxAlternatives = 5; rec.continuous = false;
    let alts = [], finals = [], error = null, ended = false, timer = null;
    let stream = null, recorder = null, chunks = [], recordingError = null;
    let stopRecorder;
    const recStopped = new Promise(r => { stopRecorder = r; });

    const startRecorder = async () => {
      if (!record || !window.MediaRecorder || !navigator.mediaDevices) return stopRecorder(null);
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        if (ended) { stream.getTracks().forEach(t => t.stop()); return stopRecorder(null); }
        recorder = new MediaRecorder(stream);
        recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
        recorder.onstop = () => { stream.getTracks().forEach(t => t.stop()); stopRecorder(chunks.length ? new Blob(chunks, { type: recorder.mimeType || "audio/webm" }) : null); };
        recorder.start();
      } catch (e) { recordingError = e.name || String(e); if (stream) stream.getTracks().forEach(t => t.stop()); stopRecorder(null); }
    };
    const finish = async () => {
      if (ended) return; ended = true; clearTimeout(timer);
      if (recorder && recorder.state !== "inactive") recorder.stop(); else if (!recorder) stopRecorder(null);
      const recording = await Promise.race([recStopped, new Promise(r => setTimeout(() => r(null), 1500))]);
      if (!alts.length && finals.length) alts = [{ transcript: finals.join(" "), confidence: 0 }];
      log("listen", { heard: (alts[0] || {}).transcript || "", conf: alts[0] ? +(+alts[0].confidence).toFixed(2) : null, n: alts.length, err: error, rec: recording ? recording.size : 0, recErr: recordingError });
      resolve({ alts, recording, error: alts.length ? null : error || "no-speech", recordingError });
    };
    rec.onstart = () => { if (onStart) onStart(); startRecorder(); timer = setTimeout(() => { error = error || "timeout"; try { rec.stop(); } catch (e) { finish(); } }, maxMs); };
    rec.onresult = e => {
      const parts = [];
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          finals[i] = r[0].transcript;
          // alternatives: the full phrase for each alternative of the last final segment
          const head = finals.slice(0, i).join(" ");
          alts = Array.from(r).map(a => ({ transcript: (head + " " + a.transcript).trim(), confidence: a.confidence }));
        }
        parts.push(r[0].transcript);
      }
      if (onPartial) onPartial(parts.join(" "));
    };
    rec.onerror = e => { if (e.error !== "aborted") error = e.error; };
    rec.onend = finish;
    stopFn = () => { try { rec.stop(); } catch (e) { finish(); } };
    try { rec.start(); } catch (e) { error = "service-not-allowed"; finish(); }
  });
  return { done, stop: () => stopFn() };
}
