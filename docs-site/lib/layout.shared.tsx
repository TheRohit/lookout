import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { appName, gitConfig } from './shared';

export function LookoutMark() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      className="size-5 shrink-0"
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="6" fill="currentColor" />
      <text
        x="16"
        y="21"
        textAnchor="middle"
        fontFamily="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"
        fontWeight="700"
        fontSize="15"
        className="fill-fd-background"
      >
        [l]
      </text>
    </svg>
  );
}

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
          <LookoutMark />
          <span>{appName}</span>
        </span>
      ),
    },
    links: [
      {
        text: 'Documentation',
        url: '/docs',
        active: 'nested-url',
      },
      { text: 'Mobile app', url: '/download', active: 'url' },
      {
        text: 'Releases',
        url: `https://github.com/${gitConfig.user}/${gitConfig.repo}/releases`,
        external: true,
      },
    ],
    githubUrl: `https://github.com/${gitConfig.user}/${gitConfig.repo}`,
  };
}
