// Sidebar background: columns of schema.org words drifting slowly upward, with
// some words in a soft pastel chip. Plain DOM text moved by a CSS animation
// (no per-frame canvas repaint, which made Chromium mis-paint on scroll).
import { useMemo } from 'react';
import { cn } from './ui.jsx';

const WORDS = ['@type', 'Product', 'FAQPage', 'Article', 'Offer', 'BreadcrumbList', 'Organization', 'WebSite', '{ }', 'Recipe',
  'Event', 'name', 'price', 'author', 'LocalBusiness', 'HowTo', 'VideoObject', 'JobPosting', 'Review', '@context', 'image', 'url'];
const CHIPS = ['bg-icy/50', 'bg-petal/50', 'bg-green/50', 'bg-sky/50', 'bg-pink/50'];

export default function SchemaDrift({ className, columns = 2, rows = 30 }) {
  const cols = useMemo(() => {
    let s = 3;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    return Array.from({ length: columns }, () => ({
      duration: 70 + rnd() * 40, // seconds for one full pass
      delay: -rnd() * 60,
      words: Array.from({ length: rows }, () => ({ w: WORDS[Math.floor(rnd() * WORDS.length)], chip: rnd() < 0.14 ? CHIPS[Math.floor(rnd() * CHIPS.length)] : null })),
    }));
  }, [columns, rows]);
  return (
    <div aria-hidden className={cn('flex gap-3 overflow-hidden px-3 font-mono text-[12px] leading-[30px]', className)}>
      {cols.map((c, i) => (
        <div key={i} className="min-w-0 flex-1">
          {/* Two copies stacked; moving up by one copy's height loops seamlessly. */}
          <div className="drift-up" style={{ animationDuration: `${c.duration}s`, animationDelay: `${c.delay}s` }}>
            {[0, 1].map((k) => (
              <div key={k}>
                {c.words.map((x, j) => (
                  <div key={j} className="truncate">
                    <span className={cn('rounded-[5px] px-1.5 py-0.5', x.chip ? cn(x.chip, 'text-ink/45') : 'text-link/35')}>{x.w}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
