import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { homedir } from 'node:os';
import {
    dirname,
    join,
    normalize,
    sep
} from 'node:path';

import { withCacheLock } from './cache-lock';

export interface DroidEffortDeps {
    cachePath: string;
    probe: () => string;
}

interface Entry {
    efforts: string[] | null;
    source: 'droid-help' | 'owner';
}

interface RawEntry {
    efforts?: unknown;
    source?: unknown;
}

interface Cache {
    version?: unknown;
    entries?: Record<string, RawEntry | null>;
}

function validLevels(value: unknown): value is string[] {
    return Array.isArray(value) && value.length > 0
        && value.every(level => typeof level === 'string' && level.trim().length > 0);
}

function validEntry(entry: RawEntry | null): entry is Entry {
    return !!entry && (entry.source === 'owner' || entry.source === 'droid-help')
        && (entry.efforts === null || validLevels(entry.efforts));
}

function validCache(cache: Cache | null): boolean {
    return cache?.version === 1 && !!cache.entries && typeof cache.entries === 'object'
        && !Array.isArray(cache.entries) && Object.values(cache.entries).every(validEntry);
}

function readEntries(path: string): Map<string, Entry> {
    const entries = new Map<string, Entry>();
    try {
        const cache = JSON.parse(fs.readFileSync(path, 'utf8')) as Cache | null;
        if (cache?.version === 1 && cache.entries && !Array.isArray(cache.entries)) {
            for (const [id, entry] of Object.entries(cache.entries)) {
                if (validEntry(entry)) {
                    entries.set(id, entry);
                }
            }
        }
    } catch (error) {
        if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw error;
        }
    }
    return entries;
}

function preserveMalformedCache(path: string): void {
    try {
        const cache = JSON.parse(fs.readFileSync(path, 'utf8')) as Cache | null;
        if (validCache(cache)) {
            return;
        }
    } catch (error) {
        if (!(error instanceof SyntaxError)) {
            return;
        }
    }
    try {
        fs.copyFileSync(path, `${path}.malformed.bak`);
    } catch {
        // Cache recovery remains best effort.
    }
}

function parseLevels(help: string, modelId: string): string[] | null {
    let section = '';
    let name: string | undefined;
    for (const line of help.split(/\r?\n/)) {
        if (/^\S/.test(line)) {
            section = line.trim();
        } else if (section === 'Available Models:') {
            const model = /^\s+(\S+)\s+(.+)$/.exec(line);
            if (model?.[1] === modelId) {
                name = model[2]?.trim().replace(/\s+\(default\)$/, '');
            }
        } else if (section === 'Model details:' && name) {
            const detail = /^\s+- (.+?): supports reasoning: \w+; supported: \[([^\]]*)\]/.exec(line);
            if (detail?.[2] && detail[1] === name) {
                const levels = detail[2].split(',').map(level => level.trim());
                return validLevels(levels) ? levels : null;
            }
        }
    }
    return null;
}

function probeHelp(): string {
    return execFileSync('droid', ['exec', '--help'], {
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['ignore', 'pipe', 'ignore']
    });
}

export function getDroidModelEffortLevels(modelId: string, deps?: DroidEffortDeps): readonly string[] | undefined {
    let efforts: string[] | null = null;
    try {
        const cachePath = deps?.cachePath ?? join(homedir(), '.config', 'ccstatusline', 'model-efforts.json');
        const cached = readEntries(cachePath).get(modelId);
        if (cached) {
            return cached.efforts ?? undefined;
        }

        fs.mkdirSync(dirname(cachePath), { recursive: true });
        fs.accessSync(dirname(cachePath), fs.constants.W_OK);
        const writeTest = `${cachePath}.${process.pid}.write-test`;
        try {
            if (fs.existsSync(`${cachePath}.tmp`) && !fs.statSync(`${cachePath}.tmp`).isFile()) {
                return undefined;
            }
            fs.writeFileSync(writeTest, '', { flag: 'wx' });
        } catch {
            return undefined;
        } finally {
            try {
                fs.unlinkSync(writeTest);
            } catch {
                // No preflight file remains.
            }
        }

        // The probe can outlast the lock's stale threshold. Recheck before merging.
        try {
            efforts = parseLevels((deps?.probe ?? probeHelp)(), modelId);
        } catch {
            // Remember a failed probe too.
        }

        const discovered = efforts ?? undefined;
        let result: string[] | undefined;
        withCacheLock(cachePath, () => {
            preserveMalformedCache(cachePath);
            const entries = readEntries(cachePath);
            const existing = entries.get(modelId);
            if (existing) {
                result = existing.efforts ?? undefined;
                return;
            }
            entries.set(modelId, { efforts: discovered ?? null, source: 'droid-help' });
            const temp = cachePath + '.tmp';
            try {
                fs.writeFileSync(temp, JSON.stringify({ version: 1, entries: Object.fromEntries(entries) }));
                fs.renameSync(temp, cachePath);
                result = discovered;
            } finally {
                try {
                    fs.unlinkSync(temp);
                } catch {
                    // Already renamed or unavailable.
                }
            }
        });
        return result ?? discovered;
    } catch {
        return efforts ?? undefined;
    }
}

export function isDroidTranscript(transcriptPath: string | undefined): boolean {
    return !!transcriptPath && (sep + normalize(transcriptPath)).includes(sep + '.factory' + sep + 'sessions' + sep);
}

export function getDroidSessionReasoningEffort(
    transcriptPath: string | undefined,
    modelId: string | undefined
): string | undefined {
    if (!modelId || !transcriptPath?.endsWith('.jsonl') || !isDroidTranscript(transcriptPath)) {
        return undefined;
    }
    try {
        const sibling = transcriptPath.replace(/\.jsonl$/, '.settings.json');
        const session = JSON.parse(fs.readFileSync(sibling, 'utf8')) as {
            model?: unknown;
            reasoningEffort?: unknown;
        } | null;
        if (session?.model === modelId && typeof session.reasoningEffort === 'string') {
            return session.reasoningEffort;
        }
    } catch {
        // The session file can be absent or mid-write.
    }
    return undefined;
}
