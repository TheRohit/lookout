'use client';

import { useState } from 'react';
import qr from 'qrcode-generator';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import styles from './mobile.module.css';

// Installing often needs a second device: an APK found on a computer belongs on
// the phone, and an IPA found on an iPhone belongs on a computer.
export function OpenElsewhere({ target, address }: { target: 'phone' | 'computer'; address: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  const computer = target === 'computer';

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(address);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  }

  let code = '';
  if (target === 'phone') {
    const matrix = qr(0, 'M');
    matrix.addData(address);
    matrix.make();
    code = matrix.createDataURL(6);
  }

  return (
    <Dialog onOpenChange={() => setStatus('idle')}>
      <DialogTrigger
        render={
          <Button
            variant={computer ? 'default' : 'secondary'}
            className={computer ? styles.action : styles.quiet}
          />
        }
      >
        Open on your {target}
      </DialogTrigger>
      <DialogContent className={styles.dialog}>
        <DialogHeader>
          <DialogTitle className={styles.dialogTitle}>Open on your {target}</DialogTitle>
          <DialogDescription className={styles.dialogText}>
            {code
              ? 'Scan with your phone’s camera, then download the app there.'
              : 'Signing the app takes a Mac or Windows computer. Open this address there.'}
          </DialogDescription>
        </DialogHeader>
        {code && (
          <img className={styles.qr} src={code} alt="QR code for the download page" width={208} height={208} />
        )}
        <p className={styles.address}>{address}</p>
        {status === 'manual' && <p role="status">Select the address above and copy it manually.</p>}
        <Button className={styles.action} onClick={copyLink}>
          {status === 'copied' ? <Check aria-hidden /> : <Copy aria-hidden />}
          <span aria-live="polite">{status === 'copied' ? 'Copied' : 'Copy link'}</span>
        </Button>
      </DialogContent>
    </Dialog>
  );
}
