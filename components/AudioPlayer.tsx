import React, { useState, useRef, useEffect } from 'react';
import Button from './ui/Button';
import {
  extractRawPCMBytes,
  safeDecodePCMToAudioBuffer,
  buildWavBlobFromPCMChunks,
  triggerSafeBlobDownload,
} from '../services/audioUtils';

interface AudioPlayerProps {
  base64Audio: string; // Raw PCM (or WAV) from Gemini TTS
}

const AudioPlayer: React.FC<AudioPlayerProps> = ({ base64Audio }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    return () => {
      if (sourceRef.current) {
        try {
          sourceRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close().catch(() => {});
      }
    };
  }, []);

  const playAudio = async () => {
    setAudioError(null);
    try {
      if (isPlaying) {
        try {
          sourceRef.current?.stop();
        } catch {
          // already ended
        }
        setIsPlaying(false);
        return;
      }

      if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      const ctx = audioContextRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const buffer = safeDecodePCMToAudioBuffer(ctx, base64Audio, 24000);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => setIsPlaying(false);

      sourceRef.current = source;
      source.start();
      setIsPlaying(true);
    } catch (e) {
      console.error('Audio playback failed', e);
      setAudioError('Não foi possível reproduzir este áudio.');
      setIsPlaying(false);
    }
  };

  const downloadAudio = () => {
    setAudioError(null);
    try {
      if (!base64Audio) {
        setAudioError('Áudio não disponível para download.');
        return;
      }

      const { bytes, sampleRate } = extractRawPCMBytes(base64Audio, 24000);
      if (bytes.length < 2) {
        setAudioError('Áudio inválido para download.');
        return;
      }

      const blob = buildWavBlobFromPCMChunks([bytes], sampleRate);
      triggerSafeBlobDownload(blob, `narracao_cineasta_kids_${Date.now()}.wav`);
    } catch (e) {
      console.error('Erro ao baixar áudio', e);
      setAudioError('Erro ao preparar download do áudio.');
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-2 flex-wrap">
        <Button onClick={playAudio} size="sm" variant="secondary" className="flex items-center gap-2">
          {isPlaying ? (
            <>
              <span className="animate-pulse">🔊</span> Parar
            </>
          ) : (
            <>
              <span>🔈</span> Ouvir
            </>
          )}
        </Button>
        <Button onClick={downloadAudio} size="sm" variant="primary" title="Baixar Áudio no formato WAV">
          💾 Baixar Áudio
        </Button>
      </div>
      {audioError && <span className="text-[11px] font-bold text-red-600">{audioError}</span>}
    </div>
  );
};

export default AudioPlayer;
