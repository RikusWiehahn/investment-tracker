import Database from "@tauri-apps/plugin-sql";
import dayjs from "dayjs";
import type {
	AllocationTarget,
	AssetClass,
	MonthlyMarketMetric,
	MonthlyMarketMetricUpsertRow,
	NewPositionInput,
	PeriodMonth,
	Position,
	PositionStatus,
	PositionType,
	Snapshot,
	SnapshotUpsertRow,
	UpdatePositionInput,
} from "./types";

const APP_DATABASE_URL = "sqlite:finance-tracker-v2.db";

let _db: Database | null = null;

/** Returns the single shared DB connection, opening it once on first call. */
export const getDb = async (): Promise<Database> => {
	if (!_db) {
		_db = await Database.load(APP_DATABASE_URL);
	}
	return _db;
};

/** Tauri throws plain strings from Rust, not Error instances. Normalise to a message string. */
export const toErrorMessage = (err: unknown): string => {
	if (err instanceof Error) return err.message;
	if (typeof err === "string") return err;
	try {
		return JSON.stringify(err);
	} catch {
		return "Unknown error";
	}
};

const nowIso = (): string => dayjs().toISOString();

const isRecord = (v: unknown): v is Record<string, unknown> =>
	v !== null && typeof v === "object" && !Array.isArray(v);

const isPositionType = (v: unknown): v is PositionType =>
	v === "asset" || v === "liability";

const isPositionStatus = (v: unknown): v is PositionStatus => v === "open" || v === "closed";

const parseTags = (value: string): string[] => {
	try {
		const parsed = JSON.parse(value);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter((tag) => typeof tag === "string");
	} catch {
		return [];
	}
};

const reqString = (row: Record<string, unknown>, key: string): string => {
	const v = row[key];
	if (typeof v === "string") return v;
	throw new Error(`Invalid or missing string column "${key}"`);
};

const optString = (row: Record<string, unknown>, key: string): string | null => {
	const v = row[key];
	if (v === null || v === undefined) return null;
	if (typeof v === "string") return v;
	throw new Error(`Invalid column "${key}"`);
};

const reqNumber = (row: Record<string, unknown>, key: string): number => {
	const v = row[key];
	if (typeof v === "number" && Number.isFinite(v)) return v;
	throw new Error(`Invalid or missing number column "${key}"`);
};

const rowToPosition = (row: Record<string, unknown>): Position => {
	const positionType = row.type;
	const status = row.status;
	if (!isPositionType(positionType)) throw new Error('Invalid value for column "type"');
	if (!isPositionStatus(status)) throw new Error('Invalid value for column "status"');
	return {
		id: reqString(row, "id"),
		name: reqString(row, "name"),
		type: positionType,
		assetClassId: optString(row, "asset_class_id"),
		tags: parseTags(reqString(row, "tags")),
		status,
		createdAt: reqString(row, "created_at"),
		closedAt: optString(row, "closed_at"),
		updatedAt: reqString(row, "updated_at"),
	};
};

const rowToAssetClass = (row: Record<string, unknown>): AssetClass => ({
	id: reqString(row, "id"),
	name: reqString(row, "name"),
	sortOrder: reqNumber(row, "sort_order"),
	createdAt: reqString(row, "created_at"),
	updatedAt: reqString(row, "updated_at"),
});

const rowToAllocationTarget = (row: Record<string, unknown>): AllocationTarget => ({
	assetClassId: reqString(row, "asset_class_id"),
	targetPercent: reqNumber(row, "target_percent"),
	updatedAt: reqString(row, "updated_at"),
});

const rowToSnapshot = (row: Record<string, unknown>): Snapshot => ({
	id: reqNumber(row, "id"),
	positionId: reqString(row, "position_id"),
	month: reqString(row, "month"),
	value: reqNumber(row, "value"),
	added: reqNumber(row, "added"),
	removed: reqNumber(row, "removed"),
});

const rowToMonthlyMarketMetric = (row: Record<string, unknown>): MonthlyMarketMetric => ({
	id: reqNumber(row, "id"),
	month: reqString(row, "month"),
	assetClassId: reqString(row, "asset_class_id"),
	metricValue: reqNumber(row, "metric_value"),
	meanWindow: reqNumber(row, "mean_window"),
	stdWindow: reqNumber(row, "std_window"),
	zScore: reqNumber(row, "z_score"),
	updatedAt: reqString(row, "updated_at"),
});

const mapRows = <T>(raw: unknown, mapper: (row: Record<string, unknown>) => T): T[] => {
	if (!Array.isArray(raw)) throw new Error("Expected an array of result rows");
	return raw.map((item) => {
		if (!isRecord(item)) throw new Error("Expected each row to be a record");
		return mapper(item);
	});
};

export const getPositions = async (): Promise<Position[]> => {
	const db = await getDb();
	const raw = await db.select(
		`SELECT id, name, type, asset_class_id, tags, status, created_at, closed_at, updated_at
		FROM positions
		ORDER BY name COLLATE NOCASE ASC`,
	);
	return mapRows(raw, rowToPosition);
};

export const createPosition = async (input: NewPositionInput): Promise<string> => {
	const db = await getDb();
	const id = crypto.randomUUID();
	const createdAt = nowIso();
	await db.execute(
		`INSERT INTO positions (id, name, type, asset_class_id, tags, status, created_at, closed_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, 'open', $6, NULL, $7)`,
		[
			id,
			input.name,
			input.type,
			input.type === "asset" ? (input.assetClassId ?? null) : null,
			JSON.stringify(input.tags ?? []),
			createdAt,
			createdAt,
		],
	);
	return id;
};

export const updatePosition = async (input: UpdatePositionInput): Promise<void> => {
	const db = await getDb();
	const parts: string[] = [];
	const values: unknown[] = [];
	let n = 1;

	const pushSet = (column: string, value: unknown) => {
		parts.push(`${column} = $${n}`);
		values.push(value);
		n += 1;
	};

	if (input.name !== undefined) pushSet("name", input.name);
	if (input.type !== undefined) pushSet("type", input.type);
	if (input.assetClassId !== undefined) {
		pushSet("asset_class_id", input.assetClassId);
	} else if (input.type === "liability") {
		pushSet("asset_class_id", null);
	}
	if (input.tags !== undefined) pushSet("tags", JSON.stringify(input.tags));

	pushSet("updated_at", nowIso());
	values.push(input.id);

	await db.execute(`UPDATE positions SET ${parts.join(", ")} WHERE id = $${n}`, values);
};

export const getAssetClasses = async (): Promise<AssetClass[]> => {
	const db = await getDb();
	const raw = await db.select(
		`SELECT id, name, sort_order, created_at, updated_at
		FROM asset_classes
		ORDER BY name COLLATE NOCASE ASC`,
	);
	return mapRows(raw, rowToAssetClass);
};

export const createAssetClass = async (name: string): Promise<string> => {
	const db = await getDb();
	const id = crypto.randomUUID();
	const timestamp = nowIso();
	const raw = await db.select("SELECT COALESCE(MAX(sort_order), 0) + 1 AS next_sort_order FROM asset_classes");
	const firstRow = Array.isArray(raw) ? raw[0] : null;
	if (!isRecord(firstRow)) {
		throw new Error("Could not determine next asset class sort order");
	}
	const sortOrder = reqNumber(firstRow, "next_sort_order");
	await db.execute(
		`INSERT INTO asset_classes (id, name, sort_order, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5)`,
		[id, name.trim(), sortOrder, timestamp, timestamp],
	);
	await db.execute(
		`INSERT INTO allocation_targets (asset_class_id, target_percent, updated_at)
		VALUES ($1, 0, $2)`,
		[id, timestamp],
	);
	return id;
};

export const renameAssetClass = async (id: string, name: string): Promise<void> => {
	const nextName = name.trim();
	if (!nextName) {
		throw new Error("Asset class name cannot be empty.");
	}
	const db = await getDb();
	await db.execute(
		`UPDATE asset_classes
		SET name = $1, updated_at = $2
		WHERE id = $3`,
		[nextName, nowIso(), id],
	);
};

export const deleteAssetClass = async (id: string): Promise<void> => {
	const db = await getDb();
	const raw = await db.select(
		"SELECT COUNT(*) AS assigned_count FROM positions WHERE asset_class_id = $1",
		[id],
	);
	const firstRow = Array.isArray(raw) ? raw[0] : null;
	if (!isRecord(firstRow)) {
		throw new Error("Could not verify asset class usage");
	}
	const assignedCount = reqNumber(firstRow, "assigned_count");
	if (assignedCount > 0) {
		throw new Error("Reassign positions before deleting this asset class.");
	}
	await db.execute("DELETE FROM allocation_targets WHERE asset_class_id = $1", [id]);
	await db.execute("DELETE FROM asset_classes WHERE id = $1", [id]);
};

export const getAllocationTargets = async (): Promise<AllocationTarget[]> => {
	const db = await getDb();
	const raw = await db.select(
		`SELECT asset_class_id, target_percent, updated_at
		FROM allocation_targets
		ORDER BY asset_class_id ASC`,
	);
	return mapRows(raw, rowToAllocationTarget);
};

export const upsertAllocationTargets = async (
	targets: { assetClassId: string; targetPercent: number }[],
): Promise<void> => {
	const db = await getDb();
	const updatedAt = nowIso();
	for (const target of targets) {
		await db.execute(
			`INSERT INTO allocation_targets (asset_class_id, target_percent, updated_at)
			VALUES ($1, $2, $3)
			ON CONFLICT (asset_class_id) DO UPDATE SET
				target_percent = excluded.target_percent,
				updated_at = excluded.updated_at`,
			[target.assetClassId, target.targetPercent, updatedAt],
		);
	}
};

/** Removes the position and all its snapshots (explicit snapshot delete so it works even if foreign_keys is off on the connection). */
export const deletePosition = async (id: string): Promise<void> => {
	const db = await getDb();
	await db.execute("DELETE FROM snapshots WHERE position_id = $1", [id]);
	await db.execute("DELETE FROM positions WHERE id = $1", [id]);
};

export const setPositionStatus = async (
	id: string,
	status: PositionStatus,
	closedAt?: string | null,
): Promise<void> => {
	const db = await getDb();
	const updatedAt = nowIso();
	if (status === "closed") {
		const close = closedAt ?? updatedAt;
		await db.execute(
			"UPDATE positions SET status = $1, closed_at = $2, updated_at = $3 WHERE id = $4",
			[status, close, updatedAt, id],
		);
	} else {
		await db.execute(
			"UPDATE positions SET status = $1, closed_at = NULL, updated_at = $2 WHERE id = $3",
			[status, updatedAt, id],
		);
	}
};

export const getSnapshots = async (): Promise<Snapshot[]> => {
	const db = await getDb();
	const raw = await db.select(
		`SELECT id, position_id, month, value, added, removed
		FROM snapshots
		ORDER BY month ASC, position_id ASC`,
	);
	return mapRows(raw, rowToSnapshot);
};

export const getSnapshotsByMonth = async (month: PeriodMonth): Promise<Snapshot[]> => {
	const db = await getDb();
	const raw = await db.select(
		`SELECT id, position_id, month, value, added, removed
		FROM snapshots
		WHERE month = $1
		ORDER BY position_id ASC`,
		[month],
	);
	return mapRows(raw, rowToSnapshot);
};

export const getLatestSnapshots = async (): Promise<Snapshot[]> => {
	const db = await getDb();
	const raw = await db.select(
		`SELECT s.id, s.position_id, s.month, s.value, s.added, s.removed
		FROM snapshots s
		INNER JOIN (
			SELECT position_id, MAX(month) AS max_month
			FROM snapshots
			GROUP BY position_id
		) m ON m.position_id = s.position_id AND m.max_month = s.month
		ORDER BY s.position_id ASC`,
	);
	return mapRows(raw, rowToSnapshot);
};

export const getSnapshotMonthRange = async (): Promise<{
	firstMonth: PeriodMonth | null;
	lastMonth: PeriodMonth | null;
}> => {
	const db = await getDb();
	const raw = await db.select(
		`SELECT MIN(month) AS first_month, MAX(month) AS last_month
		FROM snapshots`,
	);
	const firstRow = Array.isArray(raw) ? raw[0] : null;
	if (!isRecord(firstRow)) {
		throw new Error("Could not determine snapshot month range");
	}
	return {
		firstMonth: optString(firstRow, "first_month"),
		lastMonth: optString(firstRow, "last_month"),
	};
};

export const getMonthlyMarketMetricsByMonth = async (
	month: PeriodMonth,
): Promise<MonthlyMarketMetric[]> => {
	const db = await getDb();
	const raw = await db.select(
		`SELECT id, month, asset_class_id, metric_value, mean_window, std_window, z_score, updated_at
		FROM monthly_market_metrics
		WHERE month = $1
		ORDER BY asset_class_id ASC`,
		[month],
	);
	return mapRows(raw, rowToMonthlyMarketMetric);
};

export const batchUpsertSnapshotsForMonth = async (
	month: PeriodMonth,
	rows: SnapshotUpsertRow[],
): Promise<void> => {
	if (rows.length === 0) return;
	const db = await getDb();
	const chunks: string[] = [];
	const flat: unknown[] = [];
	let p = 1;
	for (const r of rows) {
		chunks.push(`($${p}, $${p + 1}, $${p + 2}, $${p + 3}, $${p + 4})`);
		flat.push(r.positionId, month, r.value, r.added, r.removed);
		p += 5;
	}
	const sql = `
INSERT INTO snapshots (position_id, month, value, added, removed)
VALUES ${chunks.join(", ")}
ON CONFLICT (position_id, month) DO UPDATE SET
	value = excluded.value,
	added = excluded.added,
	removed = excluded.removed
`;
	await db.execute(sql, flat);
};

export const batchUpsertMonthlyMarketMetrics = async (
	month: PeriodMonth,
	rows: MonthlyMarketMetricUpsertRow[],
): Promise<void> => {
	if (rows.length === 0) return;
	const db = await getDb();
	const updatedAt = nowIso();
	const chunks: string[] = [];
	const flat: unknown[] = [];
	let p = 1;
	for (const row of rows) {
		chunks.push(`($${p}, $${p + 1}, $${p + 2}, $${p + 3}, $${p + 4}, $${p + 5}, $${p + 6})`);
		flat.push(
			month,
			row.assetClassId,
			row.metricValue,
			row.meanWindow,
			row.stdWindow,
			row.zScore,
			updatedAt,
		);
		p += 7;
	}
	const sql = `
INSERT INTO monthly_market_metrics (
	month,
	asset_class_id,
	metric_value,
	mean_window,
	std_window,
	z_score,
	updated_at
)
VALUES ${chunks.join(", ")}
ON CONFLICT (month, asset_class_id) DO UPDATE SET
	metric_value = excluded.metric_value,
	mean_window = excluded.mean_window,
	std_window = excluded.std_window,
	z_score = excluded.z_score,
	updated_at = excluded.updated_at
`;
	await db.execute(sql, flat);
};

export const getAllMonthlyMarketMetrics = async (): Promise<MonthlyMarketMetric[]> => {
	const db = await getDb();
	const raw = await db.select(
		`SELECT id, month, asset_class_id, metric_value, mean_window, std_window, z_score, updated_at
		FROM monthly_market_metrics
		ORDER BY month ASC, asset_class_id ASC`,
	);
	return mapRows(raw, rowToMonthlyMarketMetric);
};
