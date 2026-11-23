import { motion } from 'motion/react';
import { Card, ArrowCycle, cn } from '../components/ui.jsx';
import Topography from '../components/Topography.jsx';
import { AnimAdd, AnimScan, AnimReview, AnimDownload } from '../components/StepAnims.jsx';

const rise = (i = 0) => ({ initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { delay: 0.05 * i, duration: 0.45, ease: [0.22, 1, 0.36, 1] } });

const CHOICES = [
  { v: 'bulk', title: 'Audit a website', text: 'Every page, checked and fixed in bulk.', time: '2–10 min', bg: 'bg-icy' },
  { v: 'generator', title: 'Make schema for one page', text: 'Paste a URL, copy the code.', time: '1 min', bg: 'bg-petal' },
  { v: 'validator', title: 'Check existing schema', text: 'Find errors on any page.', time: '10 sec', bg: 'bg-green' },
];

export default function Welcome({ go }) {
  return (
    <div className="grid gap-10">
      <motion.section {...rise()} className="relative isolate overflow-hidden rounded-3xl bg-icy px-7 py-9 md:px-10 md:py-12">
        <Topography color="40,110,190" fade={{ dir: 'x', stops: [[0.25, 0], [0.7, 1]] }} className="pointer-events-none absolute inset-0 -z-10 size-full" />
        <span className="inline-block rounded-md bg-card px-2 py-0.5 text-[12px] font-semibold">New here? Start with this</span>
        <h1 className="mt-4 max-w-2xl text-[34px] md:text-[44px] font-bold leading-[1.05]">Help Google understand every page on your site</h1>
        <p className="mt-4 max-w-xl text-[15.5px] text-[#2b3a4a]">Schema is a small code label for each page. Get it right and search results can show prices, ratings and FAQs.</p>
      </motion.section>

      <section>
        <h2 className="mb-4 text-xl font-bold">What do you want to do?</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {CHOICES.map((c, i) => (
            <motion.button key={c.v} type="button" onClick={() => go(c.v)} {...rise(i + 1)} whileHover={{ y: -3 }} whileTap={{ scale: 0.98 }}
              className={cn('group flex min-h-40 flex-col gap-2 rounded-2xl p-5 text-left', c.bg)}>
              <span className="font-display text-[19px] font-bold leading-tight">{c.title}</span>
              <span className="text-[14px] text-ink/75">{c.text}</span>
              <span className="mt-auto flex items-center justify-between pt-3 text-[12.5px] font-semibold">
                {c.time}
                <span className="grid size-8 place-items-center rounded-lg bg-ink text-white"><ArrowCycle /></span>
              </span>
            </motion.button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-4 text-xl font-bold">How a bulk audit works</h2>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Step i={0} n="01" title="Add your site" text="A domain or a URL list." bg="bg-icy"><AnimAdd /></Step>
          <Step i={1} n="02" title="We check each page" text="Automatic. Grab a coffee." bg="bg-petal"><AnimScan /></Step>
          <Step i={2} n="03" title="See what's missing" text="A simple to-do list." bg="bg-green"><AnimReview /></Step>
          <Step i={3} n="04" title="Download the code" text="Excel, ZIP or JSON." bg="bg-sky"><AnimDownload /></Step>
        </ol>
      </section>

      <motion.div {...rise(4)} className="grid gap-4 md:grid-cols-2">
        <Card>
          <h2 className="text-lg font-bold">Good to know</h2>
          <dl className="mt-3 grid gap-3 text-[14px]">
            <div><dt className="font-semibold">TODO</dt><dd className="text-mute">A value we couldn't find. You fill it in; we never guess.</dd></div>
            <div><dt className="font-semibold">Needs review</dt><dd className="text-mute">Something looks off. Worth a quick look.</dd></div>
          </dl>
        </Card>
        <Card>
          <h2 className="text-lg font-bold">Where does the code go?</h2>
          <dl className="mt-3 grid gap-3 text-[14px]">
            <div><dt className="font-semibold">WordPress</dt><dd className="text-mute">Rank Math or Yoast "custom schema" box.</dd></div>
            <div><dt className="font-semibold">Any other site</dt><dd className="text-mute">Inside the page's <code>&lt;head&gt;</code>.</dd></div>
          </dl>
        </Card>
      </motion.div>
    </div>
  );
}

function Step({ i, n, title, text, bg, children }) {
  return (
    <motion.li {...rise(i + 2)} className="grid content-start gap-3 rounded-2xl border border-line bg-card p-3.5">
      <div className={cn('relative grid h-36 content-center overflow-hidden rounded-xl p-4', bg)} aria-hidden>{children}</div>
      <div className="px-1">
        <div className="flex items-baseline gap-2 font-display text-[16px] font-bold"><span className="text-[12px] font-semibold tabular-nums text-faint">{n}</span>{title}</div>
        <p className="mt-0.5 text-[13px] text-mute">{text}</p>
      </div>
    </motion.li>
  );
}
