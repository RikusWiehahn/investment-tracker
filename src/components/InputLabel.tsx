import type { ReactNode } from "react";

export const InputLabel = (props: { htmlFor?: string; children: ReactNode; className?: string }) => {
	const base = "mb-1.5 block text-xs font-medium uppercase tracking-wide text-zinc-400";
	return (
		<label htmlFor={props.htmlFor} className={props.className ? `${base} ${props.className}` : base}>
			{props.children}
		</label>
	);
};
