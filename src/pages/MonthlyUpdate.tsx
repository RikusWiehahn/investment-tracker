import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import { InputLabel } from "../components/InputLabel";
import { PrimaryButton } from "../components/PrimaryButton";
import { SecondaryButton } from "../components/SecondaryButton";
import { TextInput } from "../components/TextInput";
import {
	batchUpsertSnapshotsForMonth,
	getLatestSnapshots,
	getPositions,
	getSnapshotsByMonth,
	toErrorMessage,
} from "../lib/db";
import type { PositionType, SnapshotUpsertRow } from "../lib/types";

dayjs.extend(customParseFormat);

const periodMonthNow = (): string => {
	return dayjs().format("YYYY-MM");
};

const shiftMonth = (month: string, delta: number): string => {
	const parsedMonth = dayjs(month, "YYYY-MM", true);
	if (!parsedMonth.isValid()) return periodMonthNow();
	return parsedMonth.add(delta, "month").format("YYYY-MM");
};

const parseAmount = (raw: string): number => {
	const n = Number.parseFloat(raw.trim());
	return Number.isFinite(n) ? n : 0;
};

type RowDraft = {
	positionId: string;
	name: string;
	type: PositionType;
	value: string;
	added: string;
	removed: string;
};

export const MonthlyUpdate = () => {
	const [month, setMonth] = useState<string>(periodMonthNow());
	const [rows, setRows] = useState<RowDraft[]>([]);
	const [loading, setLoading] = useState<boolean>(true);
	const [saving, setSaving] = useState<boolean>(false);
	const [error, setError] = useState<string | null>(null);
	const [saveMessage, setSaveMessage] = useState<string | null>(null);
	const thisMonth = periodMonthNow();

	useEffect(() => {
		let cancelled = false;
		(async () => {
			setLoading(true);
			setError(null);
			setSaveMessage(null);
			try {
				const [allPositions, forMonth, latest] = await Promise.all([
					getPositions(),
					getSnapshotsByMonth(month),
					getLatestSnapshots(),
				]);
				if (cancelled) return;

				const openOnly = allPositions.filter((position) => position.status === "open");
				const byMonth = new Map(forMonth.map((snapshot) => [snapshot.positionId, snapshot]));
				const byLatest = new Map(latest.map((snapshot) => [snapshot.positionId, snapshot]));

				const nextRows: RowDraft[] = openOnly.map((position) => {
					const snapshot = byMonth.get(position.id) ?? byLatest.get(position.id);
					return {
						positionId: position.id,
						name: position.name,
						type: position.type,
						value: snapshot ? String(snapshot.value) : "0",
						added: "0",
						removed: "0",
					};
				});
				setRows(nextRows);
			} catch (err) {
				if (cancelled) return;
				setError(toErrorMessage(err));
				setRows([]);
			} finally {
				if (!cancelled) setLoading(false);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [month]);

	const setRowField = (positionId: string, field: "value" | "added" | "removed", value: string) => {
		setRows((prev) =>
			prev.map((row) => (row.positionId === positionId ? { ...row, [field]: value } : row)),
		);
	};

	const handleSave = async () => {
		setSaving(true);
		setError(null);
		setSaveMessage(null);
		try {
			const payload: SnapshotUpsertRow[] = rows.map((row) => ({
				positionId: row.positionId,
				value: parseAmount(row.value),
				added: parseAmount(row.added),
				removed: parseAmount(row.removed),
			}));
			await batchUpsertSnapshotsForMonth(month, payload);
			setSaveMessage("Saved.");
		} catch (err) {
			setError(toErrorMessage(err));
		} finally {
			setSaving(false);
		}
	};

	const canSave = !loading && !saving && rows.length > 0;

	return (
		<div className="p-8 lg:p-10">
			<div className="mx-auto max-w-5xl">
				<p className="text-sm font-medium uppercase tracking-[0.2em] text-emerald-400">Cadence</p>
				<h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">Monthly update</h1>
				<p className="mt-3 text-zinc-400">
					Enter month-end values and cash flows for open positions, then save in one step.
				</p>

				<div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
					<div className="flex flex-col gap-2 sm:max-w-md">
						<InputLabel htmlFor="update-month">Month</InputLabel>
						<div className="flex items-center gap-2">
							<SecondaryButton
								onPress={() => setMonth(shiftMonth(month, -1))}
								disabled={loading || saving}
								className="gap-1"
							>
								<ChevronLeft className="size-4" />
								Previous
							</SecondaryButton>
							<div className="w-full max-w-xs">
								<TextInput
									id="update-month"
									type="month"
									value={month}
									onChange={setMonth}
									autoComplete="off"
								/>
							</div>
							<SecondaryButton
								onPress={() => setMonth(shiftMonth(month, 1))}
								disabled={loading || saving}
								className="gap-1"
							>
								Next
								<ChevronRight className="size-4" />
							</SecondaryButton>
						</div>
					</div>
					<div className="flex flex-wrap gap-3">
						<SecondaryButton
							onPress={() => setMonth(thisMonth)}
							disabled={loading || saving || month === thisMonth}
						>
							Current month
						</SecondaryButton>
						<PrimaryButton
							onPress={() => void handleSave()}
							disabled={!canSave}
						>
							{saving ? "Saving…" : "Save all"}
						</PrimaryButton>
					</div>
				</div>

				{error ? (
					<p className="mt-4 text-sm text-red-400" role="alert">
						{error}
					</p>
				) : null}
				{saveMessage ? (
					<p className="mt-4 text-sm text-emerald-400">{saveMessage}</p>
				) : null}

				{loading ? (
					<p className="mt-10 text-sm text-zinc-500">Loading positions…</p>
				) : rows.length === 0 ? (
					<div className="mt-10 rounded-2xl border border-dashed border-white/15 bg-white/2 p-12 text-center text-sm text-zinc-500">
						No open positions — add positions first.
					</div>
				) : (
					<div className="mt-10 overflow-x-auto rounded-2xl border border-white/10 bg-white/3">
						<table className="w-full min-w-[640px] border-collapse text-left text-sm">
							<thead>
								<tr className="border-b border-white/10 text-xs uppercase tracking-wide text-zinc-400">
									<th className="px-4 py-3 font-medium">Name</th>
									<th className="px-4 py-3 font-medium">Type</th>
									<th className="px-4 py-3 font-medium">Value</th>
									<th className="px-4 py-3 font-medium">Added</th>
									<th className="px-4 py-3 font-medium">Removed</th>
								</tr>
							</thead>
							<tbody>
								{rows.map((row) => (
									<tr key={row.positionId} className="border-b border-white/5 last:border-0">
										<td className="px-4 py-3 font-medium text-zinc-100">{row.name}</td>
										<td className="px-4 py-3 capitalize text-zinc-300">{row.type}</td>
										<td className="px-4 py-2 align-middle">
											<TextInput
												type="number"
												value={row.value}
												onChange={(value) => setRowField(row.positionId, "value", value)}
												className="py-1.5"
											/>
										</td>
										<td className="px-4 py-2 align-middle">
											<TextInput
												type="number"
												value={row.added}
												onChange={(value) => setRowField(row.positionId, "added", value)}
												className="py-1.5"
											/>
										</td>
										<td className="px-4 py-2 align-middle">
											<TextInput
												type="number"
												value={row.removed}
												onChange={(value) => setRowField(row.positionId, "removed", value)}
												className="py-1.5"
											/>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</div>
		</div>
	);
};
