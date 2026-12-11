import { NextRequest, NextResponse } from 'next/server';
import { isMarkdownPreferred, rewritePath } from 'fumadocs-core/negotiation';
import { docsRoute } from '@/lib/shared';

const { rewrite: rewriteDocs } = rewritePath(
  `${docsRoute}{/*path}`,
  `/llms.mdx${docsRoute}{/*path}.md`,
);

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // files like `/docs/page.md` are served by the rewrites of the Next.js config
  const markdownPath = !/\.(md|txt)$/.test(pathname) && rewriteDocs(pathname);

  if (markdownPath && isMarkdownPreferred(request)) {
    return NextResponse.rewrite(new URL(markdownPath, request.nextUrl), {
      // this URL has two representations, selected by `Accept`
      headers: { Vary: 'Accept' },
    });
  }

  const response = NextResponse.next();
  if (markdownPath) {
    response.headers.append('Vary', 'Accept');
  }
  return response;
}
