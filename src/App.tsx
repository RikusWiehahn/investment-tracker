import { Route, Routes } from "react-router-dom";
import { Sidebar } from "./components/Sidebar";
import { Analytics } from "./pages/Analytics";
import { AssetClassesPage } from "./pages/AssetClasses";
import { Dashboard } from "./pages/Dashboard";
import { MonthlyUpdate } from "./pages/MonthlyUpdate";
import { Positions } from "./pages/Positions";

const App = () => {
	return (
		<div className="flex min-h-screen bg-zinc-950 text-zinc-50 antialiased">
			<Sidebar />
			<div className="flex min-h-0 min-w-0 flex-1 flex-col">
				<main className="min-h-0 flex-1 overflow-auto bg-linear-to-b from-zinc-950 to-zinc-900/80">
					<Routes>
						<Route path="/" element={<Dashboard />} />
						<Route path="/positions" element={<Positions />} />
						<Route path="/update" element={<MonthlyUpdate />} />
						<Route path="/asset-classes" element={<AssetClassesPage />} />
						<Route path="/analytics" element={<Analytics />} />
					</Routes>
				</main>
			</div>
		</div>
	);
};

export default App;
