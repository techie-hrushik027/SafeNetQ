import { memo, useId } from "react";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import type { MetricData } from "../types/dashboard";

export const MetricCard = memo(({ label, value, unit, history }: MetricData) => {
  // Safe fallback if history is undefined during the first render tick
  const safeHistory = history && history.length > 0 ? history : [{ val: 0 }];
  const gradientId = `metric-fill-${useId().replace(/:/g, "")}`;

  return (
    <div className="metric-card bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col justify-between h-32">
      <div className="flex justify-between items-start">
        <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">{label}</span>
        <span className="text-gray-400 font-medium">{unit}</span>
      </div>

      <div className="flex items-end justify-between mt-2">
        <span className="metric-value text-3xl font-black text-gray-800">{value}</span>

        {/* Mini Sparkline Graph */}
        <div className="h-10 w-20">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={safeHistory}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#14b8a6" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="#14b8a6" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey="val"
                stroke="#14b8a6"
                strokeWidth={2}
                fill={`url(#${gradientId})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
});
