import { useCallback, useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import {
	CartesianGrid,
	Line,
	LineChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import {
	aggregateNetWorthByMonth,
	computeMonthOverMonth,
	computeTotalsFromLatest,
	filterByTimeframe,
	type MonthValuePoint,
} from "../lib/analytics";
import { getPositions, getSnapshots, toErrorMessage } from "../lib/db";
import type { PeriodMonth, Position, Snapshot, Timeframe } from "../lib/types";

dayjs.extend(customParseFormat);

const TIMEFRAMES: Timeframe[] = ["3m", "6m", "1y", "3y", "all"];
const TIMEFRAME_LABELS: Record<Timeframe, string> = { "3m": "3M", "6m": "6M", "1y": "1Y", "3y": "3Y", "all": "All" };

const formatNumber = (n: number): string =>
	new Intl.NumberFormat(undefined, {
		maximumFractionDigits: n % 1 === 0 ? 0 : 2,
		minimumFractionDigits: 0,
	}).format(n);

const formatMonthLabel = (m: PeriodMonth): string => {
	const parsed = dayjs(m, "YYYY-MM", true);
	if (!parsed.isValid()) return m;
	return parsed.format("MMM YYYY");
};

const buildNetWorthSeries = (positions: Position[], snapshots: Snapshot[]): MonthValuePoint[] => {
	const byMonth = aggregateNetWorthByMonth(positions, snapshots);
	return Object.entries(byMonth)
		.sort((a, b) => (a[0] < b[0] ? -1 : 1))
		.map(([month, value]) => ({ month, value }));
};

export const Dashboard = () => {
	const [loading, setLoading] = useState(true);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [positions, setPositions] = useState<Position[]>([]);
	const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
	const [timeframe, setTimeframe] = useState<Timeframe>("1y");

	const refresh = useCallback(async () => {
		setLoading(true);
		setLoadError(null);
		try {
			const [pos, snaps] = await Promise.all([getPositions(), getSnapshots()]);
			setPositions(pos);
			setSnapshots(snaps);
		} catch (e) {
			setLoadError(toErrorMessage(e));
			setPositions([]);
			setSnapshots([]);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	const fullSeries = useMemo(() => buildNetWorthSeries(positions, snapshots), [positions, snapshots]);
	const totals = useMemo(() => computeTotalsFromLatest(positions, snapshots), [positions, snapshots]);

	const momSeries = useMemo(() => computeMonthOverMonth(fullSeries), [fullSeries]);
	const latestMom = momSeries.length > 0 ? momSeries[momSeries.length - 1] : null;
	const momChange = latestMom?.change ?? null;
	const momRatio = latestMom?.changeRatio ?? null;

	const chartData = useMemo(
		() =>
			filterByTimeframe(fullSeries, timeframe).map((pt) => ({
				label: formatMonthLabel(pt.month),
				netWorth: pt.value,
			})),
		[fullSeries, timeframe],
	);

	const hasPositions = positions.length > 0;
	const hasSnapshots = snapshots.length > 0;

	return (
		<div className="p-8 lg:p-10">
			<div className="mx-auto max-w-5xl">
				<p className="text-sm font-medium uppercase tracking-[0.2em] text-emerald-400">Overview</p>
				<h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">Dashboard</h1>
				<p className="mt-3 max-w-2xl text-zinc-400">
					Net worth from your local positions and monthly snapshots.
				</p>

				{loading && (
					<div className="mt-10 space-y-6">
						<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
							{[0, 1, 2, 3].map((i) => (
								<div key={i} className="h-28 animate-pulse rounded-2xl border border-white/10 bg-white/5" />
							))}
						</div>
						<div className="h-[320px] animate-pulse rounded-2xl border border-white/10 bg-white/5" />
					</div>
				)}

				{!loading && loadError && (
					<div className="mt-10 rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-red-200">
						<p className="font-medium">Could not load data</p>
						<p className="mt-2 text-sm text-red-200/80">{loadError}</p>
					</div>
				)}

				{!loading && !loadError && !hasPositions && (
					<div className="mt-10 rounded-2xl border border-white/10 bg-white/3 p-10 text-center">
						<p className="text-lg font-medium text-zinc-200">No positions yet</p>
						<p className="mt-2 text-sm text-zinc-400">
							Add positions in the Positions page, then record monthly snapshots.
						</p>
					</div>
				)}

				{!loading && !loadError && hasPositions && !hasSnapshots && (
					<div className="mt-10 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-6">
						<p className="font-medium text-amber-100">No snapshot history yet</p>
						<p className="mt-2 text-sm text-amber-100/70">
							Go to Monthly Update and record your first month to start seeing data here.
						</p>
					</div>
				)}

				{!loading && !loadError && hasPositions && hasSnapshots && (
					<>
						<div className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
							<div className="rounded-2xl border border-white/10 bg-linear-to-br from-emerald-500/10 to-transparent p-5 shadow-lg shadow-black/20">
								<p className="text-xs font-medium uppercase tracking-wider text-emerald-400/90">Total assets</p>
								<p className="mt-3 text-2xl font-semibold tabular-nums text-white">
									{formatNumber(totals.totalAssets)}
								</p>
							</div>
							<div className="rounded-2xl border border-white/10 bg-linear-to-br from-rose-500/10 to-transparent p-5 shadow-lg shadow-black/20">
								<p className="text-xs font-medium uppercase tracking-wider text-rose-300/90">Total liabilities</p>
								<p className="mt-3 text-2xl font-semibold tabular-nums text-white">
									{formatNumber(totals.totalLiabilities)}
								</p>
							</div>
							<div className="rounded-2xl border border-white/10 bg-linear-to-br from-sky-500/10 to-transparent p-5 shadow-lg shadow-black/20">
								<p className="text-xs font-medium uppercase tracking-wider text-sky-300/90">Net worth</p>
								<p className="mt-3 text-2xl font-semibold tabular-nums text-white">
									{formatNumber(totals.netWorth)}
								</p>
							</div>
							<div className="rounded-2xl border border-white/10 bg-linear-to-br from-violet-500/10 to-transparent p-5 shadow-lg shadow-black/20">
								<p className="text-xs font-medium uppercase tracking-wider text-violet-300/90">Month over month</p>
								{momChange === null ? (
									<p className="mt-3 text-2xl font-semibold text-zinc-500">—</p>
								) : (
									<>
										<p className={
											"mt-3 text-2xl font-semibold tabular-nums " +
											(momChange >= 0 ? "text-emerald-300" : "text-rose-300")
										}>
											{momChange >= 0 ? "+" : ""}{formatNumber(momChange)}
										</p>
										{momRatio !== null && (
											<p className="mt-1 text-sm tabular-nums text-zinc-400">
												{momRatio >= 0 ? "+" : ""}{(momRatio * 100).toFixed(1)}% vs prior month
											</p>
										)}
									</>
								)}
							</div>
						</div>

						<div className="mt-10 rounded-2xl border border-white/10 bg-white/3 p-6 shadow-lg shadow-black/10">
							<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
								<div>
									<h2 className="text-sm font-semibold text-zinc-200">Net worth over time</h2>
									<p className="mt-1 text-xs text-zinc-500">Monthly aggregate from snapshots</p>
								</div>
								<div className="inline-flex rounded-xl border border-white/10 bg-black/20 p-1">
									{TIMEFRAMES.map((tf) => (
										<button
											key={tf}
											type="button"
											onClick={() => setTimeframe(tf)}
											className={
												timeframe === tf
													? "rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium text-white shadow-sm"
													: "rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
											}
										>
											{TIMEFRAME_LABELS[tf]}
										</button>
									))}
								</div>
							</div>

							{chartData.length === 0 ? (
								<div className="mt-8 flex h-[280px] items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/20 text-sm text-zinc-500">
									No points in this range — try a longer timeframe.
								</div>
							) : (
								<div className="mt-6 h-[300px] w-full min-w-0">
									<ResponsiveContainer width="100%" height="100%">
										<LineChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
											<CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
											<XAxis
												dataKey="label"
												tick={{ fill: "#a1a1aa", fontSize: 11 }}
												tickLine={false}
												axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
											/>
											<YAxis
												tick={{ fill: "#a1a1aa", fontSize: 11 }}
												tickLine={false}
												axisLine={false}
												tickFormatter={(v) => formatNumber(typeof v === "number" ? v : 0)}
												width={80}
											/>
											<Tooltip
												contentStyle={{
													backgroundColor: "rgba(24,24,27,0.95)",
													border: "1px solid rgba(255,255,255,0.1)",
													borderRadius: "12px",
												}}
												labelStyle={{ color: "#e4e4e7" }}
												formatter={(value) => [
													formatNumber(typeof value === "number" ? value : 0),
													"Net worth",
												]}
											/>
											<Line
												type="monotone"
												dataKey="netWorth"
												stroke="#34d399"
												strokeWidth={2}
												dot={{ r: 3, fill: "#34d399", strokeWidth: 0 }}
												activeDot={{ r: 5 }}
											/>
										</LineChart>
									</ResponsiveContainer>
								</div>
							)}
						</div>
					</>
				)}
			</div>
		</div>
	);
};
