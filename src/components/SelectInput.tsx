import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export const SelectInput = (props: {
	children: ReactNode;
	value: string;
	onChange: (value: string) => void;
	id?: string;
	disabled?: boolean;
	className?: string;
}) => {
	const base =
		"w-full appearance-none rounded-lg border border-white/10 bg-linear-to-b from-zinc-900 to-zinc-950 px-3 py-2.5 pr-10 text-sm text-zinc-100 " +
		"shadow-inner transition-colors hover:border-white/20 focus:border-emerald-500/50 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 " +
		"disabled:cursor-not-allowed disabled:opacity-50";

	return (
		<div className="relative">
			<select
				id={props.id}
				value={props.value}
				disabled={props.disabled}
				onChange={(e) => props.onChange(e.target.value)}
				className={props.className ? `${base} ${props.className}` : base}
			>
				{props.children}
			</select>
			<ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-zinc-500" />
		</div>
	);
};
