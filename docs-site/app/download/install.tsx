'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/cn';
import { repo, type Release } from '@/lib/mobile-release';
import { OpenElsewhere } from './open-elsewhere';
import { PlatformIcon, visitorPlatform, type Platform } from './platform';
import styles from './mobile.module.css';

const primary = cn(buttonVariants(), styles.action);
const quiet = cn(buttonVariants({ variant: 'secondary' }), styles.quiet);

const pairing = (
  <li key="pair">
    <h4>Pair with your router</h4>
    <p>
      On the dashboard, open <strong>Settings → Access &amp; security → Remote access → Pair phone</strong> and select{' '}
      <strong>Show code</strong>. Scan it in Lookout. <a href="/docs/mobile#pair-a-phone">Pairing guide</a>
    </p>
  </li>
);

const steps: Record<Platform, React.ReactNode> = {
  ios: (
    <ol className={styles.steps}>
      <li>
        <h4>Connect your device</h4>
        <p>
          Download the IPA on your computer and set up a signing tool with this{' '}
          <a href="https://sideloadly.io/#download">desktop signing guide</a>. Connect your iPhone or iPad
          by USB, unlock it and trust the computer.
        </p>
      </li>
      <li>
        <h4>Sign and install</h4>
        <p>
          Choose your device, drag in the IPA, sign with your own Apple account and select{' '}
          <strong>Start</strong>. Only enter your password in the desktop tool, never on this page.
        </p>
      </li>
      <li>
        <h4>Trust your profile</h4>
        <p>
          If prompted, open <strong>Settings → General → VPN &amp; Device Management</strong> and trust
          your own profile. Turn on Developer Mode only if you accept the security change.
        </p>
      </li>
      {pairing}
    </ol>
  ),
  android: (
    <ol className={styles.steps}>
      <li>
        <h4>Open the APK</h4>
        <p>
          Find <strong>Lookout.apk</strong> in your browser’s downloads.
        </p>
      </li>
      <li>
        <h4>Allow the install</h4>
        <p>
          If installation is blocked, tap <strong>Settings</strong>, turn on{' '}
          <strong>Allow from this source</strong> for your browser and go back.
        </p>
      </li>
      <li>
        <h4>Install, then switch it back</h4>
        <p>
          Tap <strong>Install</strong>. Turn the permission off again in{' '}
          <strong>Settings → Apps → Special app access → Install unknown apps</strong>.
        </p>
      </li>
      {pairing}
    </ol>
  ),
};

function Available({
  platform,
  release,
  visitor,
}: {
  platform: Platform;
  release: Release;
  visitor: Platform | 'desktop' | null;
}) {
  const ios = platform === 'ios';
  const base = release.local ? '/mobile/builds' : `${repo}/releases/download/${release.tag}`;
  const file = ios ? 'IPA' : 'APK';
  // Visitor is only set after mount. Never share a locally staged release.
  const address =
    visitor && !release.local && location.protocol === 'https:' ? location.origin + '/download' : '';
  const showComputerLink = ios && visitor === 'ios' && !!address;
  return (
    <div className={styles.platform}>
      <div className={styles.get}>
        <h3>{ios ? 'Install from a Mac or PC' : 'Install on your phone'}</h3>
        <p>
          {ios
            ? 'Sign the app for your device. With a free Apple account, sign again every seven days using the same account and app identifier. Leave the app installed.'
            : 'Download the APK on your Android phone and open it there. You don’t need a computer.'}
        </p>
        <div className={styles.actions}>
          {showComputerLink && <OpenElsewhere target="computer" address={address} />}
          <a className={showComputerLink ? quiet : primary} href={`${base}/Lookout.${file.toLowerCase()}`}>
            <Download aria-hidden /> Download {file}
          </a>
          {!ios && visitor !== 'android' && address && <OpenElsewhere target="phone" address={address} />}
        </div>
        <p className={styles.version}>
          {release.local ? 'Local build' : 'Version'} {release.tag.slice('mobile-v'.length)} ·{' '}
          <a href={base + '/SHA256SUMS'}>Checksums</a>
        </p>
      </div>
      {steps[platform]}
    </div>
  );
}

function Unavailable({ platform, offline }: { platform: Platform; offline: boolean }) {
  const name = platform === 'ios' ? 'iPhone and iPad' : 'Android';
  return (
    <div className={styles.missing}>
      <h3>{offline ? 'Couldn’t check for downloads' : `There’s no ${name} download yet`}</h3>
      <p>
        {offline
          ? 'See if a build is listed on the releases page, or try again in a few minutes.'
          : 'You can open your router’s dashboard in your phone’s browser in the meantime.'}
      </p>
      <div className={styles.actions}>
        <a className={primary} href={repo + '/releases?q=mobile-v'}>
          Check mobile releases
        </a>
      </div>
    </div>
  );
}

export function Install({ release }: { release: Release | null | 'offline' }) {
  const offline = release === 'offline';
  const current = release && release !== 'offline' ? release : null;
  const [platform, choose] = useState<Platform>(current?.ipa && !current.apk ? 'ios' : 'android');
  const [visitor, setVisitor] = useState<Platform | 'desktop' | null>(null);
  useEffect(() => {
    const device = visitorPlatform();
    setVisitor(device);
    if (device !== 'desktop') choose(device);
  }, []);

  return (
    <Tabs value={platform} onValueChange={(value) => choose(value as Platform)} className={styles.install}>
      <TabsList className={styles.platforms} aria-label="Your phone">
        <TabsTrigger value="ios">
          <PlatformIcon platform="ios" /> iPhone &amp; iPad
        </TabsTrigger>
        <TabsTrigger value="android">
          <PlatformIcon platform="android" /> Android
        </TabsTrigger>
      </TabsList>
      {(['ios', 'android'] as const).map((name) => (
        <TabsContent key={name} value={name} className={styles.panel}>
          {current?.[name === 'ios' ? 'ipa' : 'apk'] ? (
            <Available platform={name} release={current} visitor={visitor} />
          ) : (
            <Unavailable platform={name} offline={offline} />
          )}
        </TabsContent>
      ))}
    </Tabs>
  );
}
