import { BarChart, PieChart } from 'echarts/charts';
import {
	GridComponent,
	TitleComponent,
	TooltipComponent,
} from 'echarts/components';
import { use } from 'echarts/core';
import { LabelLayout, LegacyGridContainLabel } from 'echarts/features';
import { CanvasRenderer } from 'echarts/renderers';

/**
 * ECharts com apenas o que os gráficos do dashboard usam. Um tipo de série ou
 * componente novo nas opções precisa ser registrado aqui, senão não aparece.
 */
use([
	PieChart,
	BarChart,
	TitleComponent,
	TooltipComponent,
	GridComponent,
	LegacyGridContainLabel,
	LabelLayout,
	CanvasRenderer,
]);

export * from 'echarts/core';
