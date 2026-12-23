import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanDetails, detailsErrors, webUrl, EMPTY_DETAILS } from '../ui/src/lib/details.js';
import { generateSchema } from '../lib/generate.js';
import { extractPage } from '../lib/extract.js';

const page = (byline) => Object.assign(extractPage('<html><title>T</title><h1>Hello there</h1></html>', 'https://x.com/blog/a'), { byline });
const gen = (d, byline = null, type = 'blog_post') => { const g = generateSchema({ url: 'https://x.com/blog/a', pageType: type, required: ['BlogPosting'], recommended: [] }, page(byline), { name: 'X', logo: 'https://x.com/old.png' }, { details: cleanDetails({ ...EMPTY_DETAILS, ...d }) }); const n = g.graph['@graph']; return { post: n.find((x) => x['@type'] === 'BlogPosting'), org: n.find((x) => x['@type'] === 'Organization'), todos: g.todos }; };
const found = { type: 'Person', name: 'Old Name', url: '' };

test('author and organization are added to every page, replacing what was found', () => {
  const d = { authorName: ' Asha Rao ', authorUrl: 'x.com/authors/asha', orgName: 'X Insurance Ltd', orgUrl: 'https://x.com/', orgLogo: 'https://x.com/logo.png' };
  for (const b of [null, found]) {
    const { post, org, todos } = gen(d, b);
    assert.deepEqual(post.author, { '@type': 'Person', name: 'Asha Rao', url: 'https://x.com/authors/asha' });
    assert.equal(org.name, 'X Insurance Ltd'); assert.equal(org.logo.url, 'https://x.com/logo.png');
    assert.equal(post.publisher['@id'], org['@id']);
    assert.ok(!todos.some((t) => t.startsWith('author')));
  }
});

test('"keep" only fills in pages without an author; company author reuses the organization', () => {
  assert.equal(gen({ authorName: 'Asha Rao', keepAuthors: true }, found).post.author.name, 'Old Name');
  assert.equal(gen({ authorName: 'Asha Rao', keepAuthors: true }).post.author.name, 'Asha Rao');
  const { post, org } = gen({ authorType: 'Organization', authorName: 'X Ltd', orgName: 'X Ltd' });
  assert.deepEqual(post.author, { '@id': org['@id'] });
});

test('empty panel changes nothing; bad web addresses are reported and left out', () => {
  assert.equal(gen({}, found).post.author.name, 'Old Name');
  assert.equal(gen({}).org.logo.url, 'https://x.com/old.png');
  for (const v of ['javascript:alert(1)', 'not a url', 'asha', 'mailto:a@b.com']) assert.equal(webUrl(v), null, v);
  const bad = { ...EMPTY_DETAILS, authorName: 'A', authorUrl: 'javascript:alert(1)' };
  assert.ok(detailsErrors(bad).authorUrl); assert.equal(cleanDetails(bad).author.url, '');
});
