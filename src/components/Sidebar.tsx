import { NavLink } from "react-router-dom";

const linkClass = ({ isActive }: { isActive: boolean }) =>
	`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
		isActive
			? "bg-white/10 text-white"
			: "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
	}`;

export const Sidebar = () => {
	return (
		<aside className="flex w-56 shrink-0 flex-col border-r border-white/10 bg-zinc-950/80">
			<div className="border-b border-white/10 px-4 py-5">
				<p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">Finance</p>
				<p className="mt-1 text-sm font-medium text-zinc-100">Tracker</p>
			</div>
			<nav className="flex flex-1 flex-col gap-0.5 p-3" aria-label="Main">
				<NavLink to="/" end className={linkClass}>
					<span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" aria-hidden />
					Dashboard
				</NavLink>
				<NavLink to="/positions" className={linkClass}>
					<span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" aria-hidden />
					Positions
				</NavLink>
				<NavLink to="/update" className={linkClass}>
					<span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" aria-hidden />
					Monthly update
				</NavLink>
				<NavLink to="/analytics" className={linkClass}>
					<span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" aria-hidden />
					Analytics
				</NavLink>
				<NavLink to="/asset-classes" className={linkClass}>
					<span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" aria-hidden />
					Asset classes
				</NavLink>
			</nav>
		</aside>
	);
};
