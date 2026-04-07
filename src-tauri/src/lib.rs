use tauri_plugin_sql::{Migration, MigrationKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
	tauri::Builder::default()
		.plugin(tauri_plugin_opener::init())
		.plugin(
			tauri_plugin_sql::Builder::default()
				.add_migrations(
					"sqlite:finance-tracker-v2.db",
					vec![
						Migration {
							version: 1,
							description: "create_positions_and_snapshots",
							sql: r#"
CREATE TABLE IF NOT EXISTS positions (
	id TEXT NOT NULL PRIMARY KEY,
	name TEXT NOT NULL,
	type TEXT NOT NULL,
	tags TEXT NOT NULL DEFAULT '[]',
	status TEXT NOT NULL,
	created_at TEXT NOT NULL,
	closed_at TEXT,
	updated_at TEXT NOT NULL,
	CHECK (type IN ('asset', 'liability')),
	CHECK (status IN ('open', 'closed'))
);

CREATE TABLE IF NOT EXISTS snapshots (
	id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
	position_id TEXT NOT NULL,
	month TEXT NOT NULL,
	value REAL NOT NULL DEFAULT 0,
	added REAL NOT NULL DEFAULT 0,
	removed REAL NOT NULL DEFAULT 0,
	UNIQUE (position_id, month),
	FOREIGN KEY (position_id) REFERENCES positions (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_snapshots_month ON snapshots (month);
CREATE INDEX IF NOT EXISTS idx_snapshots_position_id ON snapshots (position_id);
"#,
							kind: MigrationKind::Up,
						},
						Migration {
							version: 2,
							description: "add_asset_classes_and_targets",
							sql: r#"
ALTER TABLE positions ADD COLUMN asset_class_id TEXT;

CREATE TABLE IF NOT EXISTS asset_classes (
	id TEXT NOT NULL PRIMARY KEY,
	name TEXT NOT NULL UNIQUE,
	sort_order INTEGER NOT NULL,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS allocation_targets (
	asset_class_id TEXT NOT NULL PRIMARY KEY,
	target_percent REAL NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	FOREIGN KEY (asset_class_id) REFERENCES asset_classes (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_positions_asset_class_id ON positions (asset_class_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_asset_classes_name_nocase ON asset_classes (name COLLATE NOCASE);

INSERT OR IGNORE INTO asset_classes (id, name, sort_order, created_at, updated_at) VALUES
	('equities', 'Equities', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
	('bonds', 'Bonds', 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
	('cash', 'Cash', 3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
	('crypto', 'Crypto', 4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
	('alternatives', 'Alternatives', 5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT OR IGNORE INTO allocation_targets (asset_class_id, target_percent, updated_at) VALUES
	('equities', 0, CURRENT_TIMESTAMP),
	('bonds', 0, CURRENT_TIMESTAMP),
	('cash', 0, CURRENT_TIMESTAMP),
	('crypto', 0, CURRENT_TIMESTAMP),
	('alternatives', 0, CURRENT_TIMESTAMP);
"#,
							kind: MigrationKind::Up,
						},
						Migration {
							version: 3,
							description: "add_monthly_market_metrics",
							sql: r#"
CREATE TABLE IF NOT EXISTS monthly_market_metrics (
	id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
	month TEXT NOT NULL,
	asset_class_id TEXT NOT NULL,
	current_return REAL NOT NULL DEFAULT 0,
	mean_window REAL NOT NULL DEFAULT 0,
	std_window REAL NOT NULL DEFAULT 0,
	z_score REAL NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	UNIQUE (month, asset_class_id),
	FOREIGN KEY (asset_class_id) REFERENCES asset_classes (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_monthly_market_metrics_month
	ON monthly_market_metrics (month);

CREATE INDEX IF NOT EXISTS idx_monthly_market_metrics_asset_class_id
	ON monthly_market_metrics (asset_class_id);
"#,
							kind: MigrationKind::Up,
						},
						Migration {
							version: 4,
							description: "rename_current_return_to_metric_value",
							sql: r#"
ALTER TABLE monthly_market_metrics RENAME COLUMN current_return TO metric_value;
"#,
							kind: MigrationKind::Up,
						},
					],
				)
				.build(),
		)
		.run(tauri::generate_context!())
		.expect("error while running tauri application");
}
