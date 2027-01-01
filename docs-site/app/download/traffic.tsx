'use client';

import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { drawTraffic } from './traffic-canvas';
import styles from './mobile.module.css';

export function TrafficBackground() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState<boolean | null>(null);
  const animation = useRef<ReturnType<typeof drawTraffic>>(undefined);

  useEffect(() => {
    const motion = drawTraffic(canvas.current!);
    if (!motion) return;
    animation.current = motion;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const followPreference = () => {
      motion.setPaused(reduce.matches);
      setPaused(reduce.matches);
    };
    followPreference();
    reduce.addEventListener('change', followPreference);
    return () => {
      reduce.removeEventListener('change', followPreference);
      motion.dispose();
      animation.current = undefined;
    };
  }, []);

  return (
    <>
      <canvas className={styles.traffic} ref={canvas} aria-hidden="true" />
      {paused !== null && (
        <button
          type="button"
          className={styles.motion}
          aria-label={paused ? 'Play background animation' : 'Pause background animation'}
          onClick={() => {
            animation.current?.setPaused(!paused);
            setPaused(!paused);
          }}
        >
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      )}
    </>
  );
}
