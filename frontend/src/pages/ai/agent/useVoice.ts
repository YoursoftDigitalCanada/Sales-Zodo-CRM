import { useCallback, useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};

/** Talk to the assistant with the browser's own speech recognition, and hear replies read aloud. */
const VOICE_ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access is blocked. Allow the microphone for this site in your browser settings, then try again.",
  "service-not-allowed": "Microphone access is blocked. Allow the microphone for this site in your browser settings, then try again.",
  "audio-capture": "No microphone was found. Check that one is connected.",
  "no-speech": "No speech was heard. Tap the microphone and try again.",
  network: "Speech recognition needs a network connection. Check your connection and try again.",
};

/** A plain message for a speech recognition error code, or "" when there is nothing to tell the user. */
export function voiceErrorMessage(code: string | undefined) {
  if (!code || code === "aborted") return "";
  return VOICE_ERRORS[code] || "Voice input stopped. Try again, or type your request.";
}

export function useVoice(onText: (text: string, final: boolean) => void, onError?: (message: string) => void) {
  const Ctor = typeof window !== "undefined" ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition) : null;
  const canListen = Boolean(Ctor);
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(() => localStorage.getItem("zodo-ai-speak") === "1");
  const recRef = useRef<Recognition | null>(null);
  const textRef = useRef(onText);
  textRef.current = onText;
  const errorRef = useRef(onError);
  errorRef.current = onError;

  useEffect(() => () => { recRef.current?.abort(); if (canSpeak) window.speechSynthesis.cancel(); }, [canSpeak]);

  const toggleListen = useCallback(() => {
    if (!Ctor) return;
    if (listening) { recRef.current?.stop(); return; }
    const rec: Recognition = new Ctor();
    rec.lang = navigator.language || "en-CA";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e: any) => {
      let text = "";
      let final = false;
      for (let i = 0; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) final = true;
      }
      textRef.current(text.trim(), final);
    };
    rec.onend = () => setListening(false);
    rec.onerror = (e: any) => {
      setListening(false);
      const message = voiceErrorMessage(e?.error);
      if (message) errorRef.current?.(message);
    };
    recRef.current = rec;
    if (canSpeak) window.speechSynthesis.cancel();
    rec.start();
    setListening(true);
  }, [Ctor, canSpeak, listening]);

  const speak = useCallback((text: string) => {
    if (!canSpeak || !speakReplies || !text) return;
    const plain = text.replace(/[*_#`>|[\]()]/g, "").replace(/\n+/g, ". ").slice(0, 1200);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(plain));
  }, [canSpeak, speakReplies]);

  const toggleSpeak = useCallback(() => {
    setSpeakReplies((on) => {
      localStorage.setItem("zodo-ai-speak", on ? "0" : "1");
      if (on && canSpeak) window.speechSynthesis.cancel();
      return !on;
    });
  }, [canSpeak]);

  return { canListen, canSpeak, listening, toggleListen, speakReplies, toggleSpeak, speak };
}
