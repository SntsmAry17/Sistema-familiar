import { useEffect, useRef, useState } from 'react';
import { Alert } from '../../components/ui';

export function VoiceSearchButton({ onResult, onActivate }: { onResult: (text: string) => void; onActivate?: () => void }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);

  useEffect(() => {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    setSupported(Boolean(Recognition));
    return () => recognitionRef.current?.abort();
  }, []);

  const start = () => {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) {
      setMessage('Este navegador no admite reconocimiento de voz.');
      return;
    }

    const recognition = new Recognition();
    recognition.lang = 'es-SV';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const text = event.results.item(0)?.item(0)?.transcript ?? '';
      if (text.trim()) onResult(text.trim());
    };
    recognition.onerror = (event) => {
      setMessage(
        event.error === 'not-allowed'
          ? 'Se rechazó el permiso del micrófono.'
          : 'No se pudo completar el reconocimiento de voz.',
      );
      setListening(false);
    };
    recognition.onend = () => setListening(false);

    recognitionRef.current = recognition;
    setMessage(null);
    setListening(true);
    onActivate?.();
    try {
      recognition.start();
    } catch {
      setListening(false);
      setMessage('No se pudo activar el micrófono.');
    }
  };

  const stop = () => {
    recognitionRef.current?.stop();
    setListening(false);
  };

  return (
    <span className="voice-search">
      <button
        type="button"
        className={`button button-secondary voice-button ${listening ? 'is-listening' : ''}`}
        onClick={listening ? stop : start}
        disabled={!supported}
        title={supported ? 'Buscar por voz' : 'Reconocimiento de voz no disponible'}
        aria-pressed={listening}
      >
        {listening ? 'Detener' : 'Micrófono'}
      </button>
      {message ? <Alert tone="error">{message}</Alert> : null}
    </span>
  );
}
