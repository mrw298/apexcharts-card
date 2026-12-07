// pie / donut / radialBar.
import type { EChart } from './chart';

/* eslint-disable @typescript-eslint/no-explicit-any */

export function polarOption(a: EChart): any {
  const cfg = a.w.config;
  const values: number[] = cfg.series || [];
  const labels: string[] = cfg.labels || [];
  const colors: any[] = cfg.colors || [];
  return {
    animation: false,
    series: [
      {
        id: 'polar',
        type: 'pie',
        radius: cfg.chart?.type === 'donut' ? ['45%', '70%'] : '70%',
        data: values.map((v, i) => ({
          name: labels[i] ?? String(i),
          value: v,
          itemStyle: { color: typeof colors[i] === 'string' ? a.color(colors[i]) : undefined },
        })),
      },
    ],
  };
}
