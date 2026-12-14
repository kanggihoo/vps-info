/** 사용자가 재생할 때만 로컬 녹음을 읽는다. 다른 탭으로 이동하면 재생을 끝낸다. */
import { CloudRain, Pause, Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

type Playback = { context: AudioContext; source?: AudioBufferSourceNode; volume?: GainNode };

/** 파형과 풍경 위의 비는 재생 상태를 공유한다. */
export function RainButton() {
  const [state, setState] = useState<'idle' | 'loading' | 'playing' | 'failed'>('idle');
  const current = useRef<Playback | null>(null);
  const recording = useRef<AudioBuffer | null>(null);
  const stop = useCallback(() => {
    const player = current.current;
    if (!player) return;
    current.current = null;
    setState('idle');
    const { context, source, volume } = player;
    const close = () => { context.close().catch(console.error); };
    if (volume && source && context.state === 'running') {
      volume.gain.setTargetAtTime(0, context.currentTime, 0.022);
      source.onended = close;
      source.stop(context.currentTime + 0.15);
    } else close();
  }, []);

  useEffect(() => {
    const hide = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); stop(); };
  }, [stop]);

  const start = async () => {
    const context = new AudioContext();
    const player: Playback = { context };
    current.current = player;
    setState('loading');
    try {
      await context.resume();
      if (!recording.current) {
        const response = await fetch('/library/forest-rain.mp3');
        if (!response.ok) throw new Error('빗소리 파일을 불러오지 못했습니다.');
        recording.current = await context.decodeAudioData(await response.arrayBuffer());
      }
      if (current.current !== player) return;
      const source = context.createBufferSource();
      const volume = context.createGain();
      source.buffer = recording.current;
      source.loop = true;
      // 앞뒤 1초는 인코딩 여유분이다.
      source.loopStart = 1;
      source.loopEnd = 101;
      volume.gain.setValueAtTime(0, context.currentTime);
      volume.gain.setTargetAtTime(1, context.currentTime, 0.24);
      source.connect(volume).connect(context.destination);
      source.start(0, source.loopStart);
      player.source = source;
      player.volume = volume;
      setState('playing');
    } catch (error) {
      if (current.current !== player) return;
      stop();
      throw error;
    }
  };

  const playing = state === 'playing';
  const label = { idle: '빗소리', loading: '준비 취소', failed: '빗소리 재시도', playing: '빗소리' }[state];
  return <Button className="rain-button w-full justify-between text-muted-foreground" variant="ghost" aria-pressed={playing}
    aria-label={playing ? '빗소리 정지' : state === 'idle' ? '빗소리 재생' : label}
    onClick={() => {
      if (current.current) stop();
      else start().catch(() => setState('failed'));
    }}>
    <CloudRain aria-hidden />{label}
    <span aria-hidden className="sound-wave" />
    <span className="rain-play">{playing ? <Pause aria-hidden /> : <Play aria-hidden />}</span>
  </Button>;
}
