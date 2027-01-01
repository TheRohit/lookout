import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { LookoutMark } from '@/lib/layout.shared';
import { repo, type Release } from '@/lib/mobile-release';
import { Install } from './install';
import { Screens } from './screens';
import { TrafficBackground } from './traffic';
import styles from './mobile.module.css';

export function MobileDownload({ release }: { release: Release | null | 'offline' }) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <a href="/" className={styles.brand}>
          <LookoutMark /> Lookout
        </a>
        <nav aria-label="Mobile app">
          <a href="/docs/mobile">Setup guide</a>
          <a href={repo}>
            GitHub <ArrowUpRight aria-hidden size={15} />
          </a>
        </nav>
      </header>

      <main>
        <div className={styles.stage}>
          <section aria-labelledby="title" className={styles.banner}>
            <div className={styles.hero}>
              <h1 id="title">
                Your network,
                <br />
                in plain sight.
              </h1>
              <p>
                See who’s connected, what’s using your bandwidth, and where Wi-Fi is weak.{' '}
                <span>All from your phone.</span>
              </p>
              <div className={styles.actions}>
                <a className={cn(buttonVariants(), styles.action)} href="#install">
                  Get Lookout <ArrowRight aria-hidden />
                </a>
                <a
                  className={cn(buttonVariants({ variant: 'secondary' }), styles.quiet)}
                  href="https://try-lookout.rohitm.dev/"
                >
                  Try the demo <ArrowUpRight aria-hidden />
                </a>
                <TrafficBackground />
              </div>
            </div>
          </section>

          <section id="tour" className={styles.gallery} aria-label="App screenshots">
            <Screens />
          </section>
        </div>
        <section id="install" className={styles.section} aria-labelledby="install-title">
          <h2 id="install-title">Install Lookout</h2>
          <p className={styles.requirement}>
            You’ll need <a href="/docs/quickstart">Lookout on your router</a> to connect the app.
          </p>
          <Install release={release} />
        </section>
      </main>
      <footer className={styles.links}>
        <a href="/docs/remote-access">Remote access</a>
        <a href={repo + '/releases'}>Releases</a>
      </footer>
    </div>
  );
}
