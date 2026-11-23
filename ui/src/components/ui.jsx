// Component kit in the shadcn/ui style: Radix primitives for behaviour and
// accessibility, Tailwind for looks, Motion for the small animations.
import { forwardRef, useEffect, useId, useRef, useState } from 'react';
import { motion, AnimatePresence, animate, useReducedMotion } from 'motion/react';
import * as RSelect from '@radix-ui/react-select';
import * as RPopover from '@radix-ui/react-popover';
import * as RDialog from '@radix-ui/react-dialog';
import * as RTabs from '@radix-ui/react-tabs';
import * as RScroll from '@radix-ui/react-scroll-area';
import * as RTooltip from '@radix-ui/react-tooltip';
import { Command } from 'cmdk';
import { useDropzone } from 'react-dropzone';
import { Check, ChevronDown, Search, X, Upload, FileSpreadsheet, ArrowRight } from 'lucide-react';
import Topography from './Topography.jsx';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...a) => twMerge(clsx(a));
const spring = { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 };

// ------------------------------------------------------------ Button
const BTN = {
  base: 'relative inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold rounded-[10px] transition-colors duration-150 select-none disabled:opacity-50 disabled:pointer-events-none',
  primary: 'bg-ink text-white hover:bg-ink-2',
  secondary: 'bg-card text-ink border border-line-2 hover:bg-wash hover:border-faint',
  ghost: 'text-mute hover:text-ink hover:bg-wash',
  soft: 'bg-wash text-ink hover:bg-wash-2',
  sm: 'h-8 px-3 text-[13px] rounded-lg',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-6 text-[15px] rounded-xl',
  icon: 'size-8 p-0 rounded-lg',
};
export const Button = forwardRef(function Button({ variant = 'secondary', size = 'md', className, loading, children, ...p }, ref) {
  return (
    <motion.button ref={ref} whileTap={{ scale: 0.97 }} transition={spring} className={cn('group', BTN.base, BTN[variant], BTN[size], className)} {...p}>
      {loading && <span className="size-3.5 rounded-full border-2 border-current border-r-transparent animate-spin" aria-hidden />}
      {children}
    </motion.button>
  );
});

// ------------------------------------------------------------ Inputs
const FIELD = 'w-full bg-card border border-line-2 rounded-[10px] px-3.5 text-[14px] text-ink placeholder:text-faint transition-[border-color,box-shadow] duration-150 hover:border-faint focus:outline-none focus:border-ink focus:ring-4 focus:ring-icy/70';
export const Input = forwardRef(function Input({ className, icon: Icon, ...p }, ref) {
  if (!Icon) return <input ref={ref} className={cn(FIELD, 'h-10', className)} {...p} />;
  return (
    <div className="relative">
      <Icon className="absolute left-3.5 top-3 size-4 text-faint pointer-events-none" />
      <input ref={ref} className={cn(FIELD, 'h-10 pl-10', className)} {...p} />
    </div>
  );
});
export const Textarea = forwardRef(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(FIELD, 'py-2.5 min-h-24 resize-y leading-relaxed', className)} {...p} />;
});

export function Field({ label, hint, className, children, htmlFor }) {
  return (
    <div className={cn('grid content-start gap-1.5', className)}>
      {label && <label htmlFor={htmlFor} className="text-[13px] font-semibold text-ink">{label}</label>}
      {children}
      {hint && <div className="text-[12px] text-mute">{hint}</div>}
    </div>
  );
}

// ------------------------------------------------------------ Select (searchable when long)
// options: [{ value, label }] ; value '' is allowed and shown as placeholder.
export function Select({ value, onChange, options, placeholder = 'Choose…', className, size = 'md', disabled, 'aria-label': ariaLabel, searchable }) {
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o || '—' } : o));
  const current = opts.find((o) => o.value === value);
  const search = searchable ?? opts.length > 8;
  const trigger = cn(FIELD, 'inline-flex items-center justify-between gap-2 text-left cursor-pointer data-[state=open]:border-ink data-[state=open]:ring-4 data-[state=open]:ring-icy/70',
    size === 'sm' ? 'h-8 px-2.5 text-[13px] rounded-lg' : 'h-10', disabled && 'opacity-50 pointer-events-none', className);
  const label = <span className={cn('truncate', !current && 'text-faint')}>{current?.label ?? placeholder}</span>;
  const chev = (open) => <ChevronDown className={cn('size-4 shrink-0 text-mute transition-transform duration-200', open && 'rotate-180')} />;

  if (search) return <Combobox {...{ value, onChange, opts, trigger, label, chev, ariaLabel, disabled }} />;
  // Radix Select needs non-empty values: map '' to a sentinel.
  const EMPTY = '__empty__';
  return (
    <RSelect.Root value={value === '' || value == null ? EMPTY : value} onValueChange={(v) => onChange(v === EMPTY ? '' : v)} disabled={disabled}>
      <RSelect.Trigger className={cn(trigger, 'group')} aria-label={ariaLabel}>
        {label}
        <RSelect.Icon asChild><ChevronDown className="size-4 shrink-0 text-mute transition-transform duration-200 group-data-[state=open]:rotate-180" /></RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content position="popper" sideOffset={6} className="z-50 min-w-[var(--radix-select-trigger-width)] max-h-[min(340px,var(--radix-select-content-available-height))] overflow-hidden rounded-xl border border-line bg-card p-1 shadow-pop origin-[var(--radix-select-content-transform-origin)] data-[state=open]:animate-[pop_.16s_var(--ease-out-quint)]">
          <RSelect.Viewport className="p-0">
            {opts.map((o) => (
              <RSelect.Item key={o.value || EMPTY} value={o.value === '' ? EMPTY : o.value} className="relative flex items-center justify-between gap-6 rounded-lg px-2.5 py-1.5 text-[13.5px] cursor-pointer outline-none select-none data-[highlighted]:bg-wash data-[state=checked]:font-semibold">
                <RSelect.ItemText>{o.label}</RSelect.ItemText>
                <RSelect.ItemIndicator><Check className="size-3.5" /></RSelect.ItemIndicator>
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}

function Combobox({ value, onChange, opts, trigger, label, chev, ariaLabel, disabled }) {
  const [open, setOpen] = useState(false);
  return (
    <RPopover.Root open={open} onOpenChange={setOpen}>
      <RPopover.Trigger className={trigger} aria-label={ariaLabel} disabled={disabled} role="combobox" aria-expanded={open}>
        {label}{chev(open)}
      </RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content sideOffset={6} align="start" className="z-50 w-[max(var(--radix-popover-trigger-width),240px)] rounded-xl border border-line bg-card shadow-pop overflow-hidden origin-[var(--radix-popover-content-transform-origin)] data-[state=open]:animate-[pop_.16s_var(--ease-out-quint)]">
          <Command loop className="flex flex-col">
            <div className="flex items-center gap-2 border-b border-line px-3">
              <Search className="size-4 text-faint" />
              <Command.Input autoFocus placeholder="Search…" className="h-10 w-full bg-transparent text-[13.5px] outline-none placeholder:text-faint" />
            </div>
            <Command.List className="max-h-72 overflow-y-auto overscroll-contain p-1">
              <Command.Empty className="px-3 py-6 text-center text-[13px] text-mute">No match</Command.Empty>
              {opts.map((o) => (
                <Command.Item key={o.value} value={`${o.label} ${o.value}`} onSelect={() => { onChange(o.value); setOpen(false); }}
                  className="flex items-center justify-between gap-6 rounded-lg px-2.5 py-1.5 text-[13.5px] cursor-pointer data-[selected=true]:bg-wash">
                  <span className={cn(o.value === value && 'font-semibold')}>{o.label}</span>
                  {o.value === value && <Check className="size-3.5" />}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}

// ------------------------------------------------------------ Tabs with a sliding pill
export function Segmented({ value, onChange, items, className, size = 'md' }) {
  const id = useId();
  return (
    <div role="tablist" className={cn('inline-flex rounded-xl bg-wash p-1 gap-0.5', className)}>
      {items.map(([v, l]) => (
        <button key={v} role="tab" aria-selected={value === v} type="button" onClick={() => onChange(v)}
          className={cn('relative rounded-[9px] font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-icy', size === 'sm' ? 'px-3 h-8 text-[13px]' : 'px-4 h-9 text-[13.5px]', value === v ? 'text-ink' : 'text-mute hover:text-ink')}>
          {value === v && <motion.span layoutId={`seg-${id}`} transition={spring} className="absolute inset-0 rounded-[9px] bg-card shadow-[0_1px_2px_rgb(23_24_28/.08),0_0_0_1px_var(--color-line)]" />}
          <span className="relative">{l}</span>
        </button>
      ))}
    </div>
  );
}

export function UnderlineTabs({ value, onChange, items }) {
  const id = useId();
  return (
    <RTabs.Root value={value} onValueChange={onChange}>
      <RTabs.List className="flex gap-1 border-b border-line">
        {items.map(([v, l]) => (
          <RTabs.Trigger key={v} value={v} className={cn('relative px-3 h-10 rounded-lg text-[13.5px] font-semibold inline-flex items-center gap-2 transition-colors outline-none focus-visible:bg-icy/50', value === v ? 'text-ink' : 'text-mute hover:text-ink')}>
            {l}
            {value === v && <motion.span layoutId={`ul-${id}`} transition={spring} className="absolute left-2 right-2 -bottom-px h-0.5 rounded-full bg-ink" />}
          </RTabs.Trigger>
        ))}
      </RTabs.List>
    </RTabs.Root>
  );
}

// ------------------------------------------------------------ Card, Badge, Tag
export function Card({ className, children, ...p }) {
  return <section className={cn('rounded-2xl border border-line bg-card p-6', className)} {...p}>{children}</section>;
}
const TONE = { ok: 'bg-green', warn: 'bg-petal', bad: 'bg-pink', info: 'bg-icy', sky: 'bg-sky', mute: 'bg-wash text-mute', line: 'bg-card border border-line', new: 'bg-icy' };
export function Tag({ tone = 'mute', className, children, ...p }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-px text-[11.5px] font-semibold whitespace-nowrap text-ink', TONE[tone], className)} {...p}>{children}</span>;
}

// ------------------------------------------------------------ Tooltip
export function Tip({ content, children, side = 'top' }) {
  if (!content) return children;
  return (
    <RTooltip.Root delayDuration={250}>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content side={side} sideOffset={6} className="z-50 max-w-80 rounded-lg bg-ink px-2.5 py-1.5 text-[12.5px] leading-snug text-white whitespace-pre-line data-[state=delayed-open]:animate-[pop_.14s_var(--ease-out-quint)]">
          {content}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}
export const TipProvider = RTooltip.Provider;

// ------------------------------------------------------------ Scroll area
export function Scroll({ className, viewportClassName, children, horizontal }) {
  const bar = 'flex select-none touch-none p-0.5 transition-colors data-[orientation=vertical]:w-2.5 data-[orientation=horizontal]:h-2.5 data-[orientation=horizontal]:flex-col';
  return (
    <RScroll.Root type="hover" className={cn('relative overflow-hidden', className)}>
      <RScroll.Viewport className={cn('size-full rounded-[inherit]', viewportClassName)}>{children}</RScroll.Viewport>
      <RScroll.Scrollbar orientation="vertical" className={bar}><RScroll.Thumb className="relative flex-1 rounded-full bg-line-2 hover:bg-faint" /></RScroll.Scrollbar>
      {horizontal && <RScroll.Scrollbar orientation="horizontal" className={bar}><RScroll.Thumb className="relative flex-1 rounded-full bg-line-2 hover:bg-faint" /></RScroll.Scrollbar>}
      <RScroll.Corner />
    </RScroll.Root>
  );
}

// ------------------------------------------------------------ Dialog
export function Dialog({ open, onOpenChange, title, subtitle, children, wide }) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <RDialog.Portal forceMount>
            <RDialog.Overlay asChild forceMount>
              <motion.div className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
            </RDialog.Overlay>
            <RDialog.Content asChild forceMount aria-describedby={undefined}>
              <motion.div initial={{ opacity: 0, y: 14, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.99 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className={cn('fixed z-50 left-1/2 top-[5vh] -translate-x-1/2 w-[calc(100vw-24px)] max-h-[90vh] flex flex-col rounded-2xl border border-line bg-card shadow-pop', wide ? 'max-w-[980px]' : 'max-w-[760px]')}>
                <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-line">
                  <div className="min-w-0">
                    <RDialog.Title className="font-display text-lg font-bold tracking-tight">{title}</RDialog.Title>
                    {subtitle && <p className="mt-0.5 text-[12.5px] text-mute break-all">{subtitle}</p>}
                  </div>
                  <RDialog.Close asChild><Button variant="ghost" size="icon" aria-label="Close"><X className="size-4" /></Button></RDialog.Close>
                </div>
                <div className="overflow-y-auto px-6 py-5">{children}</div>
              </motion.div>
            </RDialog.Content>
          </RDialog.Portal>
        )}
      </AnimatePresence>
    </RDialog.Root>
  );
}

// ------------------------------------------------------------ Dropzone
export function Dropzone({ onFile, file, error }) {
  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    multiple: false,
    accept: { 'text/csv': ['.csv'], 'text/plain': ['.txt', '.tsv'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] },
    onDrop: (files) => files[0] && onFile(files[0]),
  });
  return (
    <div {...getRootProps()} className={cn('group relative cursor-pointer rounded-2xl border-[1.5px] border-dashed px-6 py-8 text-center transition-colors duration-200',
      isDragActive ? 'border-ink bg-icy/60' : error ? 'border-bad/50 bg-pink/20' : file ? 'border-ok/40 bg-green/30' : 'border-line-2 bg-wash/60 hover:border-faint hover:bg-wash')}>
      <input {...getInputProps()} />
      <motion.div animate={{ y: isDragActive ? -4 : 0 }} transition={spring}
        className="mx-auto mb-3 grid size-11 place-items-center rounded-xl border border-line bg-card text-ink">
        {file ? <FileSpreadsheet className="size-5" /> : <Upload className="size-5" />}
      </motion.div>
      <div className="font-semibold">{file ? file.name : isDragActive ? 'Drop it' : 'Drop a file or click to browse'}</div>
      <div className={cn('mt-1 text-[12.5px]', error ? 'text-bad font-semibold' : file ? 'text-ok font-semibold' : 'text-mute')}>
        {error || file?.note || 'CSV, Excel or TXT · any column with URLs'}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ Number that counts up
export function Ticker({ value, className }) {
  const ref = useRef(null);
  const prev = useRef(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) { el.textContent = value.toLocaleString(); prev.current = value; return; }
    const c = animate(prev.current, value, { duration: 0.7, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => { el.textContent = Math.round(v).toLocaleString(); } });
    prev.current = value;
    return () => c.stop();
  }, [value, reduce]);
  return <span ref={ref} className={cn('tabular-nums', className)}>0</span>;
}

// ------------------------------------------------------------ Misc
export function Disclosure({ title, defaultOpen, children, className, right }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <div className={cn('rounded-xl border border-line overflow-hidden', className)}>
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center gap-2 px-3.5 py-2.5 text-left font-semibold hover:bg-wash transition-colors">
        <ChevronDown className={cn('size-4 text-mute transition-transform duration-200', !open && '-rotate-90')} />
        <span className="flex-1 min-w-0">{title}</span>{right}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <div className="border-t border-line">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Checkbox({ checked, onChange, label }) {
  return (
    <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[13px] text-mute">
      <button type="button" role="checkbox" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cn('grid size-[18px] place-items-center rounded-[5px] border transition-colors', checked ? 'bg-ink border-ink text-white' : 'bg-card border-line-2 hover:border-faint')}>
        <AnimatePresence>{checked && <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} transition={spring}><Check className="size-3" strokeWidth={3} /></motion.span>}</AnimatePresence>
      </button>
      {label}
    </label>
  );
}

export function ErrorNote({ children }) {
  return (
    <AnimatePresence>
      {children && (
        <motion.p role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-3 rounded-xl border border-pink bg-pink/25 px-3.5 py-2.5 text-[13.5px] font-medium">
          {children}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

/** Pretty-printed JSON with soft colours; TODO values highlighted. */
export function Code({ text, className }) {
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const html = esc(text)
    .replace(/("(?:\\.|[^"\\])*")(\s*:)/g, '<span class="json-key">$1</span>$2')
    .replace(/:\s*("(?:\\.|[^"\\])*")/g, (m, s) => m.replace(s, `<span class="${/^"TODO/.test(s) ? 'json-todo' : 'json-str'}">${s}</span>`))
    .replace(/:\s*(-?\d+(?:\.\d+)?)(?=\s*[,\n}\]])/g, (m, n) => m.replace(n, `<span class="json-num">${n}</span>`));
  return (
    <Scroll horizontal className={cn('rounded-xl bg-[#1d1e24]', className)} viewportClassName="max-h-[inherit]">
      <pre className="p-4 font-mono text-[12.5px] leading-relaxed text-[#e6e6ea] whitespace-pre" dangerouslySetInnerHTML={{ __html: html }} />
    </Scroll>
  );
}

// ------------------------------------------------------------ Page header card with drifting contour lines
export function HeroCard({ className, children }) {
  return (
    <section className={cn('relative isolate overflow-hidden rounded-2xl border border-line bg-card p-6', className)}>
      <Topography color="40,110,190" levels={12}
        fade={{ dir: 'x', stops: [[0.4, 0], [0.85, 1]] }} className="pointer-events-none absolute inset-0 -z-10 size-full" />
      {children}
    </section>
  );
}

// ------------------------------------------------------------ Arrow that loops round on hover
// The arrow slides out to the right and a twin slides in from the left.
// Put it inside an element with the `group` class (Button adds it).
export function ArrowCycle({ className }) {
  const base = 'absolute inset-0 size-4 transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)]';
  return (
    <span className={cn('relative inline-block size-4 overflow-hidden', className)} aria-hidden>
      <ArrowRight className={cn(base, 'group-hover:translate-x-[150%]')} />
      <ArrowRight className={cn(base, '-translate-x-[150%] group-hover:translate-x-0')} />
    </span>
  );
}
