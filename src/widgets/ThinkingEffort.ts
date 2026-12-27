import React from 'react';

import { getColorLevelString } from '../types/ColorLevel';
import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    CustomKeybind,
    DynamicColors,
    Widget,
    WidgetEditorDisplay,
    WidgetEditorProps,
    WidgetItem
} from '../types/Widget';
import { loadClaudeSettingsSync } from '../utils/claude-settings';
import {
    getDroidModelEffortLevels,
    getDroidSessionReasoningEffort,
    isDroidTranscript
} from '../utils/droid-efforts';
import {
    getTranscriptThinkingEffort,
    normalizeThinkingEffort,
    type ResolvedThinkingEffort,
    type TranscriptThinkingEffort
} from '../utils/jsonl';
import { KNOWN_THINKING_EFFORTS } from '../utils/jsonl-metadata';
import {
    getCostColors,
    type CostTier
} from '../utils/traffic-light';

import { makeModifierText } from './shared/editor-display';
import {
    EDIT_LEVEL_COLORS_ACTION,
    EffortColorsEditor
} from './shared/effort-colors-editor';
import {
    THINKING_EFFORT_DEFAULT_COLOR,
    THINKING_EFFORT_LABEL,
    cycleBracketStyle,
    formatThinkingEffort,
    getBracketStyle,
    isLevelColorsEnabled,
    type EffortDisplay
} from './shared/effort-style';

const CYCLE_BRACKETS_ACTION = 'cycle-brackets';

export type ThinkingEffortLevel = TranscriptThinkingEffort;

function resolveThinkingEffortFromStatusJson(context: RenderContext): ResolvedThinkingEffort | null | undefined {
    const effort = context.data?.effort;
    if (effort && 'level' in effort) {
        return typeof effort.level === 'string' ? normalizeThinkingEffort(effort.level) : null;
    }

    const model = context.data?.model;
    if (typeof context.data?.thinking_effort === 'string') {
        return normalizeThinkingEffort(context.data.thinking_effort);
    }
    return model && typeof model !== 'string'
        ? normalizeThinkingEffort(model.reasoning_effort)
        : undefined;
}

function resolveThinkingEffortFromSettings(): ResolvedThinkingEffort | undefined {
    try {
        const settings = loadClaudeSettingsSync({ logErrors: false });
        return normalizeThinkingEffort(settings.effortLevel);
    } catch {
        // Settings unavailable, return undefined
    }

    return undefined;
}

function getModelId(context: RenderContext): string | undefined {
    const model = context.data?.model;
    return typeof model === 'string' ? model : model?.id;
}

function resolveThinkingEffort(context: RenderContext): ResolvedThinkingEffort | null {
    const statusEffort = resolveThinkingEffortFromStatusJson(context);
    if (statusEffort !== undefined) {
        return statusEffort;
    }

    const transcriptPath = context.data?.transcript_path;
    const sessionEffort = normalizeThinkingEffort(getDroidSessionReasoningEffort(transcriptPath, getModelId(context)));
    if (sessionEffort) {
        return sessionEffort;
    }

    const transcriptEffort = context.transcriptThinkingEffort === undefined
        ? getTranscriptThinkingEffort(transcriptPath)
        : context.transcriptThinkingEffort ?? undefined;

    return transcriptEffort
        ?? (isDroidTranscript(transcriptPath) ? null : resolveThinkingEffortFromSettings())
        ?? null;
}

const EFFORT_RAMPS: Record<number, readonly CostTier[]> = {
    1: ['red'],
    2: ['green', 'red'],
    3: ['green', 'orange', 'red'],
    4: ['green', 'purple', 'orange', 'red'],
    5: ['green', 'purple', 'orange', 'red', 'burner'],
    6: ['paleBlue', 'green', 'purple', 'orange', 'red', 'burner']
};

const EFFORT_ABBREVIATIONS: Readonly<Record<string, string | undefined>> = {
    off: 'OFF',
    none: 'NONE',
    minimal: 'MIN',
    low: 'L',
    medium: 'M',
    high: 'H',
    xhigh: 'XH',
    max: 'MAX',
    auto: 'A'
};

const LEVEL_COLORED_EFFORTS: ReadonlySet<string> = new Set(KNOWN_THINKING_EFFORTS);

function toEffortDisplay(resolved: ResolvedThinkingEffort | null): EffortDisplay {
    if (!resolved) {
        return { text: 'D', level: null };
    }
    if (!resolved.known) {
        return { text: `${resolved.value}?`, level: null };
    }
    // Auto is a known effort but has no level color of its own
    const level = LEVEL_COLORED_EFFORTS.has(resolved.value)
        ? resolved.value as TranscriptThinkingEffort
        : null;
    return { text: EFFORT_ABBREVIATIONS[resolved.value] ?? resolved.value, level };
}

function isAutoModel(context: RenderContext): boolean {
    const model = context.data?.model;
    const modelDisplayName = typeof model === 'string'
        ? model
        : (model?.display_name ?? model?.id);

    return modelDisplayName?.trim().toLowerCase() === 'auto model';
}

export class ThinkingEffortWidget implements Widget {
    getDefaultColor(): string { return THINKING_EFFORT_DEFAULT_COLOR; }
    getDescription(): string { return 'Displays the current thinking effort level abbreviated as OFF, NONE, MIN, L, M, H, XH, MAX or A (off, none, minimal, low, medium, high, xhigh, max, auto), or D when no effort is set.\nClaude Code reports Ultracode as xhigh in status line data; Ultracode is not exposed as a separate effort level.\nUnknown levels are shown with a trailing "?" (e.g. "super-max?").\nMay be incorrect when multiple Claude Code sessions are running due to current Claude Code limitations.'; }
    getDisplayName(): string { return 'Thinking Effort'; }
    getCategory(): string { return 'Core'; }
    getLabelPrefix(): string { return THINKING_EFFORT_LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const modifiers: string[] = [];
        const brackets = getBracketStyle(item);
        if (brackets) {
            modifiers.push(`brackets ${brackets}`);
        }
        if (isLevelColorsEnabled(item)) {
            modifiers.push('level colors');
        }

        return { displayText: this.getDisplayName(), modifierText: makeModifierText(modifiers) };
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        let effort: EffortDisplay;
        if (context.isPreview) {
            effort = { text: 'H', level: 'high' };
        } else if (isAutoModel(context)) {
            effort = { text: '-', level: null };
        } else {
            effort = toEffortDisplay(resolveThinkingEffort(context));
        }

        return formatThinkingEffort(item, effort, {
            colorLevel: getColorLevelString(settings.colorLevel),
            colorsDisabled: settings.colorLevel === 0
        });
    }

    getDynamicColors(
        item: WidgetItem,
        context: RenderContext,
        settings: Settings
    ): DynamicColors | null {
        // Level colors replace the traffic-light colors once the user turns them on
        if (isLevelColorsEnabled(item)) {
            return null;
        }

        if (isAutoModel(context)) {
            return { color: 'brightBlack' };
        }

        const resolved = resolveThinkingEffort(context);
        if (!resolved?.known) {
            return null;
        }

        const tiers: Record<string, CostTier> = {
            off: 'neutral',
            none: 'neutral',
            auto: 'neutral',
            minimal: 'paleBlue',
            low: 'green',
            medium: 'purple',
            high: 'orange',
            xhigh: 'red',
            max: 'burner'
        };
        const modelId = getModelId(context);
        let tier = tiers[resolved.value];
        if (tier !== 'neutral' && modelId && isDroidTranscript(context.data?.transcript_path)) {
            const active = getDroidModelEffortLevels(modelId)?.filter(level => tiers[level] !== 'neutral');
            if (active) {
                tier = EFFORT_RAMPS[active.length]?.[active.indexOf(resolved.value)] ?? tier;
            }
        }
        return tier ? getCostColors(tier, settings.colorLevel) : null;
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [
            { key: 'b', label: '(b)rackets', action: CYCLE_BRACKETS_ACTION },
            { key: 'l', label: '(l)evel colors', action: EDIT_LEVEL_COLORS_ACTION }
        ];
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        return action === CYCLE_BRACKETS_ACTION ? cycleBracketStyle(item) : null;
    }

    renderEditor(props: WidgetEditorProps): React.ReactElement {
        return React.createElement(EffortColorsEditor, props);
    }

    // Level colors paint only the level, so the renderer colors the label and
    // the rest around it with the theme or widget color
    colorsOnlyItsRuns(item: WidgetItem): boolean {
        return isLevelColorsEnabled(item);
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
