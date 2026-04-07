export type PositionType = "asset" | "liability";
export type PositionStatus = "open" | "closed";
export type PeriodMonth = string;
export type Timeframe = "3m" | "6m" | "1y" | "3y" | "all";

export type Position = {
	id: string;
	name: string;
	type: PositionType;
	assetClassId: string | null;
	tags: string[];
	status: PositionStatus;
	createdAt: string;
	closedAt: string | null;
	updatedAt: string;
};

export type NewPositionInput = {
	name: string;
	type: PositionType;
	assetClassId?: string | null;
	tags?: string[];
};

export type UpdatePositionInput = {
	id: string;
	name?: string;
	type?: PositionType;
	assetClassId?: string | null;
	tags?: string[];
};

export type AssetClass = {
	id: string;
	name: string;
	sortOrder: number;
	createdAt: string;
	updatedAt: string;
};

export type AllocationTarget = {
	assetClassId: string;
	targetPercent: number;
	updatedAt: string;
};

export type Snapshot = {
	id: number;
	positionId: string;
	month: PeriodMonth;
	value: number;
	added: number;
	removed: number;
};

export type SnapshotUpsertRow = {
	positionId: string;
	value: number;
	added: number;
	removed: number;
};

export type MonthlyMarketMetric = {
	id: number;
	month: PeriodMonth;
	assetClassId: string;
	metricValue: number;
	meanWindow: number;
	stdWindow: number;
	zScore: number;
	updatedAt: string;
};

export type MonthlyMarketMetricUpsertRow = {
	assetClassId: string;
	metricValue: number;
	meanWindow: number;
	stdWindow: number;
	zScore: number;
};

export type MonthlyMarketMetricPromptResult = {
	assetClassId: string;
	assetClassName: string;
	metricValue: number;
	meanWindow: number;
	stdWindow: number;
	zScore: number;
};

export type MonthlyMarketMetricPromptMonth = {
	month: PeriodMonth;
	results: MonthlyMarketMetricPromptResult[];
};

export type MonthlyMarketMetricPromptResponse = {
	startMonth: PeriodMonth;
	endMonth: PeriodMonth;
	windowMonths: number;
	months: MonthlyMarketMetricPromptMonth[];
};
