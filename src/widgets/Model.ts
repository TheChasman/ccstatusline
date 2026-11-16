import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    DynamicColors,
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import {
    getModelMultiplier,
    getMultiplierTrafficLight
} from '../utils/model-multipliers';
import { getTrafficLightColor } from '../utils/traffic-light';

import { formatRawOrLabeledValue } from './shared/raw-or-labeled';

const LABEL = 'Mdl: ';

export class ModelWidget implements Widget {
    getDefaultColor(): string { return 'cyan'; }
    getDescription(): string { return 'Displays the model name, coloured by published cost multiplier when known'; }
    getDisplayName(): string { return 'Model'; }
    getCategory(): string { return 'Core'; }
    getLabelPrefix(): string { return LABEL; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        if (context.isPreview) {
            return formatRawOrLabeledValue(item, this.getLabelPrefix(), 'Claude');
        }

        const model = context.data?.model;
        const modelDisplayName = typeof model === 'string'
            ? model
            : (model?.display_name ?? model?.id);

        if (modelDisplayName) {
            const shortName = modelDisplayName.replace(/\s*\(.*\)$/, '');
            return formatRawOrLabeledValue(item, this.getLabelPrefix(), shortName);
        }
        return null;
    }

    getDynamicColors(
        item: WidgetItem,
        context: RenderContext,
        settings: Settings
    ): DynamicColors | null {
        const model = context.data?.model;
        const modelDisplayName = typeof model === 'string'
            ? model
            : (model?.display_name ?? model?.id);

        if (!modelDisplayName) {
            return null;
        }

        const lowerName = modelDisplayName.toLowerCase();
        const modelId = typeof model === 'string' ? model : model?.id;
        const multiplier = modelId ? getModelMultiplier(modelId) : null;
        let trafficLightLevel: 'green' | 'orange' | 'red';

        if (multiplier !== null) {
            trafficLightLevel = getMultiplierTrafficLight(multiplier);
        } else if (lowerName.includes('haiku') || lowerName.includes('luna')) {
            trafficLightLevel = 'green';
        } else if (lowerName.includes('sonnet') || lowerName.includes('terra')) {
            trafficLightLevel = 'orange';
        } else if (lowerName.includes('opus') || lowerName.includes('sol')) {
            trafficLightLevel = 'red';
        } else {
            return null;
        }

        const color = getTrafficLightColor(trafficLightLevel, settings.colorLevel);

        if (settings.powerline.enabled) {
            return {
                backgroundColor: color,
                color: 'black'
            };
        }

        return { color };
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
