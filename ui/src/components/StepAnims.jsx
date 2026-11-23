// Little looping stories for the "How a bulk audit works" cards. The loops are
// CSS keyframes (.st-* in styles.css): 5s, ease-out, transform/opacity/clip-path
// only. Reduced-motion users get the final, still frame.
import { Check, MousePointer2, Download } from 'lucide-react';

// 01 · a domain gets typed, the cursor clicks "Start scan"
export function AnimAdd() {
  return (
    <div className="relative grid gap-2.5">
      <div className="flex h-8 items-center rounded-lg bg-card px-3 font-mono text-[11.5px] text-ink shadow-[0_1px_0_rgb(23_24_28/.06)]">
        <span className="st st-type whitespace-nowrap">yourwebsite.com</span>
      </div>
      <div className="st st-press justify-self-end rounded-lg bg-ink px-3 py-1.5 text-[11px] font-semibold text-white">Start scan</div>
      <span className="st st-cursor absolute right-6 top-14 text-ink"><MousePointer2 className="size-4 fill-white" /></span>
    </div>
  );
}

// 02 · URLs scroll past, each one ticked off, progress fills
const URLS = ['/', '/about', '/blog/how-to-bake', '/products/blue-shoe', '/contact', '/faq'];
export function AnimScan() {
  return (
    <div className="grid gap-2.5">
      <div className="h-1.5 overflow-hidden rounded-full bg-card/70">
        <div className="st st-fill h-full origin-left rounded-full bg-ink" />
      </div>
      <div className="relative h-[84px] overflow-hidden [mask-image:linear-gradient(transparent,black_22%,black_78%,transparent)]">
        <div className="st st-scroll grid gap-1.5">
          {URLS.map((u, i) => (
            <div key={u} className="flex h-6 items-center justify-between rounded-md bg-card px-2.5 font-mono text-[10.5px] text-mute">
              {u}
              <span className={`st st-tick st-tick-${i} grid size-4 place-items-center rounded bg-green text-ink`}><Check className="size-2.5" strokeWidth={3.5} /></span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// 03 · each row shows "checking", then flips to missing / done
const ROWS = [['Blog post', false], ['Product', false], ['Contact', true]];
export function AnimReview() {
  return (
    <div className="grid gap-1.5">
      {ROWS.map(([label, done], i) => (
        <div key={label} className="flex h-7 items-center justify-between rounded-md bg-card px-2.5 text-[11px] font-semibold">
          {label}
          <span className="relative grid h-[18px] w-14 place-items-center">
            <span className={`st st-wait-${i} absolute inset-0 grid place-items-center rounded bg-wash text-[9.5px] text-mute motion-reduce:hidden`}>checking</span>
            <span className={`st st-flip-${i} absolute inset-0 grid place-items-center rounded text-[9.5px] text-ink ${done ? 'bg-green' : 'bg-pink'}`}>{done ? 'done' : 'missing'}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

// 04 · the files sit ready, lift away, and drop back in one by one
const FILES = ['XLS', 'ZIP', '{ }'];
export function AnimDownload() {
  return (
    <div className="relative grid justify-items-center gap-2">
      <div className="flex gap-2">
        {FILES.map((f, i) => (
          <span key={f} className={`st st-drop-${i} grid h-14 w-11 place-items-end justify-center rounded-md bg-card pb-1.5 font-mono text-[10px] font-bold shadow-[0_1px_0_rgb(23_24_28/.06)]`}>{f}</span>
        ))}
      </div>
      <span className="st st-saved flex items-center gap-1 rounded-md bg-ink px-2 py-1 text-[10.5px] font-semibold text-white"><Download className="size-3" /> Saved</span>
    </div>
  );
}
