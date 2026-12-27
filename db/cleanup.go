package db

import (
	"log"
	"time"
)

func cleanupSessions() {
	res, err := DB.Exec(`DELETE FROM sessions WHERE expires_at < ?`, time.Now())
	if err != nil {
		log.Println("session cleanup error:", err)
		return
	}
	if n, _ := res.RowsAffected(); n > 0 {
		log.Printf("deleted %d expired sessions", n)
	}
}

func StartSessionCleanup(interval time.Duration) {
	cleanupSessions()
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for range ticker.C {
			cleanupSessions()
		}
	}()
}