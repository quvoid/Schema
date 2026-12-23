import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Card, HeroCard, Button, Input, Field, Checkbox } from '../components/ui.jsx';
import { ext } from '../lib/api.js';

const clamp = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Number(v) || d));

export default function Settings() {
  const [s, setS] = useState(null);
  useEffect(() => { ext()?.getSettings().then(setS); }, []);
  if (!s) return null;
  const set = (k) => (e) => setS({ ...s, [k]: e.target ? e.target.value : e });
  const save = async (e) => {
    e.preventDefault();
    await ext().saveSettings({ concurrency: clamp(s.concurrency, 1, 10, 4), delayMs: clamp(s.delayMs, 0, 10000, 0), maxUrls: clamp(s.maxUrls, 1, 5000, 250), respectRobots: !!s.respectRobots, renderJs: !!s.renderJs });
    toast.success('Settings saved');
  };
  return (
    <div className="grid gap-5">
      <HeroCard>
        <h1 className="text-[28px] font-bold">Settings</h1>
        <p className="mt-1 text-mute">For bulk scans. Gentle settings are kinder to the sites you scan.</p>
        <form onSubmit={save} className="mt-6 grid max-w-xl gap-5 sm:grid-cols-2">
          <Field label="Pages at once"><Input type="number" min={1} max={10} value={s.concurrency} onChange={set('concurrency')} /></Field>
          <Field label="Pause between pages (ms)"><Input type="number" min={0} max={10000} step={50} value={s.delayMs} onChange={set('delayMs')} /></Field>
          <Field label="Default page limit"><Input type="number" min={1} max={5000} value={s.maxUrls} onChange={set('maxUrls')} /></Field>
          <div className="self-end pb-2.5"><Checkbox checked={!!s.respectRobots} onChange={set('respectRobots')} label="Respect robots.txt" /></div>
          <div className="sm:col-span-2">
            <Checkbox checked={!!s.renderJs} onChange={set('renderJs')} label="Check JavaScript pages in a browser tab" />
            <p className="mt-1 text-[12px] text-mute">If a page shows no schema, we open it in a minimized window to make sure. Slower, but accurate. Uses your logins on that site.</p>
          </div>
          <div className="sm:col-span-2"><Button variant="primary" type="submit">Save</Button></div>
        </form>
      </HeroCard>
      <Card>
        <h2 className="text-lg font-bold">Privacy</h2>
        <p className="mt-1 text-[13.5px] text-mute">Everything runs on your computer. Nothing is sent to us. <a className="font-semibold text-link underline underline-offset-2" href="privacy.html" target="_blank">Privacy policy</a></p>
      </Card>
    </div>
  );
}
