import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Toaster } from 'sonner';
import { ArrowUpRight, BookOpen } from 'lucide-react';
import { TipProvider, Dialog, Tag, Button, cn } from './components/ui.jsx';
import { api, ext } from './lib/api.js';
import SchemaDrift from './components/SchemaDrift.jsx';
import Welcome from './views/Welcome.jsx';
import Generator from './views/Generator.jsx';
import Validator from './views/Validator.jsx';
import Bulk from './views/Bulk.jsx';
import Settings from './views/Settings.jsx';

const APP_VIEWS = [['welcome', 'Start here'], ['bulk', 'Bulk audit'], ['generator', 'Generator'], ['validator', 'Validator']];
const PANEL_VIEWS = [['generator', 'Generator'], ['validator', 'Validator']];

function initialView(mode) {
  const h = location.hash.slice(1);
  if (/^job=/.test(h)) return 'bulk';
  const all = mode === 'panel' ? PANEL_VIEWS : [...APP_VIEWS, ['settings']];
  return all.some(([v]) => v === h) ? h : all[0][0];
}

export default function App({ mode }) {
  const panel = mode === 'panel';
  const [view, setView] = useState(() => initialView(mode));
  const [meta, setMeta] = useState(null);
  const [playbook, setPlaybook] = useState(false);
  // Generator → Validator hand-off ({ url } or { code }), with a nonce so repeats re-run.
  const [valRequest, setValRequest] = useState(null);

  useEffect(() => { api('/api/meta').then(setMeta).catch(() => {}); }, []);
  // Keep the scan link (#job=…) while on Bulk, and restore it when coming back.
  const jobHash = useRef('');
  useEffect(() => {
    if (/^#job=/.test(location.hash)) jobHash.current = location.hash;
    const want = view === 'bulk' && jobHash.current ? jobHash.current : `#${view}`;
    if (location.hash !== want) history.replaceState(null, '', want);
  }, [view]);

  const go = (v) => { setView(v); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const validate = (req) => { setValRequest({ ...req, nonce: Date.now() }); go('validator'); };
  const views = panel ? PANEL_VIEWS : [...APP_VIEWS, ...(ext() ? [['settings', 'Settings']] : [])];

  // Screens stay mounted once opened (just hidden), so a running scan, pasted
  // URLs, filters and the generator form survive switching between tools.
  const [visited, setVisited] = useState(() => new Set([view]));
  useEffect(() => { setVisited((v) => (v.has(view) ? v : new Set(v).add(view))); }, [view]);
  const screens = {
    welcome: () => <Welcome go={go} />,
    generator: () => <Generator panel={panel} onValidate={validate} />,
    validator: () => <Validator panel={panel} request={valRequest} />,
    bulk: () => <Bulk meta={meta} />,
    settings: () => <Settings />,
  };
  const page = (
    <main className={cn('mx-auto w-full', panel ? 'px-3 pt-3 pb-8' : 'max-w-[1180px] px-4 md:px-8 pt-6 pb-16')}>
      {Object.entries(screens).filter(([v]) => visited.has(v)).map(([v, render]) => (
        <motion.div key={v} hidden={view !== v} initial={false} animate={view === v ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
          transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}>
          {render()}
        </motion.div>
      ))}
    </main>
  );

  return (
    <TipProvider>
      {panel ? (
        <div className="min-h-screen">
          <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-paper/85 backdrop-blur px-3 h-14">
            <Logo />
            <Nav views={views} view={view} go={go} horizontal />
            <Button size="sm" className="ml-auto" onClick={() => ext()?.openApp()}>Bulk audit <ArrowUpRight className="size-3.5" /></Button>
          </header>
          {page}
        </div>
      ) : (
        <div className="min-h-screen md:grid md:grid-cols-[232px_1fr]">
          <aside className="isolate sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-paper/90 backdrop-blur px-4 h-14 md:h-screen md:flex-col md:items-stretch md:gap-1 md:overflow-hidden md:border-b-0 md:border-r md:bg-card md:px-3 md:py-5">
            <SchemaDrift className="pointer-events-none absolute inset-0 -z-10 hidden md:flex [mask-image:linear-gradient(to_bottom,transparent_30%,black_42%,black_84%,transparent_97%)]" />
            <div className="md:px-1.5 md:pb-6"><Logo full /></div>
            <Nav views={views} view={view} go={go} />
            <button type="button" onClick={() => setPlaybook(true)}
              className="hidden md:grid mt-auto gap-1 rounded-xl border border-line bg-wash/95 p-3.5 text-left transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-ink">
              <span className="flex items-center gap-2 font-display font-bold"><BookOpen className="size-4" /> Schema playbook</span>
              <span className="text-[12px] text-ink/65">Which schema each page type needs.</span>
            </button>
          </aside>
          <div className="min-w-0">{page}</div>
        </div>
      )}
      <Playbook open={playbook} onOpenChange={setPlaybook} meta={meta} />
      <Toaster position="bottom-center" toastOptions={{ className: '!font-sans !rounded-xl !border-line !shadow-pop', duration: 2200 }} />
    </TipProvider>
  );
}

function Logo({ full }) {
  return (
    <div className="group/logo flex items-center gap-2.5 font-display text-[16px] font-extrabold tracking-tight">
      <span className="grid size-8 place-items-center rounded-lg bg-ink font-mono text-[12px] text-white transition-transform duration-300 group-hover/logo:-rotate-6">{'{}'}</span>
      <span className={cn(full ? 'hidden sm:inline' : 'hidden')}>Schema Studio</span>
    </div>
  );
}

function Nav({ views, view, go, horizontal }) {
  // Number keys 1–9 jump between pages (ignored while typing).
  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || /input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable) return;
      const v = views[Number(e.key) - 1];
      if (v) go(v[0]);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [views, go]);
  return (
    <nav aria-label="Tools" className={cn('flex gap-1 overflow-x-auto', !horizontal && 'md:flex-col md:gap-1.5 md:overflow-visible')}>
      {views.map(([v, l], i) => {
        const on = view === v;
        return (
          <button key={v} type="button" onClick={() => go(v)} aria-current={on ? 'page' : undefined} aria-keyshortcuts={String(i + 1)}
            className={cn('relative flex items-center justify-between gap-3 whitespace-nowrap rounded-xl px-3 py-2.5 text-left text-[13.5px] font-semibold transition-colors duration-200',
              on ? 'text-ink' : 'text-mute hover:bg-wash hover:text-ink')}>
            {on && (
              <motion.span layoutId="nav-pill" transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                className="absolute inset-0 rounded-xl bg-icy" />
            )}
            <span className="relative">{l}</span>
            {!horizontal && <kbd className={cn('relative hidden rounded-md px-1.5 font-sans text-[11px] font-semibold tabular-nums md:inline', on ? 'bg-card/70 text-ink' : 'text-faint')}>{i + 1}</kbd>}
          </button>
        );
      })}
    </nav>
  );
}

function Playbook({ open, onOpenChange, meta }) {
  const pt = meta?.pageTypes || {};
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Schema playbook" subtitle="What each kind of page should have" wide>
      <div className="divide-y divide-line">
        {Object.values(pt).map((v) => (
          <div key={v.label} className="grid gap-2 py-3 sm:grid-cols-[180px_1fr]">
            <div className="font-semibold">{v.label}</div>
            <div>
              <div className="flex flex-wrap gap-1">
                {v.required.map((t) => <Tag key={t} tone="info">{t}</Tag>)}
                {v.recommended.map((t) => <Tag key={t} tone="line">{t}</Tag>)}
              </div>
              <p className="mt-1.5 text-[13px] text-mute">{v.why}</p>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[12.5px] text-mute">Blue = required. Outlined = recommended.</p>
    </Dialog>
  );
}
