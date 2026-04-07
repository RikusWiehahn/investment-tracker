import type { ReactNode } from "react";

export const PrimaryButton = (props: {
	children: ReactNode;
	onPress: () => void;
	disabled?: boolean;
	className?: string;
	type?: "button" | "submit" | "reset";
}) => {
	const base =
		"inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium " +
		"bg-emerald-600 text-white shadow-sm transition-colors " +
		"hover:bg-emerald-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950 " +
		"disabled:pointer-events-none disabled:opacity-40";

	return (
		<button
			type={props.type ?? "button"}
			disabled={props.disabled}
			onClick={() => props.onPress()}
			className={props.className ? `${base} ${props.className}` : base}
		>
			{props.children}
		</button>
	);
};
