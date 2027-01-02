export type Platform = 'ios' | 'android';

export function visitorPlatform(): Platform | 'desktop' {
  if (/Android/.test(navigator.userAgent)) return 'android';
  if (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
    return 'ios';
  return 'desktop';
}

export function PlatformIcon({ platform }: { platform: Platform }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="size-5">
      {platform === 'ios' ? (
        <path
          d="M17.1 12.6c-.03-3.1 2.54-4.6 2.66-4.67-1.45-2.12-3.7-2.4-4.5-2.43-1.9-.2-3.72 1.1-4.68 1.1-.97 0-2.47-1.07-4.05-1.03C4.46 5.6 2.55 6.78 1.48 8.6c-2.14 3.72-.54 9.24 1.55 12.26 1.02 1.48 2.25 3.12 3.84 3.07 1.54-.06 2.12-1 3.99-1s2.4 1 4.03.97c1.67-.04 2.72-1.49 3.74-2.97 1.17-1.71 1.66-3.37 1.69-3.46-.04-.02-3.19-1.22-3.22-4.87ZM14.04 3.5C14.9 2.47 15.48 1.02 15.33 0c-1.24.05-2.75.82-3.64 1.86-.78.9-1.47 2.35-1.28 3.58 1.39.11 2.8-.7 3.63-1.94Z"
          transform="translate(2 1) scale(.91)"
        />
      ) : (
        <path
          fillRule="evenodd"
          d="M17.5 8.6 19.54 5a.5.5 0 0 0-.87-.5L16.6 8.14A12.7 12.7 0 0 0 12 7.3a12.7 12.7 0 0 0-4.6.84L5.33 4.5a.5.5 0 0 0-.87.5L6.5 8.6A11.8 11.8 0 0 0 0 18.8h24a11.8 11.8 0 0 0-6.5-10.2ZM6.5 15.8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm11 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"
        />
      )}
    </svg>
  );
}
