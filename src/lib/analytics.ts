import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import type {
	AllocationTarget,
	AssetClass,
	PeriodMonth,
	Position,
	Snapshot,
	Timeframe,
} from "./types";

dayjs.extend(customParseFormat);

export type CostBasisByPosition = Record<string, number>;

export const computeCostBasisByPosition = (snapshots: Snapshot[]): CostBasisByPosition => {
	const out: CostBasisByPosition = {};
	for (const s of snapshots) {
		const prev = out[s.positionId] ?? 0;
		out[s.positionId] = prev + (s.added - s.removed);
	}
	return out;
};

export const computeLatestSnapshotMap = (snapshots: Snapshot[]): Map<string, Snapshot> => {
	const map = new Map<string, Snapshot>();
	for (const s of snapshots) {
		const cur = map.get(s.positionId);
		if (!cur || s.month > cur.month) {
			map.set(s.positionId, s);
		}
	}
	return map;
};

/** ROI as decimal (e.g. 0.12 = +12%). Null when cost basis is zero. */
export const computeROI = (currentValue: number, costBasis: number): number | null => {
	if (costBasis === 0) {
		return null;
	}
	return (currentValue - costBasis) / costBasis;
};

export type PositionMetricRow = {
	positionId: string;
	name: string;
	type: Position["type"];
	latestValue: number;
	costBasis: number;
	roi: number | null;
};

export const computePositionMetrics = (
	positions: Position[],
	snapshots: Snapshot[]
): PositionMetricRow[] => {
	const basis = computeCostBasisByPosition(snapshots);
	const latest = computeLatestSnapshotMap(snapshots);
	return positions.map((p) => {
		const snap = latest.get(p.id);
		const latestValue = snap?.value ?? 0;
		const costBasis = basis[p.id] ?? 0;
		return {
			positionId: p.id,
			name: p.name,
			type: p.type,
			latestValue,
			costBasis,
			roi: computeROI(latestValue, costBasis),
		};
	});
};

const positionMap = (positions: Position[]): Map<string, Position> =>
	new Map(positions.map((p) => [p.id, p]));

/** Net worth per month: sum(asset values) − sum(liability values) for snapshots in that month. */
export const aggregateNetWorthByMonth = (
	positions: Position[],
	snapshots: Snapshot[]
): Record<PeriodMonth, number> => {
	const pmap = positionMap(positions);
	const out: Record<PeriodMonth, number> = {};
	for (const s of snapshots) {
		const p = pmap.get(s.positionId);
		if (!p) {
			continue;
		}
		const sign = p.type === "asset" ? 1 : -1;
		const prev = out[s.month] ?? 0;
		out[s.month] = prev + sign * s.value;
	}
	return out;
};

/** Per month, per position: snapshot value for rows present in that month (no forward-fill). */
export const aggregatePositionValuesByMonth = (
	positions: Position[],
	snapshots: Snapshot[]
): Record<PeriodMonth, Record<string, number>> => {
	const ids = new Set(positions.map((p) => p.id));
	const out: Record<PeriodMonth, Record<string, number>> = {};
	for (const s of snapshots) {
		if (!ids.has(s.positionId)) {
			continue;
		}
		if (!out[s.month]) {
			out[s.month] = {};
		}
		out[s.month][s.positionId] = s.value;
	}
	return out;
};

export type TotalsFromLatest = {
	totalAssets: number;
	totalLiabilities: number;
	netWorth: number;
};

export type PortfolioAllocationRow = {
	assetClassId: string | null;
	name: string;
	currentValue: number;
	currentPercent: number;
	targetPercent: number;
	percentGap: number;
	valueGap: number;
	positionCount: number;
	zScore: number | null;
	dcaPercent: number;
};

export const computeTotalsFromLatest = (
	positions: Position[],
	snapshots: Snapshot[]
): TotalsFromLatest => {
	const pmap = positionMap(positions);
	const latest = computeLatestSnapshotMap(snapshots);
	let totalAssets = 0;
	let totalLiabilities = 0;
	for (const [positionId, snap] of latest) {
		const p = pmap.get(positionId);
		if (!p) {
			continue;
		}
		if (p.type === "asset") {
			totalAssets += snap.value;
		} else {
			totalLiabilities += snap.value;
		}
	}
	return {
		totalAssets,
		totalLiabilities,
		netWorth: totalAssets - totalLiabilities,
	};
};

export const computePortfolioAllocationRows = (
	positions: Position[],
	snapshots: Snapshot[],
	assetClasses: AssetClass[],
	allocationTargets: AllocationTarget[],
	zScoreByAssetClassId?: Map<string, number>,
): PortfolioAllocationRow[] => {
	const latestSnapshots = computeLatestSnapshotMap(snapshots);
	const targetPercentByAssetClassId = new Map(
		allocationTargets.map((target) => [target.assetClassId, target.targetPercent]),
	);
	const currentValueByAssetClassId = new Map<string | null, number>();
	const positionCountByAssetClassId = new Map<string | null, number>();

	for (const position of positions) {
		if (position.type !== "asset") {
			continue;
		}
		const assetClassId = position.assetClassId ?? null;
		const currentValue = latestSnapshots.get(position.id)?.value ?? 0;
		currentValueByAssetClassId.set(
			assetClassId,
			(currentValueByAssetClassId.get(assetClassId) ?? 0) + currentValue,
		);
		positionCountByAssetClassId.set(
			assetClassId,
			(positionCountByAssetClassId.get(assetClassId) ?? 0) + 1,
		);
	}

	const totalAssets = Array.from(currentValueByAssetClassId.values()).reduce((sum, value) => sum + value, 0);
	const rows: PortfolioAllocationRow[] = assetClasses.map((assetClass) => {
		const currentValue = currentValueByAssetClassId.get(assetClass.id) ?? 0;
		const targetPercent = targetPercentByAssetClassId.get(assetClass.id) ?? 0;
		const currentPercent = totalAssets === 0 ? 0 : (currentValue / totalAssets) * 100;
		const valueGap = (totalAssets * targetPercent) / 100 - currentValue;
		return {
			assetClassId: assetClass.id,
			name: assetClass.name,
			currentValue,
			currentPercent,
			targetPercent,
			percentGap: targetPercent - currentPercent,
			valueGap,
			positionCount: positionCountByAssetClassId.get(assetClass.id) ?? 0,
			zScore: zScoreByAssetClassId?.get(assetClass.id) ?? null,
			dcaPercent: 0,
		};
	});

	const unclassifiedValue = currentValueByAssetClassId.get(null) ?? 0;
	const unclassifiedCount = positionCountByAssetClassId.get(null) ?? 0;
	if (unclassifiedCount > 0 || unclassifiedValue > 0) {
		rows.push({
			assetClassId: null,
			name: "Unclassified",
			currentValue: unclassifiedValue,
			currentPercent: totalAssets === 0 ? 0 : (unclassifiedValue / totalAssets) * 100,
			targetPercent: 0,
			percentGap: totalAssets === 0 ? 0 : -(unclassifiedValue / totalAssets) * 100,
			valueGap: -unclassifiedValue,
			positionCount: unclassifiedCount,
			zScore: null,
			dcaPercent: 0,
		});
	}

	const eligibleRows = rows.filter((row) => row.assetClassId !== null);
	if (eligibleRows.length === 0) return rows;

	const gaps = eligibleRows.map((row) => row.percentGap);
	const minGap = Math.min(...gaps);
	const maxGap = Math.max(...gaps);
	const gapRange = maxGap - minGap;
	const uniform = 1 / eligibleRows.length;

	const hasZScores = eligibleRows.some((row) => row.zScore !== null);
	const zScores = eligibleRows.map((row) => row.zScore ?? 0);
	const minZ = Math.min(...zScores);
	const maxZ = Math.max(...zScores);
	const zRange = maxZ - minZ;

	const dcaByAssetClassId = new Map<string, number>();
	let totalCombined = 0;
	for (let i = 0; i < eligibleRows.length; i++) {
		const allocNorm = gapRange > 0 ? (gaps[i] - minGap) / gapRange : uniform;
		const valNorm = hasZScores && zRange > 0 ? (maxZ - zScores[i]) / zRange : uniform;
		const allocWeight = hasZScores ? 0.5 : 1.0;
		const valWeight = hasZScores ? 0.5 : 0.0;
		const combined = allocWeight * allocNorm + valWeight * valNorm;
		dcaByAssetClassId.set(eligibleRows[i].assetClassId!, combined);
		totalCombined += combined;
	}

	return rows.map((row) => {
		const combined = dcaByAssetClassId.get(row.assetClassId ?? "");
		if (combined === undefined || totalCombined <= 0) return row;
		return { ...row, dcaPercent: (combined / totalCombined) * 100 };
	});
};

export type MonthValuePoint = {
	month: PeriodMonth;
	value: number;
};

export type MonthOverMonthPoint = MonthValuePoint & {
	previousValue: number | null;
	change: number | null;
	changeRatio: number | null;
};

export const computeMonthOverMonth = (series: MonthValuePoint[]): MonthOverMonthPoint[] => {
	const sorted = [...series].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
	return sorted.map((pt, i) => {
		const prev = i > 0 ? sorted[i - 1] : null;
		const previousValue = prev?.value ?? null;
		if (previousValue === null) {
			return { ...pt, previousValue: null, change: null, changeRatio: null };
		}
		const change = pt.value - previousValue;
		const changeRatio =
			previousValue === 0 ? null : (pt.value - previousValue) / previousValue;
		return { ...pt, previousValue, change, changeRatio };
	});
};

const addMonthsToPeriod = (m: PeriodMonth, delta: number): PeriodMonth => {
	const parsed = dayjs(m, "YYYY-MM", true);
	if (!parsed.isValid()) {
		return m;
	}
	return parsed.add(delta, "month").format("YYYY-MM");
};

const timeframeStartMonth = (latestMonth: PeriodMonth, tf: Timeframe): PeriodMonth | null => {
	if (tf === "all") {
		return null;
	}
	const back =
		tf === "3m" ? -2 : tf === "6m" ? -5 : tf === "1y" ? -11 : tf === "3y" ? -35 : 0;
	return addMonthsToPeriod(latestMonth, back);
};

/** Keeps months from the first calendar month in the window through latest (inclusive). Series should be monthly points. */
export const filterByTimeframe = (
	series: MonthValuePoint[],
	tf: Timeframe
): MonthValuePoint[] => {
	if (tf === "all" || series.length === 0) {
		return [...series].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
	}
	const sorted = [...series].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
	const latestMonth = sorted[sorted.length - 1].month;
	const start = timeframeStartMonth(latestMonth, tf);
	if (!start) {
		return sorted;
	}
	return sorted.filter((p) => p.month >= start);
};

export type TagMatchMode = "any" | "all";

/** Empty `tags` returns all positions. */
export const filterPositionsByTags = (
	positions: Position[],
	tags: string[],
	mode: TagMatchMode = "all"
): Position[] => {
	if (tags.length === 0) {
		return positions.slice();
	}
	const norm = tags.map((t) => t.trim()).filter(Boolean);
	if (norm.length === 0) {
		return positions.slice();
	}
	return positions.filter((p) => {
		if (mode === "any") {
			return norm.some((t) => p.tags.includes(t));
		}
		return norm.every((t) => p.tags.includes(t));
	});
};
