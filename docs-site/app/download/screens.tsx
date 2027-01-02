'use client';

import { useEffect, useState } from 'react';
import { PlatformIcon, visitorPlatform, type Platform } from './platform';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import styles from './mobile.module.css';

const screens = [
  ['overview', 'Traffic', 'Download and upload speeds, a live chart and the busiest devices'],
  ['devices', 'Devices', 'Connected devices sorted by bandwidth usage'],
  ['wifi', 'Wi-Fi', 'Channels, access points and signal strength'],
  ['insights', 'Insights', 'Data usage over time and the most used apps'],
] as const;

export function Screens() {
  const [platform, setPlatform] = useState<Platform>('ios');
  useEffect(() => {
    if (visitorPlatform() === 'android') setPlatform('android');
  }, []);

  const android = platform === 'android';
  const device = android ? 'Android' : 'iPhone';
  const width = android ? 1080 : 804;
  const height = android ? 2400 : 1748;

  return (
    <>
      <fieldset className={styles.previewSwitch}>
        <legend className="sr-only">Screenshot platform</legend>
        {(['ios', 'android'] as const).map((value) => (
          <label key={value}>
            <input
              type="radio"
              name="screenshot-platform"
              className="sr-only"
              value={value}
              checked={platform === value}
              onChange={() => setPlatform(value)}
            />
            <PlatformIcon platform={value} />
            {value === 'ios' ? 'iPhone' : 'Android'}
          </label>
        ))}
      </fieldset>
      <div className={styles.screens} data-platform={platform}>
        {screens.map(([image, title, alt]) => {
          const src = (android ? '/mobile/android/' : '/mobile/') + image + '.webp';
          return (
            <Dialog key={image}>
              <DialogTrigger
                className={styles.screen}
                aria-label={`Enlarge ${title} screenshot on ${device}`}
              >
                <span className={styles.phone}>
                  <img src={src} alt={alt} width={width} height={height} loading="lazy" />
                </span>
                {title}
              </DialogTrigger>
              <DialogContent className={styles.zoom}>
                <DialogTitle className={styles.screenTitle}>
                  {title} <span>on {device}</span>
                </DialogTitle>
                <img src={src} alt={alt} width={width} height={height} />
              </DialogContent>
            </Dialog>
          );
        })}
      </div>
    </>
  );
}
