import type { ReactNode } from "react";
import { useEffect } from "react";
import { X } from "lucide-react";
import { SecondaryButton } from "./SecondaryButton";

export const ModalWrapper = (props: {
	isOpen: boolean;
	onClose: () => void;
	title: string;
	children: ReactNode;
}) => {
	useEffect(() => {
		if (!props.isOpen) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") props.onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [props.isOpen, props.onClose]);

	if (!props.isOpen) return null;

	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center p-4"
			role="presentation"
			onMouseDown={(e) => {
				if (e.target === e.currentTarget) props.onClose();
			}}
		>
			<div className="absolute inset-0 bg-black/70 backdrop-blur-sm" aria-hidden />
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby="modal-title"
				className="relative z-10 w-full max-w-md rounded-2xl border border-white/10 bg-zinc-900 p-6 shadow-2xl shadow-black/40"
			>
				<div className="mb-4 flex items-start justify-between gap-4">
					<h2 id="modal-title" className="text-lg font-semibold text-white">
						{props.title}
					</h2>
					<SecondaryButton
						onPress={() => props.onClose()}
						className="shrink-0 p-2"
						aria-label="Close modal"
					>
						<X className="size-4" />
						<span className="sr-only">Close</span>
					</SecondaryButton>
				</div>
				<div className="text-sm text-zinc-300">{props.children}</div>
			</div>
		</div>
	);
};
