import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Globe, Crosshair } from 'lucide-react';
import { Card, HeroCard, ArrowCycle, Button, Input, Textarea, Segmented, ErrorNote } from '../components/ui.jsx';
import { ValidationReport } from '../components/Validation.jsx';
import { api, ext } from '../lib/api.js';

export default function Validator({ panel, request }) {
  const [tab, setTab] = useState('url');
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);

  async function run(body) {
    if (!(body.code || body.url)) return;
    setBusy(true); setErr('');
    try { setResult(await api('/api/validate', body)); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!request) return;
    if (request.code != null) { setTab('code'); setCode(request.code); run({ code: request.code }); }
    else if (request.url) { setTab('url'); setUrl(request.url); run({ url: request.url }); }
  }, [request]);

  const thisTab = async () => { const u = await ext()?.tabUrl(); if (u) { setTab('url'); setUrl(u); run({ url: u }); } };

  return (
    <div className="grid gap-5">
      <HeroCard className={panel ? 'p-4' : ''}>
        <h1 className={panel ? 'text-xl font-bold' : 'text-[28px] font-bold'}>Check schema</h1>
        <p className="mt-1 text-mute">Test a page or paste code.</p>
        <form className="mt-5 grid gap-4" onSubmit={(e) => { e.preventDefault(); run(tab === 'code' ? { code } : { url: url.trim() }); }}>
          <Segmented value={tab} onChange={setTab} items={[['url', 'Page URL'], ['code', 'Code']]} className="justify-self-start" />
          {tab === 'url' ? (
            <div className="flex gap-2">
              <div className="flex-1"><Input icon={Globe} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/" inputMode="url" aria-label="URL to check" /></div>
              {ext() && <Button type="button" onClick={thisTab}><Crosshair className="size-4" /> This tab</Button>}
            </div>
          ) : (
            <Textarea value={code} onChange={(e) => setCode(e.target.value)} rows={9} className="font-mono text-[13px]" placeholder='Paste JSON-LD, or HTML with <script type="application/ld+json">' aria-label="Code to check" />
          )}
          <div><Button variant="primary" type="submit" loading={busy}>{busy ? 'Checking…' : <>Run test <ArrowCycle /></>}</Button></div>
        </form>
        <ErrorNote>{err}</ErrorNote>
      </HeroCard>

      {result && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
          <Card className={panel ? 'p-4' : ''}>
            {result.url && <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2"><h2 className="font-bold break-all">{result.url}</h2><span className="text-[12.5px] text-mute">HTTP {result.httpStatus}</span></div>}
            {result.notice && <p className="mb-3 rounded-lg bg-petal/50 px-3 py-2 text-[13px]">{result.notice}</p>}
            <ValidationReport r={result} />
          </Card>
        </motion.div>
      )}
    </div>
  );
}
