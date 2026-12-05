import { useCallback, useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};

/** Talk to the assistant with the browser's own speech recognition, and hear replies read aloud. */
export function useVoice(onText: (text: string, final: boolean) => void) {
  const Ctor = typeof window !== "undefined" ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition) : null;
  const canListen = Boolean(Ctor);
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(() => localStorage.getItem("zodo-ai-speak") === "1");
  const recRef = useRef<Recognition | null>(null);
  const textRef = useRef(onText);
  textRef.current = onText;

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
    rec.onerror = () => setListening(false);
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
