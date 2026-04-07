import { useCallback, useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import {
	Area,
	AreaChart,
	CartesianGrid,
	Legend,
	Line,
	LineChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { InputLabel } from "../components/InputLabel";
import { TextInput } from "../components/TextInput";
import {
	getAllMonthlyMarketMetrics,
	getAllocationTargets,
	getAssetClasses,
	getPositions,
	getSnapshots,
	toErrorMessage,
} from "../lib/db";
import {
	aggregatePositionValuesByMonth,
	computePositionMetrics,
	computePortfolioAllocationRows,
	computeTotalsFromLatest,
	filterByTimeframe,
	filterPositionsByTags,
} from "../lib/analytics";
import type {
	AllocationTarget,
	AssetClass,
	MonthlyMarketMetric,
	Position,
	Snapshot,
	Timeframe,
} from "../lib/types";

dayjs.extend(customParseFormat);

const parseTagsInput = (raw: string): string[] =>
	raw
		.split(",")
		.map((t) => t.trim())
		.filter((t) => t.length > 0);

const formatMoney = (n: number): string =>
	n.toLocaleString(undefined, { maximumFractionDigits: 0, minimumFractionDigits: 0 });

const formatMonthLabel = (value: string): string => {
	const parsed = dayjs(value, "YYYY-MM", true);
	if (!parsed.isValid()) return value;
	return parsed.format("MMM YYYY");
};

const formatRoi = (roi: number | null): string => {
	if (roi === null) return "—";
	const pct = roi * 100;
	return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
};

const formatPercentChange = (change: number | null): string => {
	if (change === null) return "—";
	const pct = change * 100;
	return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
};

const formatPercent = (value: number): string => `${value.toFixed(1)}%`;

const ASSET_CHART_COLORS = ["#10b981", "#34d399", "#22c55e", "#4ade80", "#16a34a", "#059669"];

const LIABILITY_CHART_COLORS = ["#ef4444", "#f87171", "#fb7185", "#dc2626", "#e11d48", "#f43f5e"];

const TIMEFRAME_OPTIONS: { value: Timeframe; label: string }[] = [
	{ value: "3m", label: "3M" },
	{ value: "6m", label: "6M" },
	{ value: "1y", label: "1Y" },
	{ value: "3y", label: "3Y" },
	{ value: "all", label: "All" },
];

export const Analytics = () => {
	const [positions, setPositions] = useState<Position[]>([]);
	const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
	const [assetClasses, setAssetClasses] = useState<AssetClass[]>([]);
	const [allocationTargets, setAllocationTargets] = useState<AllocationTarget[]>([]);
	const [loading, setLoading] = useState(true);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [timeframe, setTimeframe] = useState<Timeframe>("1y");
	const [tagFilter, setTagFilter] = useState("");
	const [mainTab, setMainTab] = useState<"chart" | "positions" | "portfolio">("chart");
	const [selectedPositionId, setSelectedPositionId] = useState("");
	const [allMarketMetrics, setAllMarketMetrics] = useState<MonthlyMarketMetric[]>([]);

	const reload = useCallback(async () => {
		setLoadError(null);
		setLoading(true);
		try {
			const [pos, snaps, classList, targets, marketMetrics] = await Promise.all([
				getPositions(),
				getSnapshots(),
				getAssetClasses(),
				getAllocationTargets(),
				getAllMonthlyMarketMetrics(),
			]);
			setPositions(pos);
			setSnapshots(snaps);
			setAssetClasses(classList);
			setAllocationTargets(targets);
			setAllMarketMetrics(marketMetrics);
		} catch (err) {
			setLoadError(toErrorMessage(err));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void reload();
	}, [reload]);

	const filterTags = useMemo(() => parseTagsInput(tagFilter), [tagFilter]);

	// "any" mode: matching any of the typed tags is sufficient for a filter input
	const filteredPositions = useMemo(
		() => filterPositionsByTags(positions, filterTags, "any"),
		[positions, filterTags],
	);

	const positionIdSet = useMemo(() => new Set(filteredPositions.map((p) => p.id)), [filteredPositions]);

	const scopedSnapshots = useMemo(
		() => snapshots.filter((s) => positionIdSet.has(s.positionId)),
		[snapshots, positionIdSet],
	);

	const positionsForChart = useMemo(() => filteredPositions, [filteredPositions]);

	const visibleMonths = useMemo(() => {
		const allMonths = Array.from(new Set(scopedSnapshots.map((snapshot) => snapshot.month)))
			.sort((a, b) => (a < b ? -1 : 1))
			.map((month) => ({ month, value: 0 }));
		const filtered = filterByTimeframe(allMonths, timeframe);
		return new Set(filtered.map((p) => p.month));
	}, [scopedSnapshots, timeframe]);

	const timeframeSnapshots = useMemo(
		() => scopedSnapshots.filter((snapshot) => visibleMonths.has(snapshot.month)),
		[scopedSnapshots, visibleMonths],
	);

	const chartRows = useMemo(() => {
		if (positionsForChart.length === 0) return [];
		const byMonth = aggregatePositionValuesByMonth(positionsForChart, timeframeSnapshots);
		const months = Object.keys(byMonth)
			.sort((a, b) => (a < b ? -1 : 1));
		return months.map((month) => {
			let assets = 0;
			let liabilities = 0;
			const row: Record<string, string | number> = { month };
			for (const p of positionsForChart) {
				const v = byMonth[month]?.[p.id];
				const safeValue = typeof v === "number" ? v : 0;
				row[p.id] = safeValue;
				if (p.type === "asset") {
					assets += safeValue;
				} else {
					liabilities += safeValue;
				}
			}
			row.assets = assets;
			row.liabilities = liabilities;
			return row;
		});
	}, [positionsForChart, timeframeSnapshots]);

	const metricsRows = useMemo(
		() => computePositionMetrics(filteredPositions, timeframeSnapshots),
		[filteredPositions, timeframeSnapshots],
	);

	const latestPercentChangeByPosition = useMemo(() => {
		const byPosition = new Map<string, Snapshot[]>();
		for (const snapshot of timeframeSnapshots) {
			const existing = byPosition.get(snapshot.positionId) ?? [];
			existing.push(snapshot);
			byPosition.set(snapshot.positionId, existing);
		}

		const out: Record<string, number | null> = {};
		for (const [positionId, rows] of byPosition.entries()) {
			const sorted = rows.slice().sort((a, b) => (a.month < b.month ? -1 : 1));
			if (sorted.length < 2) {
				out[positionId] = null;
				continue;
			}
			const latestValue = sorted[sorted.length - 1].value;
			const previousValue = sorted[sorted.length - 2].value;
			out[positionId] = previousValue === 0 ? null : (latestValue - previousValue) / previousValue;
		}
		return out;
	}, [timeframeSnapshots]);

	const metricsRowsWithChange = useMemo(
		() => metricsRows.map((row) => ({ ...row, percentChange: latestPercentChangeByPosition[row.positionId] ?? null })),
		[metricsRows, latestPercentChangeByPosition],
	);

	useEffect(() => {
		if (filteredPositions.length === 0) {
			setSelectedPositionId("");
			return;
		}
		const exists = filteredPositions.some((p) => p.id === selectedPositionId);
		if (!exists) setSelectedPositionId(filteredPositions[0].id);
	}, [filteredPositions, selectedPositionId]);

	const positionDetailData = useMemo(() => {
		if (!selectedPositionId) return [];
		const selected = timeframeSnapshots
			.filter((s) => s.positionId === selectedPositionId)
			.sort((a, b) => (a.month < b.month ? -1 : 1));
		let runningBasis = 0;
		return selected.map((s) => {
			runningBasis += s.added - s.removed;
			return {
				label: formatMonthLabel(s.month),
				value: s.value,
				costBasis: runningBasis,
			};
		});
	}, [timeframeSnapshots, selectedPositionId]);

	const totals = useMemo(
		() => computeTotalsFromLatest(filteredPositions, timeframeSnapshots),
		[filteredPositions, timeframeSnapshots],
	);

	const latestChartValueByPositionId = useMemo(() => {
		const latestRow = chartRows[chartRows.length - 1];
		const values: Record<string, number> = {};
		if (!latestRow) {
			return values;
		}
		for (const position of positionsForChart) {
			const rawValue = latestRow[position.id];
			values[position.id] = typeof rawValue === "number" ? rawValue : 0;
		}
		return values;
	}, [chartRows, positionsForChart]);

	const assetPositions = useMemo(
		() =>
			positionsForChart
				.filter((p) => p.type === "asset")
				.sort((a, b) => latestChartValueByPositionId[a.id] - latestChartValueByPositionId[b.id]),
		[positionsForChart, latestChartValueByPositionId],
	);

	const liabilityPositions = useMemo(
		() =>
			positionsForChart
				.filter((p) => p.type === "liability")
				.sort((a, b) => latestChartValueByPositionId[a.id] - latestChartValueByPositionId[b.id]),
		[positionsForChart, latestChartValueByPositionId],
	);

	const assetPositionColorMap = useMemo(() => {
		const out: Record<string, string> = {};
		for (const [i, p] of assetPositions.entries()) {
			out[p.id] = ASSET_CHART_COLORS[i % ASSET_CHART_COLORS.length];
		}
		return out;
	}, [assetPositions]);

	const liabilityPositionColorMap = useMemo(() => {
		const out: Record<string, string> = {};
		for (const [i, p] of liabilityPositions.entries()) {
			out[p.id] = LIABILITY_CHART_COLORS[i % LIABILITY_CHART_COLORS.length];
		}
		return out;
	}, [liabilityPositions]);

	const latestZScoreByAssetClassId = useMemo(() => {
		const map = new Map<string, { month: string; zScore: number }>();
		for (const m of allMarketMetrics) {
			const existing = map.get(m.assetClassId);
			if (!existing || m.month > existing.month) {
				map.set(m.assetClassId, { month: m.month, zScore: m.zScore });
			}
		}
		const result = new Map<string, number>();
		for (const [id, entry] of map) {
			result.set(id, entry.zScore);
		}
		return result;
	}, [allMarketMetrics]);

	const portfolioRows = useMemo(() => {
		return computePortfolioAllocationRows(
			positions,
			snapshots,
			assetClasses,
			allocationTargets,
			latestZScoreByAssetClassId,
		);
	}, [positions, snapshots, assetClasses, allocationTargets, latestZScoreByAssetClassId]);

	const unclassifiedRow = useMemo(() => {
		return portfolioRows.find((row) => row.assetClassId === null) ?? null;
	}, [portfolioRows]);

	const hasAssetPositions = useMemo(() => {
		return positions.some((position) => position.type === "asset");
	}, [positions]);

	return (
		<div className="p-8 lg:p-10">
			<div className="mx-auto max-w-5xl">
				<p className="text-sm font-medium uppercase tracking-[0.2em] text-emerald-400">Insights</p>
				<h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">Analytics</h1>
				<p className="mt-3 text-zinc-400">
					Portfolio history, returns, and asset vs liability totals.
				</p>

				<div className="mt-8 flex flex-col gap-6 lg:flex-row lg:flex-wrap lg:items-end">
					<div className="flex flex-col gap-2">
						<InputLabel>Timeframe</InputLabel>
						<div className="flex flex-wrap gap-2">
							{TIMEFRAME_OPTIONS.map((opt) => (
								<button
									key={opt.value}
									type="button"
									disabled={loading}
									onClick={() => setTimeframe(opt.value)}
									className={
										"rounded-lg px-3 py-2 text-sm font-medium transition-colors " +
										(timeframe === opt.value
											? "bg-emerald-600/90 text-white shadow-sm"
											: "text-zinc-400 hover:bg-white/5 hover:text-zinc-200")
									}
								>
									{opt.label}
								</button>
							))}
						</div>
					</div>
					<div className="flex min-w-[200px] flex-1 flex-col gap-2 lg:max-w-md">
						<InputLabel htmlFor="analytics-tags">Filter by tag</InputLabel>
						<TextInput
							id="analytics-tags"
							value={tagFilter}
							onChange={setTagFilter}
							placeholder="e.g. etf, retirement"
							disabled={loading}
						/>
					</div>
				</div>

				<p className="mt-4 text-sm text-zinc-500">
					{filteredPositions.length} of {positions.length} positions
				</p>

				{loadError ? (
					<p className="mt-4 rounded-lg border border-red-500/30 bg-red-950/40 px-4 py-3 text-sm text-red-200">
						{loadError}
					</p>
				) : null}

				{loading ? (
					<div className="mt-10 rounded-2xl border border-white/10 bg-zinc-900/40 px-6 py-16 text-center text-sm text-zinc-400">
						Loading analytics…
					</div>
				) : (
					<div className="mt-8 rounded-2xl border border-white/10 bg-zinc-900/30 p-2">
						<div className="flex gap-2 border-b border-white/10 p-2">
							{(
								[
									{ key: "chart" as const, label: "Chart & summary" },
									{ key: "positions" as const, label: "Position metrics" },
									{ key: "portfolio" as const, label: "Portfolio analysis" },
								] as const
							).map((tab) => (
								<button
									key={tab.key}
									type="button"
									onClick={() => setMainTab(tab.key)}
									className={
										"rounded-lg px-4 py-2 text-sm font-medium transition-colors " +
										(mainTab === tab.key
											? "bg-emerald-600/90 text-white shadow-sm"
											: "text-zinc-400 hover:bg-white/5 hover:text-zinc-200")
									}
								>
									{tab.label}
								</button>
							))}
						</div>

						<div className="p-4">
							{mainTab === "chart" ? (
								<div className="space-y-8">
									<section>
										<h2 className="text-lg font-medium text-white">Position values over time</h2>
										<p className="mt-1 text-sm text-zinc-500">Assets and liabilities by position across months.</p>
										{positionsForChart.length === 0 ? (
											<div className="mt-6 rounded-xl border border-dashed border-white/15 bg-white/2 px-6 py-12 text-center text-sm text-zinc-500">
												No positions match the current tag filter.
											</div>
										) : chartRows.length === 0 ? (
											<div className="mt-6 rounded-xl border border-dashed border-white/15 bg-white/2 px-6 py-12 text-center text-sm text-zinc-500">
												No data in the selected timeframe — try a longer range.
											</div>
										) : (
											<div className="mt-4 w-full">
												<div className="space-y-6">
													<div>
														<p className="mb-2 text-sm font-medium text-zinc-300">Assets</p>
														{assetPositions.length === 0 ? (
															<div className="rounded-xl border border-dashed border-white/15 bg-white/2 px-6 py-8 text-center text-sm text-zinc-500">
																No asset positions in the current filter.
															</div>
														) : (
															<div className="h-[220px] w-full">
																<ResponsiveContainer width="100%" height="100%">
																	<AreaChart data={chartRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
																		<CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" />
																		<XAxis dataKey="month" stroke="#a1a1aa" tick={{ fill: "#a1a1aa", fontSize: 11 }} />
																		<YAxis
																			stroke="#a1a1aa"
																			tick={{ fill: "#a1a1aa", fontSize: 11 }}
																			tickFormatter={(v) => formatMoney(Number(v))}
																		/>
																		<Tooltip
																			contentStyle={{ backgroundColor: "#18181b", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "8px" }}
																			labelStyle={{ color: "#e4e4e7" }}
																			formatter={(value) => formatMoney(Number(value))}
																		/>
																		<Legend wrapperStyle={{ color: "#a1a1aa", fontSize: "12px" }} />
																		{assetPositions.map((p) => (
																			<Area
																				key={p.id}
																				type="monotone"
																				dataKey={p.id}
																				name={p.name}
																				stackId="assets"
																				stroke={assetPositionColorMap[p.id]}
																				fill={assetPositionColorMap[p.id]}
																				fillOpacity={0.65}
																			/>
																		))}
																	</AreaChart>
																</ResponsiveContainer>
															</div>
														)}
													</div>
													<div>
														<p className="mb-2 text-sm font-medium text-zinc-300">Liabilities</p>
														{liabilityPositions.length === 0 ? (
															<div className="rounded-xl border border-dashed border-white/15 bg-white/2 px-6 py-8 text-center text-sm text-zinc-500">
																No liability positions in the current filter.
															</div>
														) : (
															<div className="h-[220px] w-full">
																<ResponsiveContainer width="100%" height="100%">
																	<AreaChart data={chartRows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
																		<CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" />
																		<XAxis dataKey="month" stroke="#a1a1aa" tick={{ fill: "#a1a1aa", fontSize: 11 }} />
																		<YAxis
																			stroke="#a1a1aa"
																			tick={{ fill: "#a1a1aa", fontSize: 11 }}
																			tickFormatter={(v) => formatMoney(Number(v))}
																		/>
																		<Tooltip
																			contentStyle={{ backgroundColor: "#18181b", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "8px" }}
																			labelStyle={{ color: "#e4e4e7" }}
																			formatter={(value) => formatMoney(Number(value))}
																		/>
																		<Legend wrapperStyle={{ color: "#a1a1aa", fontSize: "12px" }} />
																		{liabilityPositions.map((p) => (
																			<Area
																				key={p.id}
																				type="monotone"
																				dataKey={p.id}
																				name={p.name}
																				stackId="liabilities"
																				stroke={liabilityPositionColorMap[p.id]}
																				fill={liabilityPositionColorMap[p.id]}
																				fillOpacity={0.65}
																			/>
																		))}
																	</AreaChart>
																</ResponsiveContainer>
															</div>
														)}
													</div>
												</div>
											</div>
										)}
									</section>

									<section>
										<h2 className="text-lg font-medium text-white">Assets vs liabilities</h2>
										<p className="mt-1 text-sm text-zinc-500">From the latest snapshot per position.</p>
										<div className="mt-4 grid gap-4 sm:grid-cols-3">
											<div className="rounded-xl border border-white/10 bg-zinc-950/50 px-4 py-4">
												<p className="text-xs uppercase tracking-wide text-zinc-500">Total assets</p>
												<p className="mt-2 text-xl font-semibold text-emerald-300">{formatMoney(totals.totalAssets)}</p>
											</div>
											<div className="rounded-xl border border-white/10 bg-zinc-950/50 px-4 py-4">
												<p className="text-xs uppercase tracking-wide text-zinc-500">Total liabilities</p>
												<p className="mt-2 text-xl font-semibold text-rose-300">{formatMoney(totals.totalLiabilities)}</p>
											</div>
											<div className="rounded-xl border border-white/10 bg-zinc-950/50 px-4 py-4">
												<p className="text-xs uppercase tracking-wide text-zinc-500">Net</p>
												<p className="mt-2 text-xl font-semibold text-white">{formatMoney(totals.netWorth)}</p>
											</div>
										</div>
									</section>
								</div>
							) : mainTab === "positions" ? (
								<section>
									<h2 className="text-lg font-medium text-white">Latest value, cost basis, ROI</h2>
									<p className="mt-1 text-sm text-zinc-500">
										Cost basis = cumulative (added − removed). ROI = (value − basis) / basis.
									</p>
									{filteredPositions.length === 0 ? (
										<div className="mt-6 rounded-xl border border-dashed border-white/15 bg-white/2 px-6 py-12 text-center text-sm text-zinc-500">
											No positions match the current tag filter.
										</div>
									) : (
										<div className="mt-4 space-y-6">
											<div>
												<div className="overflow-hidden rounded-xl border border-white/10">
													<div className="overflow-x-auto">
														<table className="w-full min-w-[760px] border-collapse text-left text-sm">
															<thead>
																<tr className="border-b border-white/10 bg-zinc-950/60 text-xs uppercase tracking-wide text-zinc-500">
																	<th className="px-4 py-3 font-medium">Name</th>
																	<th className="px-4 py-3 font-medium">Type</th>
																	<th className="px-4 py-3 font-medium text-right">Latest value</th>
																	<th className="px-4 py-3 font-medium text-right">Cost basis</th>
																	<th className="px-4 py-3 font-medium text-right">ROI</th>
																	<th className="px-4 py-3 font-medium text-right">% change</th>
																</tr>
															</thead>
															<tbody>
																{metricsRowsWithChange.map((row) => (
																	<tr
																		key={row.positionId}
																		onClick={() => setSelectedPositionId(row.positionId)}
																		className={
																			"cursor-pointer border-b border-white/5 text-zinc-200 last:border-0 " +
																			(selectedPositionId === row.positionId
																				? "bg-emerald-500/10"
																				: "hover:bg-white/4")
																		}
																	>
																		<td className="px-4 py-3 font-medium text-white">{row.name}</td>
																		<td className="px-4 py-3 capitalize text-zinc-400">{row.type}</td>
																		<td className="px-4 py-3 text-right tabular-nums">{formatMoney(row.latestValue)}</td>
																		<td className="px-4 py-3 text-right tabular-nums">{formatMoney(row.costBasis)}</td>
																		<td className={
																			"px-4 py-3 text-right tabular-nums " +
																			(row.roi === null ? "text-zinc-400" : row.roi >= 0 ? "text-emerald-300" : "text-rose-300")
																		}>
																			{formatRoi(row.roi)}
																		</td>
																		<td className={
																			"px-4 py-3 text-right tabular-nums " +
																			(row.percentChange === null ? "text-zinc-400" : row.percentChange >= 0 ? "text-emerald-300" : "text-rose-300")
																		}>
																			{formatPercentChange(row.percentChange)}
																		</td>
																	</tr>
																))}
															</tbody>
														</table>
													</div>
												</div>

											</div>

											<div className="rounded-xl border border-white/10 bg-zinc-950/40 p-4">
												<h3 className="text-sm font-semibold text-white">Position detail</h3>
												<p className="mt-1 text-xs text-zinc-500">
													Value vs running cost basis across recorded months.
												</p>
												{positionDetailData.length === 0 ? (
													<div className="mt-4 flex h-[240px] items-center justify-center rounded-xl border border-dashed border-white/10 bg-black/20 text-sm text-zinc-500">
														No historical snapshots for the selected position yet.
													</div>
												) : (
													<div className="mt-4 h-[260px]">
														<ResponsiveContainer width="100%" height="100%">
															<LineChart data={positionDetailData}>
																<CartesianGrid strokeDasharray="3 3" stroke="#3f3f46" />
																<XAxis dataKey="label" stroke="#a1a1aa" tick={{ fill: "#a1a1aa", fontSize: 11 }} />
																<YAxis
																	stroke="#a1a1aa"
																	tick={{ fill: "#a1a1aa", fontSize: 11 }}
																	tickFormatter={(v) => formatMoney(Number(v))}
																/>
																<Tooltip
																	contentStyle={{ backgroundColor: "#18181b", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "8px" }}
																	labelStyle={{ color: "#e4e4e7" }}
																	formatter={(value, name) => [
																		formatMoney(Number(value)),
																		name === "value" ? "Value" : "Cost basis",
																	]}
																/>
																<Line type="monotone" dataKey="value" name="value" stroke="#34d399" strokeWidth={2} dot={false} />
																<Line type="monotone" dataKey="costBasis" name="costBasis" stroke="#a78bfa" strokeWidth={2} dot={false} />
															</LineChart>
														</ResponsiveContainer>
													</div>
												)}
											</div>
										</div>
									)}
								</section>
							) : (
								<div className="space-y-8">
									<section>
										<h2 className="text-lg font-medium text-white">Allocation by asset class</h2>
										<p className="mt-1 text-sm text-zinc-500">
											Uses the latest snapshot for every asset position. Target weights stay portfolio-wide.
										</p>
										{!hasAssetPositions ? (
											<div className="mt-6 rounded-xl border border-dashed border-white/15 bg-white/2 px-6 py-12 text-center text-sm text-zinc-500">
												No asset positions yet. Add an asset and record a snapshot to start allocation analysis.
											</div>
										) : (
											<div className="mt-4 space-y-4">
												<div className="grid gap-4 sm:grid-cols-3">
													<div className="rounded-xl border border-white/10 bg-zinc-950/50 px-4 py-4">
														<p className="text-xs uppercase tracking-wide text-zinc-500">Total asset classes</p>
														<p className="mt-2 text-xl font-semibold text-white">{assetClasses.length}</p>
													</div>
													<div className="rounded-xl border border-white/10 bg-zinc-950/50 px-4 py-4">
														<p className="text-xs uppercase tracking-wide text-zinc-500">Allocated assets</p>
														<p className="mt-2 text-xl font-semibold text-emerald-300">
															{formatMoney(
																portfolioRows.reduce((sum, row) => sum + row.currentValue, 0),
															)}
														</p>
													</div>
													<div className="rounded-xl border border-white/10 bg-zinc-950/50 px-4 py-4">
														<p className="text-xs uppercase tracking-wide text-zinc-500">Unclassified assets</p>
														<p className="mt-2 text-xl font-semibold text-amber-300">
															{unclassifiedRow?.positionCount ?? 0}
														</p>
													</div>
												</div>

												{unclassifiedRow ? (
													<p className="rounded-lg border border-amber-500/30 bg-amber-950/30 px-4 py-3 text-sm text-amber-100">
														{unclassifiedRow.positionCount} asset
														{unclassifiedRow.positionCount === 1 ? "" : "s"} still need an asset class.
														Their current value sits in an Unclassified bucket and is excluded from target recommendations.
													</p>
												) : null}

												<div className="overflow-hidden rounded-xl border border-white/10">
													<div className="overflow-x-auto">
														<table className="w-full min-w-[980px] border-collapse text-left text-sm">
															<thead>
																<tr className="border-b border-white/10 bg-zinc-950/60 text-xs uppercase tracking-wide text-zinc-500">
																	<th className="px-4 py-3 font-medium">Class</th>
																	<th className="px-4 py-3 font-medium text-right">Positions</th>
																	<th className="px-4 py-3 font-medium text-right">Current value</th>
																	<th className="px-4 py-3 font-medium text-right">Current %</th>
																	<th className="px-4 py-3 font-medium text-right">Target %</th>
																	<th className="px-4 py-3 font-medium text-right">Gap</th>
																	<th className="px-4 py-3 font-medium text-right">Gap value</th>
																	<th className="px-4 py-3 font-medium text-right">Z-score</th>
																	<th className="px-4 py-3 font-medium text-right">Suggested DCA %</th>
																</tr>
															</thead>
															<tbody>
																{portfolioRows.map((row) => (
																	<tr
																		key={row.assetClassId ?? "unclassified"}
																		className="border-b border-white/5 text-zinc-200 last:border-0"
																	>
																		<td className="px-4 py-3 font-medium text-white">{row.name}</td>
																		<td className="px-4 py-3 text-right tabular-nums text-zinc-400">
																			{row.positionCount}
																		</td>
																		<td className="px-4 py-3 text-right tabular-nums">
																			{formatMoney(row.currentValue)}
																		</td>
																		<td className="px-4 py-3 text-right tabular-nums">
																			{formatPercent(row.currentPercent)}
																		</td>
																		<td className="px-4 py-3 text-right tabular-nums">
																			{formatPercent(row.targetPercent)}
																		</td>
																		<td
																			className={
																				"px-4 py-3 text-right tabular-nums " +
																				(row.percentGap > 0
																					? "text-emerald-300"
																					: row.percentGap < 0
																						? "text-rose-300"
																						: "text-zinc-400")
																			}
																		>
																			{row.percentGap > 0 ? "+" : ""}
																			{formatPercent(row.percentGap)}
																		</td>
																		<td
																			className={
																				"px-4 py-3 text-right tabular-nums " +
																				(row.valueGap > 0
																					? "text-emerald-300"
																					: row.valueGap < 0
																						? "text-rose-300"
																						: "text-zinc-400")
																			}
																		>
																			{row.valueGap > 0 ? "+" : ""}
																			{formatMoney(row.valueGap)}
																		</td>
																		<td
																			className={
																				"px-4 py-3 text-right tabular-nums " +
																				(row.zScore === null
																					? "text-zinc-500"
																					: row.zScore < -1
																						? "text-emerald-300"
																						: row.zScore > 1
																							? "text-rose-300"
																							: "text-zinc-300")
																			}
																		>
																			{row.zScore !== null ? row.zScore.toFixed(2) : "—"}
																		</td>
																		<td className="px-4 py-3 text-right tabular-nums font-medium text-emerald-200">
																			{row.dcaPercent > 0 ? formatPercent(row.dcaPercent) : "—"}
																		</td>
																	</tr>
																))}
															</tbody>
														</table>
													</div>
												</div>
											</div>
										)}
									</section>

									<section>
										<p className="rounded-lg border border-white/10 bg-zinc-950/40 px-4 py-3 text-sm text-zinc-400">
											Asset class setup, target editing, and z-score management now live under
											the Asset classes page.
										</p>
									</section>
								</div>
							)}
						</div>
					</div>
				)}
			</div>
		</div>
	);
};
