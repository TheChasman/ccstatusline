import { renderContextBarAlertEditor } from '../tui/components/ContextBarAlertEditor';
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
import {
    makeBrailleContextBar,
    resolveBrailleAlertLevels,
    resolveBrailleBarWidth
} from '../utils/braille-context-bar';
import { getColorAnsiCode } from '../utils/colors';
import { getContextWindowMetrics } from '../utils/context-window';
import { formatTokens } from '../utils/format-tokens';
import {
    getContextConfig,
    getModelContextIdentifier
} from '../utils/model-context';
import {
    formatPercent,
    resolveNumberFormat
} from '../utils/number-format';
import { getTrafficLightColor } from '../utils/traffic-light';

import { makeLineProgressBar } from './shared/progress-bar';
import { formatRawOrLabeledValue } from './shared/raw-or-labeled';
import { makeSliderBar } from './shared/usage-display';

const LABEL = 'Context: ';
const BRAILLE_LABEL = 'Ctxt: ';

type DisplayMode = 'progress' | 'progress-short' | 'rail-only' | 'slider' | 'slider-only' | 'line';

function getDisplayMode(item: WidgetItem): DisplayMode {
    const mode = item.metadata?.display;
    if (mode === 'progress' || mode === 'rail-only' || mode === 'slider' || mode === 'slider-only' || mode === 'line') {
        return mode;
    }
    return 'progress-short';
}

function isBarSliderMode(mode: DisplayMode): boolean {
    return mode === 'slider' || mode === 'slider-only';
}

// The modes drawn with the coloured Braille rail
function isBrailleMode(mode: DisplayMode): boolean {
    return mode === 'progress' || mode === 'progress-short' || mode === 'rail-only';
}

function useAsciiRail(): boolean {
    const locale = [process.env.LC_ALL, process.env.LC_CTYPE, process.env.LANG].find(value => value && value.length > 0);
    return !locale || !/utf-?8/i.test(locale);
}

function renderBrailleRail(
    used: number,
    total: number,
    width: number,
    item: WidgetItem,
    settings: Settings
): string {
    if (width === 0)
        return '';

    const ascii = useAsciiRail();
    const rawBar = makeBrailleContextBar(used, total, width, ascii);
    if (settings.colorLevel === 0)
        return rawBar;

    const cells = rawBar.slice(1, -1);
    const track = ascii ? '-' : '⣀';
    const firstTrack = cells.indexOf(track);
    const filledEnd = firstTrack === -1 ? cells.length : firstTrack;
    const fill = cells.slice(0, filledEnd);
    const empty = cells.slice(filledEnd);
    const { warning, critical } = resolveBrailleAlertLevels(item.metadata);
    // Resolve halfway cases towards the lower cell (50% of 25 cells = 12.5).
    const nearestCell = (percent: number) => Math.ceil(cells.length * percent / 100 - 0.5);
    const warningCell = nearestCell(warning);
    const criticalCell = nearestCell(critical);
    const colorLevel = getColorLevelString(settings.colorLevel);
    const colouredFill = (
        text: string,
        level: 'Low' | 'Medium' | 'High',
        defaultColor: 'green' | 'orange' | 'red'
    ): string => {
        if (!text)
            return '';
        const configuredColor = item.metadata?.[`braille${level}Color`];
        const defaultCode = getColorAnsiCode(getTrafficLightColor(defaultColor, settings.colorLevel), colorLevel);
        const code = getColorAnsiCode(configuredColor, colorLevel) || defaultCode;
        return `${code}${text}`;
    };
    const green = colouredFill(fill.slice(0, warningCell), 'Low', 'green');
    const amber = colouredFill(fill.slice(warningCell, criticalCell), 'Medium', 'orange');
    const red = colouredFill(fill.slice(criticalCell), 'High', 'red');
    const delimiterCode = getColorAnsiCode('ansi256:244', colorLevel);
    const trackCode = getColorAnsiCode('ansi256:238', colorLevel);

    return `${delimiterCode}${rawBar[0]}${green}${amber}${red}${empty ? `${trackCode}${empty}` : ''}${delimiterCode}${rawBar[rawBar.length - 1]}\x1b[0m`;
}

export class ContextBarWidget implements Widget {
    getDefaultColor(): string { return 'blue'; }
    getDescription(): string { return 'Shows context usage as a progress bar'; }
    getDisplayName(): string { return 'Context Bar'; }
    getCategory(): string { return 'Context'; }
    getLabelPrefix(item: WidgetItem): string {
        return isBrailleMode(getDisplayMode(item)) ? BRAILLE_LABEL : LABEL;
    }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        const mode = getDisplayMode(item);
        const modifiers: string[] = [];

        if (mode === 'progress-short') {
            modifiers.push('medium bar');
        } else if (mode === 'rail-only') {
            modifiers.push('rail only');
        } else if (mode === 'slider') {
            modifiers.push('short bar');
        } else if (mode === 'slider-only') {
            modifiers.push('short bar only');
        } else if (mode === 'line') {
            modifiers.push('line bar');
        }

        return {
            displayText: this.getDisplayName(),
            modifierText: modifiers.length > 0 ? `(${modifiers.join(', ')})` : undefined
        };
    }

    handleEditorAction(action: string, item: WidgetItem): WidgetItem | null {
        if (action !== 'toggle-progress') {
            return null;
        }

        const currentMode = getDisplayMode(item);
        const nextMode: DisplayMode = currentMode === 'progress-short'
            ? 'progress'
            : currentMode === 'progress'
                ? 'rail-only'
                : currentMode === 'rail-only'
                    ? 'slider'
                    : currentMode === 'slider'
                        ? 'slider-only'
                        : currentMode === 'slider-only'
                            ? 'line'
                            : 'progress-short';

        return {
            ...item,
            metadata: {
                ...(item.metadata ?? {}),
                display: nextMode
            }
        };
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        const displayMode = getDisplayMode(item);
        const tokenFormat = resolveNumberFormat('token', item, settings);
        const percentFormat = resolveNumberFormat('percent', item, settings);

        if (context.isPreview) {
            const usedDisplay = formatTokens(50000, tokenFormat, 0);
            const totalDisplay = formatTokens(200000, tokenFormat, 0);
            const percentDisplay = formatPercent(25, percentFormat, 0);
            if (isBarSliderMode(displayMode)) {
                const slider = makeSliderBar(25);
                const sliderDisplay = displayMode === 'slider' ? `${slider} ${usedDisplay}/${totalDisplay} (${percentDisplay})` : slider;
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), sliderDisplay);
            }
            if (displayMode === 'line') {
                const lineDisplay = `${makeLineProgressBar(25)} ${usedDisplay}/${totalDisplay} (${percentDisplay})`;
                return formatRawOrLabeledValue(item, this.getLabelPrefix(item), lineDisplay);
            }
            const barWidth = context.contextBarWidths?.[item.id] ?? context.contextBarWidth ?? resolveBrailleBarWidth(item.metadata);
            const rail = renderBrailleRail(50000, 200000, barWidth, item, settings);
            if (displayMode === 'rail-only')
                return rail ? formatRawOrLabeledValue(item, this.getLabelPrefix(item), rail) : null;
            const previewDisplay = `${rail ? `${rail} ` : ''}${usedDisplay}/${totalDisplay} (${percentDisplay})`;
            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), previewDisplay);
        }

        const contextWindowMetrics = getContextWindowMetrics(context.data);

        const modelIdentifier = getModelContextIdentifier(context.data?.model);
        const total = getContextConfig(modelIdentifier, contextWindowMetrics.windowSize).maxTokens;
        let used = contextWindowMetrics.contextLengthTokens;

        if (used === null && context.tokenMetrics) {
            used = context.tokenMetrics.contextLength;
        }

        if (used === null || total <= 0) {
            if (!isBrailleMode(displayMode))
                return null;
            const barWidth = context.contextBarWidths?.[item.id] ?? context.contextBarWidth ?? resolveBrailleBarWidth(item.metadata);
            const rail = renderBrailleRail(0, 0, barWidth, item, settings);
            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), rail);
        }

        const percent = (used / total) * 100;
        const clampedPercent = Math.max(0, Math.min(100, percent));
        const usedDisplay = formatTokens(used, tokenFormat, 0);
        const totalDisplay = formatTokens(total, tokenFormat, 0);
        const percentDisplay = formatPercent(clampedPercent, percentFormat, 0);

        if (isBarSliderMode(displayMode)) {
            const slider = makeSliderBar(clampedPercent);
            const sliderDisplay = displayMode === 'slider' ? `${slider} ${usedDisplay}/${totalDisplay} (${percentDisplay})` : slider;
            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), sliderDisplay);
        }

        if (displayMode === 'line') {
            const lineDisplay = `${makeLineProgressBar(clampedPercent)} ${usedDisplay}/${totalDisplay} (${percentDisplay})`;
            return formatRawOrLabeledValue(item, this.getLabelPrefix(item), lineDisplay);
        }

        const barWidth = context.contextBarWidths?.[item.id] ?? context.contextBarWidth ?? resolveBrailleBarWidth(item.metadata);
        const rail = renderBrailleRail(used, total, barWidth, item, settings);
        if (displayMode === 'rail-only')
            return rail ? formatRawOrLabeledValue(item, this.getLabelPrefix(item), rail) : null;
        const display = `${rail ? `${rail} ` : ''}${usedDisplay}/${totalDisplay} (${percentDisplay})`;

        return formatRawOrLabeledValue(item, this.getLabelPrefix(item), display);
    }

    getCustomKeybinds(): CustomKeybind[] {
        return [
            { key: 'p', label: '(p)rogress toggle', action: 'toggle-progress' },
            { key: 'l', label: 'alert (l)evels', action: 'edit-alert-levels' }
        ];
    }

    renderEditor(props: WidgetEditorProps) {
        return props.action === 'edit-alert-levels' ? renderContextBarAlertEditor(props) : null;
    }

    getDynamicColors(
        item: WidgetItem,
        context: RenderContext,
        settings: Settings
    ): DynamicColors | null {
        if (!isBarSliderMode(getDisplayMode(item))) {
            return null;
        }
        if (context.isPreview) {
            return null;
        }

        const contextWindowMetrics = getContextWindowMetrics(context.data);
        const modelIdentifier = getModelContextIdentifier(context.data?.model);
        const total = getContextConfig(modelIdentifier, contextWindowMetrics.windowSize).maxTokens;
        let used = contextWindowMetrics.contextLengthTokens;

        if (used === null && context.tokenMetrics) {
            used = context.tokenMetrics.contextLength;
        }

        if (used === null || total <= 0) {
            return null;
        }

        const percent = Math.max(0, Math.min(100, (used / total) * 100));

        if (percent >= 70) {
            const red = getTrafficLightColor('red', settings.colorLevel);
            return { backgroundColor: red, color: 'white' };
        }

        if (percent >= 60) {
            return { color: getTrafficLightColor('red', settings.colorLevel) };
        }

        if (percent >= 50) {
            return { color: getTrafficLightColor('orange', settings.colorLevel) };
        }

        return null;
    }

    supportsRawValue(): boolean { return true; }
    preservesRenderedColors(item: WidgetItem): boolean { return isBrailleMode(getDisplayMode(item)); }
    supportsColors(item: WidgetItem): boolean { return true; }
    supportsNumberFormat(): boolean { return true; }
}
