import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, displayTitle, type Track } from './api';
import { useApp } from './app-context';

export interface QueueItem {
  uid: number;
  track: Track;
}

interface PlayerState {
  queue: QueueItem[];
  index: number; // -1 = nothing selected
  playing: boolean;
  time: number;
  duration: number;
  volume: number;
  /** Title of the song that could not be played (the UI shows a translated message). */
  errorTitle: string | null;
}

interface PlayerApi extends PlayerState {
  current: Track | null;
  playNow(tracks: Track[], start?: number): void;
  enqueue(tracks: Track[]): void;
  playAt(index: number): void;
  toggle(): void;
  stop(): void;
  next(): void;
  prev(): void;
  seek(seconds: number): void;
  setVolume(v: number): void;
  remove(index: number): void;
  move(index: number, delta: number): void;
  clear(): void;
}

const PlayerContext = createContext<PlayerApi | null>(null);
let uidCounter = 0;
const toItems = (tracks: Track[]) => tracks.map((track) => ({ uid: ++uidCounter, track }));

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { initialVolume, saveVolume } = useApp();
  const audio = useRef<HTMLAudioElement>(null as unknown as HTMLAudioElement);
  if (!audio.current) audio.current = new Audio();
  const [state, setState] = useState<PlayerState>({
    queue: [], index: -1, playing: false, time: 0, duration: 0, volume: initialVolume, errorTitle: null,
  });
  const stateRef = useRef(state);
  stateRef.current = state;

  const load = useCallback((queue: QueueItem[], index: number, autoplay = true) => {
    const a = audio.current;
    const item = queue[index];
    setState((s) => ({ ...s, queue, index, time: 0, duration: item?.track.duration ?? 0, errorTitle: null }));
    if (!item) {
      a.pause();
      a.removeAttribute('src');
      a.load();
      return;
    }
    a.src = api.streamUrl(item.track.id);
    if (autoplay) {
      a.play().catch((e: Error) => {
        // AbortError just means another song was loaded before this one started.
        if (e.name !== 'AbortError') setState((s) => ({ ...s, errorTitle: displayTitle(item.track) }));
      });
    }
  }, []);

  useEffect(() => {
    const a = audio.current;
    a.volume = state.volume;
    const onTime = () => setState((s) => ({ ...s, time: a.currentTime }));
    const onMeta = () => setState((s) => ({ ...s, duration: Number.isFinite(a.duration) ? a.duration : s.duration }));
    const onPlay = () => setState((s) => ({ ...s, playing: true }));
    const onPause = () => setState((s) => ({ ...s, playing: false }));
    const onEnded = () => {
      const { queue, index } = stateRef.current;
      if (index + 1 < queue.length) load(queue, index + 1);
      else setState((s) => ({ ...s, playing: false, time: 0 }));
    };
    const onError = () => {
      const cur = stateRef.current.queue[stateRef.current.index];
      if (cur) setState((s) => ({ ...s, errorTitle: displayTitle(cur.track) }));
    };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('loadedmetadata', onMeta);
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('ended', onEnded);
    a.addEventListener('error', onError);
    return () => {
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('loadedmetadata', onMeta);
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('ended', onEnded);
      a.removeEventListener('error', onError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const value = useMemo<PlayerApi>(() => {
    const a = audio.current;
    return {
      ...state,
      current: state.queue[state.index]?.track ?? null,
      playNow: (tracks, start = 0) => tracks.length && load(toItems(tracks), start),
      enqueue: (tracks) => {
        const { queue, index } = stateRef.current;
        const next = [...queue, ...toItems(tracks)];
        if (index === -1) load(next, queue.length, false);
        else setState((s) => ({ ...s, queue: next }));
      },
      playAt: (i) => load(stateRef.current.queue, i),
      toggle: () => {
        const { queue, index } = stateRef.current;
        if (index === -1) {
          if (queue.length) load(queue, 0);
          return;
        }
        if (!a.src) return load(queue, index);
        if (a.paused) a.play().catch(() => undefined);
        else a.pause();
      },
      stop: () => {
        a.pause();
        a.currentTime = 0;
        setState((s) => ({ ...s, time: 0 }));
      },
      next: () => {
        const { queue, index } = stateRef.current;
        if (index + 1 < queue.length) load(queue, index + 1);
      },
      prev: () => {
        const { queue, index } = stateRef.current;
        if (a.currentTime > 3 || index <= 0) a.currentTime = 0;
        else load(queue, index - 1);
      },
      seek: (sec) => {
        a.currentTime = sec;
      },
      setVolume: (v) => {
        a.volume = v;
        saveVolume(v);
        setState((s) => ({ ...s, volume: v }));
      },
      remove: (i) => {
        const { queue, index } = stateRef.current;
        const next = queue.filter((_, j) => j !== i);
        if (i === index) load(next, Math.min(i, next.length - 1), !a.paused);
        else setState((s) => ({ ...s, queue: next, index: i < index ? index - 1 : index }));
      },
      move: (i, delta) => {
        const { queue, index } = stateRef.current;
        const j = i + delta;
        if (j < 0 || j >= queue.length) return;
        const next = [...queue];
        [next[i], next[j]] = [next[j], next[i]];
        const newIndex = index === i ? j : index === j ? i : index;
        setState((s) => ({ ...s, queue: next, index: newIndex }));
      },
      clear: () => load([], -1, false),
    };
  }, [state, load, saveVolume]);

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerApi {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}
