import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type { GitCommandRunner } from '../../types/RenderContext';
import {
    clearGitCache,
    runGit,
    runGitInDir
} from '../git';

describe('injected Git runner cache isolation', () => {
    let directory: string;

    beforeEach(() => {
        clearGitCache();
        directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ccstatusline-injected-git-'));
    });

    afterEach(() => {
        clearGitCache();
        fs.rmSync(directory, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it('runs outside a physical repository and reuses only its own memory cache', () => {
        const first = vi.fn<GitCommandRunner>().mockReturnValue('first\n');
        const second = vi.fn<GitCommandRunner>().mockReturnValue('second\n');
        const context = { data: { cwd: directory }, gitCommandRunner: first };

        expect(runGit('branch --show-current', context)).toBe('first');
        expect(runGit('branch --show-current', context)).toBe('first');
        expect(first).toHaveBeenCalledOnce();
        expect(runGit('branch --show-current', { ...context, gitCommandRunner: second })).toBe('second');
        expect(second).toHaveBeenCalledOnce();
        clearGitCache();
        expect(runGit('branch --show-current', context)).toBe('first');
        expect(first).toHaveBeenCalledTimes(2);
    });

    it('never reads or writes persistent results for an injected runner', () => {
        fs.mkdirSync(path.join(directory, '.git'));
        const readFile = vi.spyOn(fs, 'readFileSync');
        const writeFile = vi.spyOn(fs, 'writeFileSync');
        const runner = vi.fn<GitCommandRunner>().mockReturnValue('branch\n');
        const context = { data: { cwd: directory }, gitCommandRunner: runner };

        expect(runGit('branch --show-current', context)).toBe('branch');
        expect(runGit('branch --show-current', context)).toBe('branch');
        expect(runner).toHaveBeenCalledOnce();
        expect(readFile).not.toHaveBeenCalled();
        expect(writeFile).not.toHaveBeenCalled();
    });

    it('disables optional locks in directory-scoped runner calls', () => {
        const runner = vi.fn<GitCommandRunner>().mockReturnValue(' M file\n');

        expect(runGitInDir('status --porcelain', directory, runner)).toBe(' M file');
        expect(runner).toHaveBeenCalledWith('git status --porcelain', expect.objectContaining({
            cwd: directory,
            windowsHide: true
        }));
        expect(runner.mock.calls[0]?.[1].env?.GIT_OPTIONAL_LOCKS).toBe('0');
    });
});
