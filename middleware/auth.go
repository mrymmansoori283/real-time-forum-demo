package middleware

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"time"

	"real-time-forum/db"
)

type ctxKey string

const userIDKey ctxKey = "userID"

func UserFromRequest(r *http.Request) (int, error) {
	cookie, err := r.Cookie("session_id")
	if err != nil {
		return 0, err
	}

	c, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	var userID int
	var expires time.Time
	err = db.DB.QueryRowContext(c,
		`SELECT user_id, expires_at FROM sessions WHERE id = ?`,
		cookie.Value).Scan(&userID, &expires)
	if err != nil {
		return 0, err
	}

	if time.Now().After(expires) {
		db.DB.ExecContext(c, `DELETE FROM sessions WHERE id = ?`, cookie.Value)
		return 0, sql.ErrNoRows
	}
	return userID, nil
}

func Auth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, err := UserFromRequest(r)
		if err != nil {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			json.NewEncoder(w).Encode(map[string]string{"error": "unauthorized"})
			return
		}
		ctx := context.WithValue(r.Context(), userIDKey, userID)
		next(w, r.WithContext(ctx))
	}
}

func UserID(r *http.Request) int {
	id, _ := r.Context().Value(userIDKey).(int)
	return id
}
