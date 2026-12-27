package db

import (
	"database/sql"
	"fmt"
	"os"

	_ "github.com/mattn/go-sqlite3"
)

var DB *sql.DB

func InitDB(dbPath, schemaPath string) error {
	var err error

	dsn := dbPath + "?_foreign_keys=on&_journal_mode=WAL&_busy_timeout=5000"

	DB, err = sql.Open("sqlite3", dsn)
	if err != nil {
		return fmt.Errorf("failed to open database %s: %w", dbPath, err)
	}

	DB.SetMaxOpenConns(10)

	if err := DB.Ping(); err != nil {
		return fmt.Errorf("failed to connect to database %s: %w", dbPath, err)
	}

	if err := RunSQLFile(DB, schemaPath); err != nil {
		return fmt.Errorf("failed to initialize schema: %w", err)
	}

	if err := ensureColumn("users", "avatar", "TEXT NOT NULL DEFAULT ''"); err != nil {
		return fmt.Errorf("failed to migrate users.avatar: %w", err)
	}


	if err := ensureColumn("messages", "is_read", "INTEGER NOT NULL DEFAULT 1"); err != nil {
		return fmt.Errorf("failed to migrate messages.is_read: %w", err)
	}

	for _, table := range []string{"posts", "comments"} {
		if err := ensureColumn(table, "edited_at", "DATETIME"); err != nil {
			return fmt.Errorf("failed to migrate %s.edited_at: %w", table, err)
		}
	}

	return nil
}

func ensureColumn(table, column, definition string) error {
	rows, err := DB.Query("PRAGMA table_info(" + table + ")")
	if err != nil {
		return err
	}
	found := false
	for rows.Next() {
		var cid, notNull, pk int
		var name, colType string
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &colType, &notNull, &dflt, &pk); err != nil {
			rows.Close()
			return err
		}
		if name == column {
			found = true
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	if found {
		return nil
	}
	_, err = DB.Exec("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition)
	return err
}

func RunSQLFile(db *sql.DB, path string) error {
	sqlBytes, err := os.ReadFile(path)
	if err != nil {
		return fmt.Errorf("failed to read sql file %s: %w", path, err)
	}

	if _, err := db.Exec(string(sqlBytes)); err != nil {
		return fmt.Errorf("failed to execute sql file %s: %w", path, err)
	}

	return nil
}