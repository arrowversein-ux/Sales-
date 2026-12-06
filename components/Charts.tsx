"use client";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Validated with the dataviz palette checker against the #0f1424 panel (dark mode).
const S1 = "#9887ef", S2 = "#00a888", S3 = "#e76624";
const axis = { stroke: "#8b93ad", fontSize: 11, tickLine: false, axisLine: { stroke: "#232a42" } } as const;
const tip = { contentStyle: { background: "#151b2e", border: "1px solid #232a42", borderRadius: 8, color: "#f4f5fb", fontSize: 12 }, labelStyle: { color: "#c9cee0" }, cursor: { fill: "rgba(139,124,246,0.08)", stroke: "#8b7cf6" } };

type Row = Record<string, string | number>;
const fmt = (period: string) => (v: string) => { const d = new Date(v); return period === "month" ? d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }) : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }); };

export function TrendLines({ data, period, series }: { data: Row[]; period: string; series: { key: string; label: string }[] }) {
  const colors = [S1, S2, S3];
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
        <CartesianGrid stroke="#232a42" vertical={false} />
        <XAxis dataKey="bucket" tickFormatter={fmt(period)} {...axis} minTickGap={24} />
        <YAxis allowDecimals={false} {...axis} />
        <Tooltip {...tip} labelFormatter={(v) => fmt(period)(String(v))} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12, color: "#c9cee0" }} />}
        {series.map((s, i) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={colors[i]} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "#0f1424", strokeWidth: 2 }} />)}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function Bars({ data, xKey, yKey, label }: { data: Row[]; xKey: string; yKey: string; label: string }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 30)}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
        <CartesianGrid stroke="#232a42" horizontal={false} />
        <XAxis type="number" allowDecimals={false} {...axis} />
        <YAxis type="category" dataKey={xKey} width={110} {...axis} />
        <Tooltip {...tip} />
        <Bar dataKey={yKey} name={label} fill={S1} radius={[0, 4, 4, 0]} barSize={14} />
      </BarChart>
    </ResponsiveContainer>
  );
}
