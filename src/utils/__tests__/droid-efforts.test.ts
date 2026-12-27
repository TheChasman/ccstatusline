import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    afterEach,
    beforeEach,
    expect,
    it,
    vi
} from 'vitest';

import {
    getDroidModelEffortLevels,
    getDroidSessionReasoningEffort,
    isDroidTranscript
} from '../droid-efforts';

const help = `Available Models:
  kimi-k3                   Kimi K3
  gemini-3.1-pro-preview    Gemini 3.1 Pro

Model details:
  - Gemini 3.1 Pro: supports reasoning: Yes; supported: [low, medium, high]; default: high
  - Kimi K3: supports reasoning: Yes; supported: [off, low, high, max]; default: low`;

let dir: string;
let cachePath: string;

beforeEach(() => {
    dir = fs.mkdtempSync(join(tmpdir(), 'droid-efforts-'));
    cachePath = join(dir, 'model-efforts.json');
});

afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
});

it('joins by display name and persists provider order without probing again on a hit', () => {
    const probe = vi.fn(() => help);
    const deps = { cachePath, probe };
    const kimi = ['off', 'low', 'high', 'max'];
    expect(getDroidModelEffortLevels('kimi-k3', deps)).toEqual(kimi);
    expect(JSON.parse(fs.readFileSync(cachePath, 'utf8'))).toEqual({
        version: 1,
        entries: { 'kimi-k3': { efforts: kimi, source: 'droid-help' } }
    });
    expect(getDroidModelEffortLevels('kimi-k3', deps)).toEqual(kimi);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(getDroidModelEffortLevels('gemini-3.1-pro-preview', deps)).toEqual(['low', 'medium', 'high']);
});

it.each([
    ['unlisted model', (): string => help],
    ['malformed help', (): string => 'Available Models:\n  missing  Kimi K3\nModel details:\n  - Kimi K3: supported: []'],
    ['probe failure', (): string => { throw new Error('missing CLI'); }]
] as const)('remembers a negative result for %s', (_, run) => {
    const probe = vi.fn(run);
    const deps = { cachePath, probe };
    expect(getDroidModelEffortLevels('missing', deps)).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(cachePath, 'utf8'))).toEqual({
        version: 1,
        entries: { missing: { efforts: null, source: 'droid-help' } }
    });
    expect(getDroidModelEffortLevels('missing', deps)).toBeUndefined();
    expect(probe).toHaveBeenCalledTimes(1);
});

it('recovers from malformed JSON', () => {
    fs.writeFileSync(cachePath, '{');
    expect(getDroidModelEffortLevels('kimi-k3', { cachePath, probe: () => help })).toEqual(['off', 'low', 'high', 'max']);
});

it('keeps valid owner entries while replacing corrupt entries', () => {
    const owner = { efforts: ['low', 'max'], source: 'owner' };
    fs.writeFileSync(cachePath, JSON.stringify({
        version: 1,
        entries: { 'saved': owner, 'broken': null, 'kimi-k3': { efforts: [3], source: 'owner' } }
    }));
    const deps = { cachePath, probe: () => help };
    expect(getDroidModelEffortLevels('kimi-k3', deps)).toEqual(['off', 'low', 'high', 'max']);
    const persisted = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as { entries: Record<string, unknown> };
    expect(persisted.entries.saved).toEqual(owner);
    expect(getDroidModelEffortLevels('saved', deps)).toEqual(['low', 'max']);
});

it.each(['', '.tmp'])('returns undefined when a directory blocks cache I/O at model-efforts.json%s', (suffix) => {
    fs.mkdirSync(cachePath + suffix);
    expect(getDroidModelEffortLevels('kimi-k3', { cachePath, probe: () => help })).toBeUndefined();
});

it('reads only matching Factory session settings and tolerates missing or malformed files', () => {
    const project = join(dir, '.factory', 'sessions', 'project');
    fs.mkdirSync(project, { recursive: true });
    const transcript = join(project, 'session.jsonl');
    const settings = join(project, 'session.settings.json');
    const model = 'kimi-k3.1-pro';
    fs.writeFileSync(transcript, '');
    expect(isDroidTranscript(transcript)).toBe(true);
    expect(getDroidSessionReasoningEffort(transcript, model)).toBeUndefined();
    fs.writeFileSync(settings, '{');
    expect(getDroidSessionReasoningEffort(transcript, model)).toBeUndefined();
    fs.writeFileSync(settings, JSON.stringify({ model, reasoningEffort: 'high' }));
    expect(getDroidSessionReasoningEffort(transcript, model)).toBe('high');
    expect(getDroidSessionReasoningEffort(transcript, 'other')).toBeUndefined();

    const outside = join(dir, '.factory', 'sessions-old');
    fs.mkdirSync(outside);
    fs.copyFileSync(settings, join(outside, 'session.settings.json'));
    const other = join(outside, 'session.jsonl');
    expect(isDroidTranscript(other)).toBe(false);
    expect(getDroidSessionReasoningEffort(other, model)).toBeUndefined();
});
