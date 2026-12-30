import { useId } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { formatIstChartTimestamp, formatIstTime, formatIstTimestamp } from '../utils/date';

export interface TelemetryChartPoint {
  timestamp: string;
  value: number;
}

interface ChartThreshold {
  value: number;
  label: string;
  color: string;
}

interface TelemetryChartProps {
  title: string;
  unit: string;
  data: TelemetryChartPoint[];
  color: string;
  lastTelemetryAt: number | null;
  deviceOnline: boolean | null;
  faultStatus: string;
  detectorState: string;
  thresholds?: ChartThreshold[];
  summary?: string;
  summaryColor?: string;
}

export function TelemetryChart({
  title,
  unit,
  data,
  color,
  lastTelemetryAt,
  deviceOnline,
  faultStatus,
  detectorState,
  thresholds = [],
  summary,
  summaryColor
}: TelemetryChartProps) {
  const gradientId = `telemetry-fill-${useId().replace(/:/g, '')}`;
  const deviceStatus = deviceOnline === null ? 'Checking' : deviceOnline ? 'Online' : 'Offline';

  return (
    <section className="telemetry-chart glass-card rounded-xl border p-5 shadow-sm">
      <header className="telemetry-chart__header">
        <div>
          <h2>{title}</h2>
          <p>Live telemetry trend</p>
        </div>
        <div className="telemetry-chart__header-meta">
          {summary && <strong style={summaryColor ? { color: summaryColor } : undefined}>{summary}</strong>}
          {deviceOnline === false && (
            <span className="telemetry-chart__last-updated">
              Last updated: {lastTelemetryAt === null ? '--:--:-- IST' : formatIstTimestamp(lastTelemetryAt)}
            </span>
          )}
        </div>
      </header>
      <div className="telemetry-chart__plot">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 18, bottom: 4, left: 8 }}>
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.28} />
                <stop offset="95%" stopColor={color} stopOpacity={0.015} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(148, 163, 184, 0.19)" strokeDasharray="4 5" vertical={false} />
            <XAxis
              dataKey="timestamp"
              tickFormatter={formatIstTime}
              interval="preserveStartEnd"
              minTickGap={48}
              tick={{ fill: '#8fa2ba', fontSize: 10, fontFamily: 'ui-monospace, monospace' }}
              tickLine={{ stroke: 'rgba(148, 163, 184, 0.28)' }}
              axisLine={{ stroke: 'rgba(148, 163, 184, 0.3)' }}
              height={32}
            />
            <YAxis
              domain={['auto', 'auto']}
              width={58}
              tick={{ fill: '#8fa2ba', fontSize: 10, fontFamily: 'ui-monospace, monospace' }}
              tickLine={false}
              axisLine={false}
              label={{
                value: `${title} (${unit})`,
                angle: -90,
                position: 'insideLeft',
                fill: '#a8b8cb',
                fontSize: 10,
                offset: 4
              }}
            />
            <Tooltip
              cursor={{ stroke: 'rgba(148, 163, 184, 0.4)', strokeDasharray: '3 4' }}
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload as TelemetryChartPoint | undefined;
                if (!active || !point) return null;
                return (
                  <div className="telemetry-chart__tooltip">
                    <strong>{formatIstChartTimestamp(point.timestamp)}</strong>
                    <span>{title}: {String(point.value)} {unit}</span>
                    <span>Device: {deviceStatus}</span>
                    <span>Fault: {faultStatus.replaceAll('_', ' ')}</span>
                    <span>Detector: {detectorState}</span>
                  </div>
                );
              }}
            />
            {thresholds.map(threshold => (
              <ReferenceLine
                key={`${threshold.label}-${threshold.value}`}
                y={threshold.value}
                stroke={threshold.color}
                strokeDasharray="5 5"
                ifOverflow="extendDomain"
                label={{ value: threshold.label, fill: threshold.color, fontSize: 10, position: 'insideTopRight' }}
              />
            ))}
            <Area
              type="monotone"
              dataKey="value"
              stroke={color}
              strokeWidth={2.5}
              fill={`url(#${gradientId})`}
              activeDot={{ r: 4, stroke: '#e2e8f0', strokeWidth: 1.5, fill: color }}
              isAnimationActive={false}
              connectNulls={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
