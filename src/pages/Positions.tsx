import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleX, Pencil, RotateCcw, Trash2 } from "lucide-react";
import dayjs from "dayjs";
import { InputLabel } from "../components/InputLabel";
import { ModalWrapper } from "../components/ModalWrapper";
import { PrimaryButton } from "../components/PrimaryButton";
import { SecondaryButton } from "../components/SecondaryButton";
import { SelectInput } from "../components/SelectInput";
import { TextInput } from "../components/TextInput";
import {
	createPosition,
	deletePosition,
	getAssetClasses,
	getPositions,
	setPositionStatus,
	toErrorMessage,
	updatePosition,
} from "../lib/db";
import type { AssetClass, Position, PositionStatus, PositionType } from "../lib/types";

const parseTagsInput = (raw: string): string[] =>
	raw
		.split(",")
		.map((t) => t.trim())
		.filter((t) => t.length > 0);

export const Positions = () => {
	const [positions, setPositions] = useState<Position[]>([]);
	const [assetClasses, setAssetClasses] = useState<AssetClass[]>([]);
	const [pageError, setPageError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const [statusTab, setStatusTab] = useState<"all" | PositionStatus>("all");
	const [tagFilter, setTagFilter] = useState("");

	const [formModal, setFormModal] = useState<
		| { kind: "closed" }
		| { kind: "add" }
		| { kind: "edit"; position: Position }
	>({ kind: "closed" });
	const [draftName, setDraftName] = useState("");
	const [draftType, setDraftType] = useState<PositionType>("asset");
	const [draftAssetClassId, setDraftAssetClassId] = useState("");
	const [draftTags, setDraftTags] = useState("");
	const [saveError, setSaveError] = useState<string | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<Position | null>(null);
	const [deleteError, setDeleteError] = useState<string | null>(null);
	const [closeTarget, setCloseTarget] = useState<Position | null>(null);
	const [closeError, setCloseError] = useState<string | null>(null);

	const reload = useCallback(async () => {
		setPageError(null);
		try {
			const [positionList, assetClassList] = await Promise.all([getPositions(), getAssetClasses()]);
			setPositions(positionList);
			setAssetClasses(assetClassList);
		} catch (err) {
			setPageError(toErrorMessage(err));
		}
	}, []);

	useEffect(() => {
		void reload();
	}, [reload]);

	const filteredPositions = useMemo(() => {
		const q = tagFilter.trim().toLowerCase();
		return positions
			.filter((p) => {
				if (statusTab !== "all" && p.status !== statusTab) return false;
				if (!q) return true;
				return p.tags.some((t) => t.toLowerCase().includes(q));
			})
			.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
	}, [positions, statusTab, tagFilter]);

	const assetClassNameById = useMemo(() => {
		return new Map(assetClasses.map((assetClass) => [assetClass.id, assetClass.name]));
	}, [assetClasses]);

	const openAdd = () => {
		setDraftName("");
		setDraftType("asset");
		setDraftAssetClassId(assetClasses[0]?.id ?? "");
		setDraftTags("");
		setSaveError(null);
		setFormModal({ kind: "add" });
	};

	const openEdit = (position: Position) => {
		setDraftName(position.name);
		setDraftType(position.type);
		setDraftAssetClassId(position.assetClassId ?? "");
		setDraftTags(position.tags.join(", "));
		setSaveError(null);
		setFormModal({ kind: "edit", position });
	};

	const closeFormModal = () => {
		setFormModal({ kind: "closed" });
		setSaveError(null);
	};

	const saveForm = async () => {
		const name = draftName.trim();
		if (!name) return;
		setBusy(true);
		setSaveError(null);
		try {
			const tags = parseTagsInput(draftTags);
			const fallbackAssetClassId = assetClasses[0]?.id ?? null;
			const assetClassId =
				draftType === "asset" ? (draftAssetClassId || fallbackAssetClassId) : null;
			if (formModal.kind === "add") {
				await createPosition({ name, type: draftType, assetClassId, tags });
			} else if (formModal.kind === "edit") {
				await updatePosition({
					id: formModal.position.id,
					name,
					type: draftType,
					assetClassId,
					tags,
				});
			}
			closeFormModal();
			await reload();
		} catch (err) {
			setSaveError(toErrorMessage(err));
		} finally {
			setBusy(false);
		}
	};

	const openDeleteConfirm = (position: Position) => {
		setDeleteError(null);
		setDeleteTarget(position);
	};

	const closeDeleteConfirm = () => {
		setDeleteTarget(null);
		setDeleteError(null);
	};

	const confirmDelete = async () => {
		if (!deleteTarget) return;
		setBusy(true);
		setPageError(null);
		setDeleteError(null);
		try {
			await deletePosition(deleteTarget.id);
			if (formModal.kind === "edit" && formModal.position.id === deleteTarget.id) {
				closeFormModal();
			}
			closeDeleteConfirm();
			await reload();
		} catch (err) {
			setDeleteError(toErrorMessage(err));
		} finally {
			setBusy(false);
		}
	};

	const openCloseConfirm = (position: Position) => {
		setCloseError(null);
		setCloseTarget(position);
	};

	const closeCloseConfirm = () => {
		setCloseTarget(null);
		setCloseError(null);
	};

	const confirmClose = async () => {
		if (!closeTarget) return;
		setBusy(true);
		setPageError(null);
		setCloseError(null);
		try {
			await setPositionStatus(closeTarget.id, "closed");
			closeCloseConfirm();
			await reload();
		} catch (err) {
			setCloseError(toErrorMessage(err));
		} finally {
			setBusy(false);
		}
	};

	const toggleStatus = async (position: Position) => {
		const next: PositionStatus = position.status === "open" ? "closed" : "open";
		setBusy(true);
		setPageError(null);
		try {
			await setPositionStatus(position.id, next);
			await reload();
		} catch (err) {
			setPageError(toErrorMessage(err));
		} finally {
			setBusy(false);
		}
	};

	const formOpen = formModal.kind !== "closed";
	const formTitle = formModal.kind === "edit" ? "Edit position" : "Add position";

	return (
		<div className="p-8 lg:p-10">
			<div className="mx-auto max-w-5xl">
				<p className="text-sm font-medium uppercase tracking-[0.2em] text-emerald-400">Holdings</p>
				<h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">Positions</h1>
				<p className="mt-3 text-zinc-400">Manage assets and liabilities stored locally.</p>

				<div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
					<div className="flex flex-wrap gap-1 rounded-xl border border-white/10 bg-zinc-900/50 p-1">
						{(
							[
								{ key: "all" as const, label: "All" },
								{ key: "open" as const, label: "Open" },
								{ key: "closed" as const, label: "Closed" },
							] as const
						).map((tab) => (
							<button
								key={tab.key}
								type="button"
								disabled={busy}
								onClick={() => setStatusTab(tab.key)}
								className={
									"rounded-lg px-4 py-2 text-sm font-medium transition-colors " +
									(statusTab === tab.key
										? "bg-emerald-600/90 text-white shadow-sm"
										: "text-zinc-400 hover:bg-white/5 hover:text-zinc-200")
								}
							>
								{tab.label}
							</button>
						))}
					</div>
					<div className="flex w-full flex-col gap-2 sm:max-w-xs">
						<InputLabel htmlFor="tag-filter">Filter by tag</InputLabel>
						<TextInput
							id="tag-filter"
							value={tagFilter}
							onChange={setTagFilter}
							placeholder="e.g. etf, property"
							disabled={busy}
						/>
					</div>
				</div>

				<div className="mt-6 flex items-center justify-between gap-4">
					<p className="text-sm text-zinc-500">
						{filteredPositions.length} of {positions.length} shown
					</p>
					<PrimaryButton onPress={openAdd} disabled={busy}>
						Add position
					</PrimaryButton>
				</div>

				{pageError ? (
					<p className="mt-4 rounded-lg border border-red-500/30 bg-red-950/40 px-4 py-3 text-sm text-red-200">
						{pageError}
					</p>
				) : null}

				<div className="mt-6 overflow-hidden rounded-2xl border border-white/10 bg-zinc-900/40">
					<div className="overflow-x-auto">
						<table className="w-full min-w-[720px] border-collapse text-left text-sm">
							<thead>
								<tr className="border-b border-white/10 bg-zinc-950/60 text-xs uppercase tracking-wide text-zinc-500">
									<th className="px-4 py-3 font-medium">Name</th>
									<th className="px-4 py-3 font-medium">Type</th>
									<th className="px-4 py-3 font-medium">Asset class</th>
									<th className="px-4 py-3 font-medium">Tags</th>
									<th className="px-4 py-3 font-medium">Status</th>
									<th className="px-4 py-3 font-medium">Updated</th>
									<th className="px-4 py-3 font-medium text-right">Actions</th>
								</tr>
							</thead>
							<tbody>
								{filteredPositions.length === 0 ? (
									<tr>
										<td colSpan={7} className="px-4 py-12 text-center text-zinc-500">
											{positions.length === 0
												? "No positions yet — add one to get started."
												: "No positions match your filters."}
										</td>
									</tr>
								) : (
									filteredPositions.map((p) => (
										<tr
											key={p.id}
											className="border-b border-white/5 last:border-0 hover:bg-white/3"
										>
											<td className="px-4 py-3 font-medium text-zinc-100">{p.name}</td>
											<td className="px-4 py-3 capitalize text-zinc-300">{p.type}</td>
											<td className="px-4 py-3 text-zinc-400">
												{p.type === "asset"
													? (p.assetClassId ? assetClassNameById.get(p.assetClassId) : null) ?? "Unclassified"
													: "—"}
											</td>
											<td className="px-4 py-3 text-zinc-400">
												{p.tags.length ? p.tags.join(", ") : "—"}
											</td>
											<td className="px-4 py-3">
												<span
													className={
														"inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium " +
														(p.status === "open"
															? "bg-emerald-500/15 text-emerald-300"
															: "bg-zinc-500/20 text-zinc-400")
													}
												>
													{p.status}
												</span>
											</td>
											<td className="px-4 py-3 whitespace-nowrap text-zinc-500">
												{dayjs(p.updatedAt).format("MMM D, YYYY h:mm A")}
											</td>
											<td className="px-4 py-3 text-right">
												<div className="flex flex-wrap justify-end gap-1.5">
													<SecondaryButton
														onPress={() => openEdit(p)}
														disabled={busy}
														className="p-2"
													>
														<Pencil className="size-4" />
														<span className="sr-only">Edit position</span>
													</SecondaryButton>
													{p.status === "open" ? (
														<SecondaryButton
															onPress={() => openCloseConfirm(p)}
															disabled={busy}
															className="p-2"
														>
															<CircleX className="size-4" />
															<span className="sr-only">Close position</span>
														</SecondaryButton>
													) : (
														<PrimaryButton
															onPress={() => void toggleStatus(p)}
															disabled={busy}
															className="p-2"
														>
															<RotateCcw className="size-4" />
															<span className="sr-only">Reopen position</span>
														</PrimaryButton>
													)}
													<SecondaryButton
														onPress={() => openDeleteConfirm(p)}
														disabled={busy}
														className="border-rose-500/40 p-2 text-rose-300 hover:border-rose-400/50 hover:bg-rose-950/40"
													>
														<Trash2 className="size-4" />
														<span className="sr-only">Delete position</span>
													</SecondaryButton>
												</div>
											</td>
										</tr>
									))
								)}
							</tbody>
						</table>
					</div>
				</div>
			</div>

			<ModalWrapper isOpen={formOpen} onClose={closeFormModal} title={formTitle}>
				<div className="flex flex-col gap-4">
					<div>
						<InputLabel htmlFor="pos-name">Name</InputLabel>
						<TextInput
							id="pos-name"
							value={draftName}
							onChange={setDraftName}
							placeholder="Position name"
							disabled={busy}
						/>
					</div>
					<div>
						<InputLabel htmlFor="pos-type">Type</InputLabel>
						<SelectInput
							id="pos-type"
							value={draftType}
							disabled={busy}
							onChange={(value) => {
								if (value === "asset" || value === "liability") {
									setDraftType(value);
									if (value === "liability") {
										setDraftAssetClassId("");
									} else if (!draftAssetClassId) {
										setDraftAssetClassId(assetClasses[0]?.id ?? "");
									}
								}
							}}
						>
							<option value="asset">Asset</option>
							<option value="liability">Liability</option>
						</SelectInput>
					</div>
					{draftType === "asset" ? (
						<div>
							<InputLabel htmlFor="pos-asset-class">Asset class</InputLabel>
							<SelectInput
								id="pos-asset-class"
								value={draftAssetClassId}
								disabled={busy || assetClasses.length === 0}
								onChange={setDraftAssetClassId}
							>
								{assetClasses.length === 0 ? (
									<option value="">No asset classes available</option>
								) : (
									assetClasses.map((assetClass) => (
										<option key={assetClass.id} value={assetClass.id}>
											{assetClass.name}
										</option>
									))
								)}
							</SelectInput>
						</div>
					) : null}
					<div>
						<InputLabel htmlFor="pos-tags">Tags</InputLabel>
						<TextInput
							id="pos-tags"
							value={draftTags}
							onChange={setDraftTags}
							placeholder="Comma-separated, e.g. stocks, retirement"
							disabled={busy}
						/>
					</div>
					{saveError ? (
						<p className="rounded-lg border border-red-500/30 bg-red-950/40 px-3 py-2 text-sm text-red-200">
							{saveError}
						</p>
					) : null}
					<div className="mt-2 flex flex-wrap justify-end gap-2">
						<SecondaryButton onPress={closeFormModal} disabled={busy}>
							Cancel
						</SecondaryButton>
						<PrimaryButton
							onPress={() => void saveForm()}
							disabled={busy || !draftName.trim()}
						>
							{busy ? "Saving…" : "Save"}
						</PrimaryButton>
					</div>
				</div>
			</ModalWrapper>

			<ModalWrapper
				isOpen={closeTarget !== null}
				onClose={closeCloseConfirm}
				title="Close position?"
			>
				<div className="flex flex-col gap-4">
					<p className="text-sm text-zinc-300">
						This will mark{" "}
						<span className="font-semibold text-white">{closeTarget?.name ?? ""}</span> as
						closed. You can reopen it later.
					</p>
					{closeError ? (
						<p className="rounded-lg border border-red-500/30 bg-red-950/40 px-3 py-2 text-sm text-red-200">
							{closeError}
						</p>
					) : null}
					<div className="flex flex-wrap justify-end gap-2">
						<SecondaryButton onPress={closeCloseConfirm} disabled={busy}>
							Cancel
						</SecondaryButton>
						<PrimaryButton
							onPress={() => void confirmClose()}
							disabled={busy}
							className="bg-rose-600! hover:bg-rose-500! focus-visible:ring-rose-400!"
						>
							{busy ? "Closing…" : "Close position"}
						</PrimaryButton>
					</div>
				</div>
			</ModalWrapper>

			<ModalWrapper
				isOpen={deleteTarget !== null}
				onClose={closeDeleteConfirm}
				title="Delete position permanently?"
			>
				<div className="flex flex-col gap-4">
					<p className="text-sm text-zinc-300">
						This removes{" "}
						<span className="font-semibold text-white">{deleteTarget?.name ?? ""}</span> and
						all monthly snapshots for it. This cannot be undone.
					</p>
					{deleteError ? (
						<p className="rounded-lg border border-red-500/30 bg-red-950/40 px-3 py-2 text-sm text-red-200">
							{deleteError}
						</p>
					) : null}
					<div className="flex flex-wrap justify-end gap-2">
						<SecondaryButton onPress={closeDeleteConfirm} disabled={busy}>
							Cancel
						</SecondaryButton>
						<PrimaryButton
							onPress={() => void confirmDelete()}
							disabled={busy}
							className="bg-rose-600! hover:bg-rose-500! focus-visible:ring-rose-400!"
						>
							{busy ? "Deleting…" : "Delete permanently"}
						</PrimaryButton>
					</div>
				</div>
			</ModalWrapper>
		</div>
	);
};
