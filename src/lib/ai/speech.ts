// Text-to-Speech (TTS) and Speech-to-Text (STT) engine for Sarathi (सारथी).
// Uses the native Web Speech API (zero dependencies, works offline).

export function isSpeechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(
    (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition ||
    (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition,
  );
}

/** Clean Markdown and options for natural text-to-speech reading. */
export function cleanMarkdownForSpeech(markdown: string): string {
  if (!markdown) return "";
  return (
    markdown
      // Remove interactive options blocks
      .replace(/:::options[\s\S]*?:::/gi, " ")
      // Remove code blocks
      .replace(/```[\s\S]*?```/g, " ")
      // Remove inline code
      .replace(/`([^`]+)`/g, "$1")
      // Remove markdown links but keep anchor text
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      // Remove HTML tags
      .replace(/<[^>]+>/g, " ")
      // Remove headings markers
      .replace(/^#{1,6}\s+/gm, "")
      // Remove bold, italic, strikethrough markers
      .replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, "$1")
      // Remove blockquotes
      .replace(/^>\s+/gm, "")
      // Remove table lines and pipes
      .replace(/\|/g, " ")
      .replace(/^[-: ]+$/gm, "")
      // Remove bullet and numbered list markers
      .replace(/^[-*+]\s+/gm, "")
      .replace(/^\d+[.)]\s+/gm, "")
      // Expand financial terms for clearer speech
      .replace(/\bRs\.?\s*([0-9,]+(\.[0-9]+)?)/gi, "Rupees $1")
      .replace(/\bLTP\b/g, "Last Traded Price")
      .replace(/\bWACC\b/g, "WACC")
      .replace(/\bEPS\b/g, "E P S")
      .replace(/\bP\/E\b/gi, "P E ratio")
      .replace(/\bP\/B\b/gi, "P B ratio")
      .replace(/\bROE\b/g, "R O E")
      .replace(/\bNPL\b/g, "N P L")
      .replace(/\bCAR\b/g, "Capital Adequacy Ratio")
      .replace(/\bRSI\b/g, "R S I")
      .replace(/\bNEPSE\b/g, "Nepse")
      .replace(/\bIPO\b/g, "I P O")
      .replace(/\bAGM\b/g, "A G M")
      .replace(/\bFY\b/g, "Fiscal Year")
      .replace(/\bQ([1-4])\b/g, "Quarter $1")
      // Normalize spacing
      .replace(/\s+/g, " ")
      .trim()
  );
}

let activeUtterance: SpeechSynthesisUtterance | null = null;

export function stopSpeaking() {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
    activeUtterance = null;
  } catch {
    // ignore
  }
}

export function speakMessage(
  markdownText: string,
  onStart?: () => void,
  onEnd?: () => void,
  onError?: () => void,
): () => void {
  if (!isSpeechSupported()) {
    onError?.();
    return () => {};
  }

  stopSpeaking();

  const plainText = cleanMarkdownForSpeech(markdownText);
  if (!plainText) {
    onEnd?.();
    return () => {};
  }

  const utterance = new SpeechSynthesisUtterance(plainText);
  activeUtterance = utterance;

  utterance.rate = 1.0;
  utterance.pitch = 1.0;

  const hasDevanagari = /[\u0900-\u097F]/.test(plainText);

  const setVoice = () => {
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return;

    if (hasDevanagari) {
      const match = voices.find((v) => v.lang.startsWith("ne") || v.lang.startsWith("hi"));
      if (match) utterance.voice = match;
    } else {
      const match =
        voices.find((v) => v.lang === "en-IN") ||
        voices.find((v) => v.lang.startsWith("en-") && /natural|premium|online/i.test(v.name)) ||
        voices.find((v) => v.lang.startsWith("en-"));
      if (match) utterance.voice = match;
    }
  };

  setVoice();
  if (typeof window.speechSynthesis.onvoiceschanged !== "undefined") {
    window.speechSynthesis.onvoiceschanged = setVoice;
  }

  utterance.onstart = () => {
    onStart?.();
  };

  utterance.onend = () => {
    activeUtterance = null;
    onEnd?.();
  };

  utterance.onerror = (e) => {
    if (e.error !== "canceled" && e.error !== "interrupted") {
      onError?.();
    }
    activeUtterance = null;
    onEnd?.();
  };

  try {
    window.speechSynthesis.speak(utterance);
  } catch {
    onError?.();
  }

  return () => {
    stopSpeaking();
  };
}

export interface SpeechRecognitionHandlers {
  onResult: (transcript: string, isFinal: boolean) => void;
  onError: (error: string) => void;
  onEnd: () => void;
  lang?: string;
}

/** Minimal structural types for the non-standard Web Speech recognition API. */
interface SpeechAlternative {
  transcript: string;
}
interface SpeechResult {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechAlternative | undefined;
}
interface SpeechResultList {
  length: number;
  [index: number]: SpeechResult | undefined;
}
interface SpeechResultEvent {
  resultIndex: number;
  results: SpeechResultList;
}
interface SpeechErrorEvent {
  error: string;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

/** Start speech-to-text recognition using browser's SpeechRecognition API. */
export function startSpeechToText(handlers: SpeechRecognitionHandlers): () => void {
  if (!isSpeechRecognitionSupported()) {
    handlers.onError("Speech recognition is not supported in this browser.");
    return () => {};
  }

  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!SpeechRec) {
    handlers.onError("Speech recognition unavailable.");
    return () => {};
  }

  const recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.lang = handlers.lang || (navigator.language.startsWith("ne") ? "ne-NP" : "en-US");

  let stoppedManually = false;

  recognition.onresult = (event: SpeechResultEvent) => {
    let interim = "";
    let final = "";
    for (let i = event.resultIndex; i < event.results.length; ++i) {
      const item = event.results[i];
      if (!item) continue;
      if (item.isFinal) {
        final += item[0]?.transcript || "";
      } else {
        interim += item[0]?.transcript || "";
      }
    }
    const text = final || interim;
    if (text) {
      handlers.onResult(text, Boolean(final));
    }
  };

  recognition.onerror = (event: SpeechErrorEvent) => {
    if (event.error !== "no-speech" && event.error !== "aborted") {
      handlers.onError(event.error || "Microphone input error.");
    }
  };

  recognition.onend = () => {
    if (!stoppedManually) {
      handlers.onEnd();
    }
  };

  try {
    recognition.start();
  } catch {
    handlers.onError("Unable to access microphone.");
    return () => {};
  }

  return () => {
    stoppedManually = true;
    try {
      recognition.stop();
    } catch {
      // ignore
    }
  };
}
