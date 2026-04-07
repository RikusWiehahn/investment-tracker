import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import {
	CartesianGrid,
	Line,
	LineChart,
	ReferenceArea,
	ReferenceLine,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { InputLabel } from "../components/InputLabel";
import { ModalWrapper } from "../components/ModalWrapper";
import { PrimaryButton } from "../components/PrimaryButton";
import { SecondaryButton } from "../components/SecondaryButton";
import { TextInput } from "../components/TextInput";
import {
	batchUpsertMonthlyMarketMetrics,
	createAssetClass,
	deleteAssetClass,
	getAllMonthlyMarketMetrics,
	getAllocationTargets,
	getAssetClasses,
	getPositions,
	getSnapshotMonthRange,
	getSnapshots,
	renameAssetClass,
	toErrorMessage,
	upsertAllocationTargets,
} from "../lib/db";
import { computePortfolioAllocationRows } from "../lib/analytics";
import type {
	AllocationTarget,
	AssetClass,
	MonthlyMarketMetric,
	MonthlyMarketMetricPromptResponse,
	Position,
	Snapshot,
} from "../lib/types";

dayjs.extend(customParseFormat);

type MarketMetricDraft = {
	assetClassId: string;
	metricValue: number;
	meanWindow: number;
	stdWindow: number;
	zScore: number;
};

type MarketMetricSeriesDraft = {
	month: string;
	results: MarketMetricDraft[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);

const getRecordString = (value: Record<string, unknown>, keys: string[]): string | null => {
	for (const key of keys) {
		if (typeof value[key] === "string") return value[key];
	}
	return null;
};

const getRecordNumber = (value: Record<string, unknown>, keys: string[]): number | null => {
	for (const key of keys) {
		const candidate = value[key];
		if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
	}
	return null;
};

const isPeriodMonth = (value: string): boolean => /^\d{4}-\d{2}$/.test(value);

const parsePromptMonthResults = (
	rawResults: unknown,
	assetClasses: AssetClass[],
	contextLabel: string,
) => {
	if (!Array.isArray(rawResults)) {
		throw new Error(`Expected "results" to be an array for ${contextLabel}.`);
	}

	const assetClassById = new Map(assetClasses.map((assetClass) => [assetClass.id, assetClass]));
	const assetClassByName = new Map(
		assetClasses.map((assetClass) => [assetClass.name.toLowerCase(), assetClass]),
	);
	const seenAssetClassIds = new Set<string>();

	const results = rawResults.map((item, index) => {
		if (!isRecord(item)) {
			throw new Error(`Result ${index + 1} in ${contextLabel} must be an object.`);
		}
		const assetClassId = getRecordString(item, ["asset_class_id", "assetClassId"]);
		const assetClassName = getRecordString(item, ["asset_class_name", "assetClassName"]);
		let assetClass = assetClassId ? assetClassById.get(assetClassId) ?? null : null;
		if (!assetClass && assetClassName) {
			assetClass = assetClassByName.get(assetClassName.toLowerCase()) ?? null;
		}
		if (!assetClass) {
			const label = assetClassId ?? assetClassName ?? `result ${index + 1}`;
			throw new Error(`Unknown asset class in ${contextLabel}: ${label}.`);
		}
		if (assetClassName && assetClassName !== assetClass.name) {
			throw new Error(`Asset class name mismatch for "${assetClass.id}" in ${contextLabel}.`);
		}
		if (seenAssetClassIds.has(assetClass.id)) {
			throw new Error(`Duplicate result for "${assetClass.name}" in ${contextLabel}.`);
		}
		seenAssetClassIds.add(assetClass.id);

		const metricValue = getRecordNumber(item, ["metric_value", "metricValue"]);
		const meanWindow = getRecordNumber(item, ["mean_window", "meanWindow"]);
		const stdWindow = getRecordNumber(item, ["std_window", "stdWindow"]);
		const zScore = getRecordNumber(item, ["z_score", "zScore"]);
		if (metricValue === null || meanWindow === null || stdWindow === null || zScore === null) {
			throw new Error(`Result for "${assetClass.name}" in ${contextLabel} has missing numeric fields.`);
		}

		return {
			assetClassId: assetClass.id,
			assetClassName: assetClass.name,
			metricValue,
			meanWindow,
			stdWindow,
			zScore,
		};
	});

	const missingAssetClasses = assetClasses
		.filter((assetClass) => !seenAssetClassIds.has(assetClass.id))
		.map((assetClass) => assetClass.name);
	if (missingAssetClasses.length > 0) {
		throw new Error(`Missing results for ${contextLabel}: ${missingAssetClasses.join(", ")}.`);
	}

	return results;
};

const parsePromptResponse = (
	raw: string,
	assetClasses: AssetClass[],
	recordPeriod: { firstMonth: string | null; lastMonth: string | null },
): MonthlyMarketMetricPromptResponse => {
	const parsed = JSON.parse(raw) as unknown;
	if (!isRecord(parsed)) {
		throw new Error("Expected a JSON object.");
	}
	const rawMonths = parsed.monthly_results ?? parsed.months;
	if (!Array.isArray(rawMonths)) {
		throw new Error('Expected "monthly_results" to be an array.');
	}
	const startMonth = getRecordString(parsed, ["start_month", "startMonth"]);
	const endMonth = getRecordString(parsed, ["end_month", "endMonth"]);
	if (!startMonth || !isPeriodMonth(startMonth)) {
		throw new Error('Expected "start_month" to be a YYYY-MM string.');
	}
	if (!endMonth || !isPeriodMonth(endMonth)) {
		throw new Error('Expected "end_month" to be a YYYY-MM string.');
	}
	const windowMonths = getRecordNumber(parsed, ["window_months", "windowMonths"]);
	if (windowMonths === null) {
		throw new Error('Expected "window_months" to be a number.');
	}

	const seenMonths = new Set<string>();
	const months = rawMonths.map((item, index) => {
		if (!isRecord(item)) {
			throw new Error(`Month ${index + 1} must be an object.`);
		}
		const month = getRecordString(item, ["month"]);
		if (!month || !isPeriodMonth(month)) {
			throw new Error(`Month ${index + 1} is missing a valid YYYY-MM "month".`);
		}
		if (seenMonths.has(month)) {
			throw new Error(`Duplicate month "${month}" in monthly_results.`);
		}
		seenMonths.add(month);
		const results = parsePromptMonthResults(item.results, assetClasses, month);
		return {
			month,
			results,
		};
	});
	if (months.length === 0) {
		throw new Error('Expected "monthly_results" to contain at least one month.');
	}

	if (recordPeriod.firstMonth && recordPeriod.lastMonth) {
		const extraMonths = months
			.map((item) => item.month)
			.filter((item) => item < recordPeriod.firstMonth! || item > recordPeriod.lastMonth!);
		if (extraMonths.length > 0) {
			throw new Error(`Unexpected months outside record period: ${extraMonths.join(", ")}.`);
		}
		const outputMonths = months.map((item) => item.month).sort();
		const outputStartMonth = outputMonths[0];
		const outputEndMonth = outputMonths[outputMonths.length - 1];
		if (startMonth !== outputStartMonth || endMonth !== outputEndMonth) {
			throw new Error(
				`Expected start_month/end_month to match monthly_results range ${outputStartMonth} through ${outputEndMonth}.`,
			);
		}
	}

	return {
		startMonth,
		endMonth,
		windowMonths,
		months,
	};
};

const buildPrompt = (props: {
	assetClasses: AssetClass[];
	firstMonth: string | null;
	lastMonth: string | null;
}) => {
	const assetClassLines = props.assetClasses.map(
		(assetClass) => `- ${assetClass.name} (asset_class_id: ${assetClass.id})`,
	);
	const recordPeriod =
		props.firstMonth && props.lastMonth
			? `The app currently has records from ${props.firstMonth} through ${props.lastMonth}.`
			: "The app does not yet have a complete stored record period, so use the most recent completed month data available.";

	return `You are a financial data assistant. Use web research to source real market data and produce a monthly valuation z-score series for a portfolio tracker.

ASSET CLASSES (produce one result per class per month — no extras):
${assetClassLines.join("\n")}

RECORD PERIOD:
${recordPeriod}

─── STEP 1: CHOOSE A VALUATION METRIC ───
For each asset class, pick ONE valuation metric appropriate to the asset type. Use web research to find the best fit. Common examples:
  Equities / Stocks  → Forward P/E ratio or Shiller CAPE
  Bonds              → Real yield (nominal yield minus inflation)
  Crypto / Bitcoin   → MVRV ratio (market cap / realized cap)
  Real Estate        → Price-to-income ratio
  Commodities / Gold → Inflation-adjusted price (real price)
  Cash               → Real interest rate (nominal rate minus inflation)
If the asset class does not match the above, choose the most standard valuation metric used by institutional investors for that class. State which metric you chose (for your own reasoning) but the JSON output does not need a metric_name field.

─── STEP 2: GATHER MONTHLY DATA ───
- Use web research and reliable public data sources.
- Collect monthly observations of the chosen valuation metric going back far enough to cover the rolling window (step 3) plus the output period.
- All data points are monthly (one per calendar month, end-of-month or monthly average).

─── STEP 3: COMPUTE ROLLING STATISTICS ───
Rolling window: 96 months (8 years).
If 96 months of history are not available for a given asset class, use the longest available window and report that number in window_months.

For each output month M:
  1. Collect the trailing 96 monthly observations of the valuation metric ending at month M (inclusive).
  2. rolling_mean = arithmetic mean of those 96 observations.
  3. rolling_std  = population standard deviation of those 96 observations.
  4. metric_value = the valuation metric reading for month M.

─── STEP 4: COMPUTE Z-SCORE ───
  z_score = (metric_value − rolling_mean) / rolling_std

This is a standard z-score. A positive z-score means the metric is above its rolling average (typically = more expensive). A negative z-score means below average (typically = cheaper).

─── OUTPUT PERIOD ───
Return one entry per month from ${props.firstMonth ?? "the earliest available month"} through ${props.lastMonth ?? "the latest available month"}.
Every month in this range must be present. Do not include months outside this range.

─── JSON OUTPUT (strict JSON, no markdown, no comments) ───
{
  "start_month": "${props.firstMonth ?? "2020-01"}",
  "end_month": "${props.lastMonth ?? "2026-04"}",
  "window_months": 96,
  "monthly_results": [
    {
      "month": "YYYY-MM",
      "results": [
        {
          "asset_class_id": "${props.assetClasses[0]?.id ?? "asset-class-id"}",
          "asset_class_name": "${props.assetClasses[0]?.name ?? "Asset Class"}",
          "metric_value": 0.0,
          "mean_window": 0.0,
          "std_window": 0.0,
          "z_score": 0.0
        }
      ]
    }
  ]
}

FIELD DEFINITIONS:
- metric_value: the valuation metric reading for that month (e.g. the P/E ratio, MVRV, real yield, etc.)
- mean_window:  rolling mean of metric_value over the trailing window
- std_window:   rolling standard deviation of metric_value over the trailing window
- z_score:      (metric_value − mean_window) / std_window

Return ONLY the JSON object. No explanation, no markdown fences.`;
};

const formatMoney = (n: number): string =>
	n.toLocaleString(undefined, { maximumFractionDigits: 0, minimumFractionDigits: 0 });

const formatPercent = (value: number): string => `${value.toFixed(1)}%`;

export const AssetClassesPage = () => {
	const [positions, setPositions] = useState<Position[]>([]);
	const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
	const [assetClasses, setAssetClasses] = useState<AssetClass[]>([]);
	const [allocationTargets, setAllocationTargets] = useState<AllocationTarget[]>([]);
	const [targetDrafts, setTargetDrafts] = useState<Record<string, string>>({});
	const [newAssetClassName, setNewAssetClassName] = useState("");
	const [renameTarget, setRenameTarget] = useState<AssetClass | null>(null);
	const [renameDraftName, setRenameDraftName] = useState("");
	const [renameError, setRenameError] = useState<string | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<AssetClass | null>(null);
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [message, setMessage] = useState<string | null>(null);

	const [recordPeriod, setRecordPeriod] = useState<{ firstMonth: string | null; lastMonth: string | null }>({
		firstMonth: null,
		lastMonth: null,
	});
	const [marketJson, setMarketJson] = useState<string>("");
	const [allMarketMetrics, setAllMarketMetrics] = useState<MonthlyMarketMetric[]>([]);
	const [importedMarketSeries, setImportedMarketSeries] = useState<MarketMetricSeriesDraft[] | null>(null);
	const [chartAssetClassId, setChartAssetClassId] = useState<string | null>(null);
	const [marketMessage, setMarketMessage] = useState<string | null>(null);
	const [marketError, setMarketError] = useState<string | null>(null);

	const reload = useCallback(async () => {
		setError(null);
		setLoading(true);
		try {
			const [
				nextPositions,
				nextSnapshots,
				nextAssetClasses,
				nextTargets,
				nextMarketMetrics,
				nextRecordPeriod,
			] = await Promise.all([
				getPositions(),
				getSnapshots(),
				getAssetClasses(),
				getAllocationTargets(),
				getAllMonthlyMarketMetrics(),
				getSnapshotMonthRange(),
			]);
			setPositions(nextPositions);
			setSnapshots(nextSnapshots);
			setAssetClasses(nextAssetClasses);
			setAllocationTargets(nextTargets);
			setAllMarketMetrics(nextMarketMetrics);
			setRecordPeriod(nextRecordPeriod);
		} catch (err) {
			setError(toErrorMessage(err));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void reload();
	}, [reload]);

	useEffect(() => {
		const nextDrafts: Record<string, string> = {};
		const targetMap = new Map(
			allocationTargets.map((target) => [target.assetClassId, target.targetPercent]),
		);
		for (const assetClass of assetClasses) {
			nextDrafts[assetClass.id] = String(targetMap.get(assetClass.id) ?? 0);
		}
		setTargetDrafts(nextDrafts);
	}, [assetClasses, allocationTargets]);

	const portfolioRows = useMemo(() => {
		return computePortfolioAllocationRows(
			positions,
			snapshots,
			assetClasses,
			allocationTargets,
		);
	}, [positions, snapshots, assetClasses, allocationTargets]);

	const targetDraftTotal = useMemo(() => {
		return assetClasses.reduce((sum, assetClass) => {
			const parsed = Number.parseFloat(targetDrafts[assetClass.id] ?? "0");
			return sum + (Number.isFinite(parsed) ? parsed : 0);
		}, 0);
	}, [assetClasses, targetDrafts]);

	const prompt = useMemo(
		() =>
			buildPrompt({
				assetClasses,
				firstMonth: recordPeriod.firstMonth,
				lastMonth: recordPeriod.lastMonth,
			}),
		[assetClasses, recordPeriod.firstMonth, recordPeriod.lastMonth],
	);

	useEffect(() => {
		if (!chartAssetClassId && assetClasses.length > 0) {
			setChartAssetClassId(assetClasses[0].id);
		}
	}, [assetClasses, chartAssetClassId]);

	const chartData = useMemo(() => {
		if (!chartAssetClassId) return [];
		return allMarketMetrics
			.filter((m) => m.assetClassId === chartAssetClassId)
			.map((m) => ({ month: m.month, zScore: m.zScore }));
	}, [allMarketMetrics, chartAssetClassId]);

	const chartYDomain = useMemo((): [number, number] => {
		if (chartData.length === 0) return [-3, 3];
		const zScores = chartData.map((d) => d.zScore);
		const dataMin = Math.min(...zScores);
		const dataMax = Math.max(...zScores);
		return [Math.min(-2.5, dataMin - 0.5), Math.max(2.5, dataMax + 0.5)];
	}, [chartData]);

	const handleAddAssetClass = async () => {
		const name = newAssetClassName.trim();
		if (!name) {
			return;
		}
		setBusy(true);
		setError(null);
		setMessage(null);
		try {
			await createAssetClass(name);
			setNewAssetClassName("");
			setMessage("Asset class added.");
			await reload();
		} catch (err) {
			setError(toErrorMessage(err));
		} finally {
			setBusy(false);
		}
	};

	const handleDeleteAssetClass = async () => {
		if (!deleteTarget) return;
		setBusy(true);
		setError(null);
		setMessage(null);
		try {
			await deleteAssetClass(deleteTarget.id);
			setDeleteTarget(null);
			setMessage("Asset class removed.");
			await reload();
		} catch (err) {
			setError(toErrorMessage(err));
		} finally {
			setBusy(false);
		}
	};

	const openRenameModal = (assetClass: AssetClass) => {
		setRenameTarget(assetClass);
		setRenameDraftName(assetClass.name);
		setRenameError(null);
	};

	const closeRenameModal = () => {
		setRenameTarget(null);
		setRenameDraftName("");
		setRenameError(null);
	};

	const openDeleteModal = (assetClass: AssetClass) => {
		setDeleteTarget(assetClass);
	};

	const closeDeleteModal = () => {
		setDeleteTarget(null);
	};

	const handleRenameAssetClass = async () => {
		if (!renameTarget) return;
		const trimmedName = renameDraftName.trim();
		if (!trimmedName) {
			setRenameError("Asset class name cannot be empty.");
			return;
		}
		if (trimmedName === renameTarget.name) {
			closeRenameModal();
			return;
		}
		setBusy(true);
		setError(null);
		setMessage(null);
		setRenameError(null);
		try {
			await renameAssetClass(renameTarget.id, trimmedName);
			closeRenameModal();
			setMessage("Asset class renamed.");
			await reload();
		} catch (err) {
			const renameMessage = toErrorMessage(err);
			setRenameError(renameMessage);
			setError(renameMessage);
		} finally {
			setBusy(false);
		}
	};

	const handleSaveTargets = async () => {
		setBusy(true);
		setError(null);
		setMessage(null);
		try {
			const parsedTargets = assetClasses.map((assetClass) => {
				const rawValue = targetDrafts[assetClass.id] ?? "0";
				const targetPercent = Number.parseFloat(rawValue);
				if (!Number.isFinite(targetPercent)) {
					throw new Error(`Enter a valid target for ${assetClass.name}.`);
				}
				if (targetPercent < 0 || targetPercent > 100) {
					throw new Error(`Target for ${assetClass.name} must be between 0 and 100.`);
				}
				return {
					assetClassId: assetClass.id,
					targetPercent,
				};
			});
			const totalTarget = parsedTargets.reduce((sum, target) => sum + target.targetPercent, 0);
			if (Math.abs(totalTarget - 100) > 0.001) {
				throw new Error("Target allocation must add up to 100%.");
			}
			await upsertAllocationTargets(parsedTargets);
			setMessage("Target allocation saved.");
			await reload();
		} catch (err) {
			setError(toErrorMessage(err));
		} finally {
			setBusy(false);
		}
	};

	const handleCopyPrompt = async () => {
		setError(null);
		setMessage(null);
		setMarketMessage(null);
		setMarketError(null);
		try {
			await navigator.clipboard.writeText(prompt);
			setMarketMessage("Prompt copied to clipboard.");
		} catch (err) {
			setMarketError(toErrorMessage(err));
		}
	};

	const handleParseMarketJson = () => {
		setError(null);
		setMessage(null);
		setMarketMessage(null);
		setMarketError(null);
		try {
			const parsed = parsePromptResponse(marketJson, assetClasses, recordPeriod);
			const series = parsed.months
				.map((seriesMonth) => ({
					month: seriesMonth.month,
					results: seriesMonth.results.map((result) => ({
						assetClassId: result.assetClassId,
						metricValue: result.metricValue,
						meanWindow: result.meanWindow,
						stdWindow: result.stdWindow,
						zScore: result.zScore,
					})),
				}))
				.sort((a, b) => a.month.localeCompare(b.month));
			setImportedMarketSeries(series);
			setMarketMessage(
				`Parsed ${parsed.months.length} months of z-scores (${series[0]?.month} to ${series[series.length - 1]?.month}). Ready to save.`,
			);
		} catch (err) {
			setMarketError(toErrorMessage(err));
		}
	};

	const handleSaveMarketMetrics = async () => {
		if (!importedMarketSeries || importedMarketSeries.length === 0) return;
		setBusy(true);
		setError(null);
		setMessage(null);
		setMarketMessage(null);
		setMarketError(null);
		try {
			await Promise.all(
				importedMarketSeries.map((seriesMonth) => {
					const marketPayload = seriesMonth.results.map((metric) => ({
						assetClassId: metric.assetClassId,
						metricValue: metric.metricValue,
						meanWindow: metric.meanWindow,
						stdWindow: metric.stdWindow,
						zScore: metric.zScore,
					}));
					return batchUpsertMonthlyMarketMetrics(seriesMonth.month, marketPayload);
				}),
			);
			const savedCount = importedMarketSeries.length;
			setImportedMarketSeries(null);
			setMarketJson("");
			setMarketMessage(`Saved z-scores for ${savedCount} months.`);
			await reload();
		} catch (err) {
			setMarketError(toErrorMessage(err));
		} finally {
			setBusy(false);
		}
	};

	return (
		<div className="p-8 lg:p-10">
			<div className="mx-auto max-w-5xl space-y-8">
				<div>
					<p className="text-sm font-medium uppercase tracking-[0.2em] text-emerald-400">Configuration</p>
					<h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">Asset classes</h1>
					<p className="mt-3 text-zinc-400">
						Manage asset classes, allocation targets, and monthly market z-scores in one place.
					</p>
				</div>

				{error ? (
					<p className="rounded-lg border border-red-500/30 bg-red-950/40 px-4 py-3 text-sm text-red-200">
						{error}
					</p>
				) : null}
				{message ? (
					<p className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-200">
						{message}
					</p>
				) : null}

				<section className="rounded-xl border border-white/10 bg-zinc-950/40 p-4">
					<div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
						<div>
							<h2 className="text-lg font-medium text-white">Targets and class management</h2>
							<p className="mt-1 text-sm text-zinc-500">
								Targets must total 100% before they can be saved.
							</p>
						</div>
						<p className="text-sm text-zinc-500">
							Draft total:{" "}
							<span
								className={
									Math.abs(targetDraftTotal - 100) <= 0.001
										? "text-emerald-300"
										: "text-amber-300"
								}
							>
								{formatPercent(targetDraftTotal)}
							</span>
						</p>
					</div>

					<div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
						<div className="flex-1">
							<InputLabel htmlFor="new-asset-class">Add asset class</InputLabel>
							<TextInput
								id="new-asset-class"
								value={newAssetClassName}
								onChange={setNewAssetClassName}
								placeholder="e.g. Private Equity"
								disabled={loading || busy}
							/>
						</div>
						<PrimaryButton
							onPress={() => void handleAddAssetClass()}
							disabled={loading || busy || !newAssetClassName.trim()}
						>
							Add class
						</PrimaryButton>
					</div>

					<div className="mt-4 overflow-hidden rounded-xl border border-white/10">
						<div className="overflow-x-auto">
							<table className="w-full min-w-[760px] border-collapse text-left text-sm">
								<thead>
									<tr className="border-b border-white/10 bg-zinc-950/60 text-xs uppercase tracking-wide text-zinc-500">
										<th className="px-4 py-3 font-medium">Class</th>
										<th className="px-4 py-3 font-medium text-right">Positions</th>
										<th className="px-4 py-3 font-medium text-right">Current value</th>
										<th className="px-4 py-3 font-medium text-right">Current %</th>
										<th className="px-4 py-3 font-medium text-right">Target %</th>
										<th className="px-4 py-3 font-medium text-right">Actions</th>
									</tr>
								</thead>
								<tbody>
									{assetClasses.map((assetClass) => {
										const currentRow =
											portfolioRows.find((row) => row.assetClassId === assetClass.id) ?? null;
										return (
											<tr
												key={assetClass.id}
												className="border-b border-white/5 text-zinc-200 last:border-0"
											>
												<td className="px-4 py-3 font-medium text-white">{assetClass.name}</td>
												<td className="px-4 py-3 text-right tabular-nums text-zinc-400">
													{currentRow?.positionCount ?? 0}
												</td>
												<td className="px-4 py-3 text-right tabular-nums">
													{formatMoney(currentRow?.currentValue ?? 0)}
												</td>
												<td className="px-4 py-3 text-right tabular-nums text-zinc-400">
													{formatPercent(currentRow?.currentPercent ?? 0)}
												</td>
												<td className="px-4 py-3">
													<div className="ml-auto w-28">
														<TextInput
															type="number"
															value={targetDrafts[assetClass.id] ?? "0"}
															onChange={(value) =>
																setTargetDrafts((prev) => ({
																	...prev,
																	[assetClass.id]: value,
																}))
															}
															disabled={loading || busy}
														/>
													</div>
												</td>
												<td className="px-4 py-3 text-right">
													<div className="flex justify-end gap-2">
														<SecondaryButton
															onPress={() => openRenameModal(assetClass)}
															disabled={loading || busy}
															className="p-2"
														>
															<Pencil className="size-4" />
															<span className="sr-only">Rename asset class</span>
														</SecondaryButton>
														<SecondaryButton
															onPress={() => openDeleteModal(assetClass)}
															disabled={loading || busy}
															className="border-rose-500/40 p-2 text-rose-300 hover:border-rose-400/50 hover:bg-rose-950/40"
														>
															<Trash2 className="size-4" />
															<span className="sr-only">Remove asset class</span>
														</SecondaryButton>
													</div>
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
					</div>

					<div className="mt-4 flex justify-end">
						<PrimaryButton
							onPress={() => void handleSaveTargets()}
							disabled={loading || busy || assetClasses.length === 0}
						>
							Save targets
						</PrimaryButton>
					</div>
				</section>

			<section className="rounded-2xl border border-white/10 bg-white/3 p-6">
				<div>
					<h2 className="text-lg font-medium text-white">Monthly z-scores</h2>
					<p className="mt-1 text-sm text-zinc-500">
						Generate z-scores with an AI model, paste the full JSON response, then save.
						{recordPeriod.firstMonth && recordPeriod.lastMonth
							? ` Record period: ${recordPeriod.firstMonth} to ${recordPeriod.lastMonth}.`
							: " No snapshot records yet."}
					</p>
				</div>

				<div className="mt-4">
					<SecondaryButton
						onPress={() => void handleCopyPrompt()}
						disabled={loading || busy || assetClasses.length === 0}
					>
						Copy AI prompt
					</SecondaryButton>
				</div>

				<div className="mt-4">
					<InputLabel htmlFor="market-json">Paste AI JSON response</InputLabel>
					<textarea
						id="market-json"
						value={marketJson}
						onChange={(event) => setMarketJson(event.target.value)}
						placeholder="Paste the full JSON response here..."
						disabled={loading || busy || assetClasses.length === 0}
						className="mt-2 min-h-48 w-full rounded-lg border border-white/10 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 shadow-inner transition-colors focus:border-emerald-500/50 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-50"
					/>
					<div className="mt-3">
						<PrimaryButton
							onPress={() => handleParseMarketJson()}
							disabled={loading || busy || assetClasses.length === 0 || marketJson.trim() === ""}
						>
							Parse & fill
						</PrimaryButton>
					</div>
				</div>

				{marketError ? (
					<p className="mt-4 rounded-lg border border-red-500/30 bg-red-950/40 px-4 py-3 text-sm text-red-200">
						{marketError}
					</p>
				) : null}
				{marketMessage ? (
					<p className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-200">
						{marketMessage}
					</p>
				) : null}

				{importedMarketSeries ? (
					<div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-950/20 px-4 py-3">
						<p className="text-sm text-amber-200">
							{importedMarketSeries.length} months imported ({importedMarketSeries[0]?.month} to{" "}
							{importedMarketSeries[importedMarketSeries.length - 1]?.month}) — unsaved
						</p>
						<div className="flex gap-2">
							<SecondaryButton
								onPress={() => {
									setImportedMarketSeries(null);
									setMarketMessage(null);
									setMarketError(null);
								}}
								disabled={busy}
							>
								Discard
							</SecondaryButton>
							<PrimaryButton
								onPress={() => void handleSaveMarketMetrics()}
								disabled={loading || busy}
							>
								{busy ? "Saving..." : `Save all ${importedMarketSeries.length} months`}
							</PrimaryButton>
						</div>
					</div>
				) : null}

				{assetClasses.length > 0 ? (
					<div className="mt-6">
						<div className="flex items-end gap-4">
							<div>
								<InputLabel htmlFor="chart-asset-class">Asset class</InputLabel>
								<select
									id="chart-asset-class"
									value={chartAssetClassId ?? ""}
									onChange={(e) => setChartAssetClassId(e.target.value || null)}
									disabled={loading || busy}
									className="mt-1 block rounded-lg border border-white/10 bg-zinc-900/80 px-3 py-2 text-sm text-zinc-100 shadow-inner transition-colors focus:border-emerald-500/50 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-50"
								>
									{assetClasses.map((ac) => (
										<option key={ac.id} value={ac.id}>
											{ac.name}
										</option>
									))}
								</select>
							</div>
						</div>

						{chartData.length > 0 ? (
							<div className="mt-4">
								<div className="h-[360px] w-full">
									<ResponsiveContainer width="100%" height="100%">
										<LineChart data={chartData} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
											<CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
											<XAxis
												dataKey="month"
												tick={{ fill: "#a1a1aa", fontSize: 11 }}
												tickLine={false}
												axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
											/>
											<YAxis
												domain={chartYDomain}
												tick={{ fill: "#a1a1aa", fontSize: 11 }}
												tickLine={false}
												axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
												tickFormatter={(v: number) => v.toFixed(1)}
											/>
											<Tooltip
												contentStyle={{
													backgroundColor: "#18181b",
													border: "1px solid rgba(255,255,255,0.1)",
													borderRadius: "0.5rem",
													fontSize: "0.8125rem",
												}}
												labelStyle={{ color: "#a1a1aa" }}
												formatter={(value) => [typeof value === "number" ? value.toFixed(2) : String(value ?? ""), "Z-score"]}
											/>
											<ReferenceArea y1={chartYDomain[0]} y2={-2} fill="#22c55e" fillOpacity={0.12} />
											<ReferenceArea y1={-2} y2={-1} fill="#22c55e" fillOpacity={0.05} />
											<ReferenceArea y1={1} y2={2} fill="#ef4444" fillOpacity={0.05} />
											<ReferenceArea y1={2} y2={chartYDomain[1]} fill="#ef4444" fillOpacity={0.12} />
											<ReferenceLine y={0} stroke="rgba(255,255,255,0.2)" strokeDasharray="3 3" />
											<Line
												dataKey="zScore"
												stroke="#34d399"
												strokeWidth={2}
												dot={false}
												activeDot={{ r: 4, fill: "#34d399" }}
											/>
										</LineChart>
									</ResponsiveContainer>
								</div>
								<div className="mt-2 flex justify-center gap-5 text-xs text-zinc-500">
									<span className="flex items-center gap-1.5">
										<span className="inline-block size-2.5 rounded-sm bg-emerald-500/40" />
										Cheap (z &lt; −1)
									</span>
									<span className="text-zinc-600">Neutral</span>
									<span className="flex items-center gap-1.5">
										<span className="inline-block size-2.5 rounded-sm bg-red-500/40" />
										Expensive (z &gt; 1)
									</span>
								</div>
							</div>
						) : (
							<div className="mt-4 rounded-2xl border border-dashed border-white/15 bg-white/2 p-6 text-sm text-zinc-500">
								No z-score data saved yet for this asset class.
							</div>
						)}
					</div>
				) : null}
			</section>
			</div>

			<ModalWrapper
				isOpen={renameTarget !== null}
				onClose={closeRenameModal}
				title="Rename asset class"
			>
				<div className="flex flex-col gap-4">
					<div>
						<InputLabel htmlFor="rename-asset-class">Name</InputLabel>
						<TextInput
							id="rename-asset-class"
							value={renameDraftName}
							onChange={setRenameDraftName}
							placeholder="Asset class name"
							disabled={loading || busy}
						/>
					</div>
					{renameError ? (
						<p className="rounded-lg border border-red-500/30 bg-red-950/40 px-4 py-3 text-sm text-red-200">
							{renameError}
						</p>
					) : null}
					<div className="flex justify-end gap-2">
						<SecondaryButton onPress={closeRenameModal} disabled={loading || busy}>
							Cancel
						</SecondaryButton>
						<PrimaryButton
							onPress={() => void handleRenameAssetClass()}
							disabled={loading || busy || !renameDraftName.trim()}
						>
							{busy ? "Saving..." : "Save"}
						</PrimaryButton>
					</div>
				</div>
			</ModalWrapper>
			<ModalWrapper
				isOpen={deleteTarget !== null}
				onClose={closeDeleteModal}
				title="Remove asset class"
			>
				<div className="flex flex-col gap-4">
					<p className="text-sm text-zinc-300">
						Are you sure you want to remove{" "}
						<span className="font-semibold text-white">{deleteTarget?.name}</span>? This action cannot
						be undone.
					</p>
					<div className="flex justify-end gap-2">
						<SecondaryButton onPress={closeDeleteModal} disabled={loading || busy}>
							Cancel
						</SecondaryButton>
						<PrimaryButton
							onPress={() => void handleDeleteAssetClass()}
							disabled={loading || busy || deleteTarget === null}
							className="bg-rose-600 hover:bg-rose-500 focus-visible:ring-rose-500/60"
						>
							{busy ? "Removing..." : "Remove"}
						</PrimaryButton>
					</div>
				</div>
			</ModalWrapper>
		</div>
	);
};
