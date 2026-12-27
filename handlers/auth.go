package handlers

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"real-time-forum/db"
	"real-time-forum/middleware"
	"real-time-forum/ws"
)

type RegisterRequest struct {
	Nickname  string `json:"nickname"`
	Age       int    `json:"age"`
	Gender    string `json:"gender"`
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
	Email     string `json:"email"`
	Password  string `json:"password"`
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func Register(w http.ResponseWriter, r *http.Request) {
	c, cancel := reqCtx(r)
	defer cancel()
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}

	var req RegisterRequest
	if !decodeJSON(w, r, &req) {
		return
	}

	req.Nickname = strings.TrimSpace(req.Nickname)
	req.FirstName = strings.TrimSpace(req.FirstName)
	req.LastName = strings.TrimSpace(req.LastName)
	req.Gender = strings.TrimSpace(req.Gender)
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))

	if msg := validate(req); msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not process password")
		return
	}

	_, err = db.DB.ExecContext(c, `
		INSERT INTO users (nickname, age, gender, first_name, last_name, email, password_hash)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		req.Nickname, req.Age, req.Gender, req.FirstName, req.LastName, req.Email, string(hash))
	if err != nil {
		msg := err.Error()
		switch {
		case strings.Contains(msg, "users.nickname"):
			writeError(w, http.StatusConflict, "nickname already taken")
		case strings.Contains(msg, "users.email"):
			writeError(w, http.StatusConflict, "email already registered")
		default:
			writeError(w, http.StatusInternalServerError, "could not create user")
		}
		return
	}

	writeJSON(w, http.StatusCreated, map[string]string{"message": "registered successfully"})
}

func validate(r RegisterRequest) string {
	switch {
	case len(r.Nickname) < 3 || len(r.Nickname) > 20:
		return "nickname must be 3-20 characters"
	case strings.Contains(r.Nickname, "@"):
		return "nickname cannot contain @"
	case r.Age < 13 || r.Age > 120:
		return "age must be between 13 and 120"
	case r.Gender != "male" && r.Gender != "female":
		return "gender must be male or female"
	case r.FirstName == "" || r.LastName == "":
		return "first and last name are required"
	case len(r.Password) < 6:
		return "password must be at least 6 characters"
	}
	if _, err := mail.ParseAddress(r.Email); err != nil {
		return "invalid email"
	}
	return ""
}

type LoginRequest struct {
	Identifier string `json:"identifier"`
	Password   string `json:"password"`
}

const sessionDuration = 24 * time.Hour

func Login(w http.ResponseWriter, r *http.Request) {
	c, cancel := reqCtx(r)
	defer cancel()
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}

	var req LoginRequest
	if !decodeJSON(w, r, &req) {
		return
	}

	identifier := strings.TrimSpace(req.Identifier)
	if identifier == "" || req.Password == "" {
		writeError(w, http.StatusBadRequest, "identifier and password are required")
		return
	}

	var userID int
	var nickname, hash string
	err := db.DB.QueryRowContext(c, `
		SELECT id, nickname, password_hash FROM users
		WHERE nickname = ? OR email = ?`,
		identifier, strings.ToLower(identifier)).Scan(&userID, &nickname, &hash)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusUnauthorized, "invalid credentials")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}

	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(req.Password)); err != nil {
		writeError(w, http.StatusUnauthorized, "invalid credentials")
		return
	}

	sessionID := uuid.NewString()
	expires := time.Now().Add(sessionDuration)
	_, err = db.DB.ExecContext(c,
		`INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)`,
		sessionID, userID, expires)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not create session")
		return
	}

	http.SetCookie(w, &http.Cookie{
		Name:     "session_id",
		Value:    sessionID,
		Path:     "/",
		Expires:  expires,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"id":       userID,
		"nickname": nickname,
	})
}
func Me(w http.ResponseWriter, r *http.Request) {
	c, cancel := reqCtx(r)
	defer cancel()
	userID := middleware.UserID(r)

	var nickname, firstName, lastName, email, gender, avatar string
	var age int
	err := db.DB.QueryRowContext(c, `
		SELECT nickname, first_name, last_name, email, gender, age, avatar
		FROM users WHERE id = ?`, userID).
		Scan(&nickname, &firstName, &lastName, &email, &gender, &age, &avatar)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"id":         userID,
		"nickname":   nickname,
		"first_name": firstName,
		"last_name":  lastName,
		"email":      email,
		"gender":     gender,
		"age":        age,
		"avatar":     avatar,
	})
}

func Logout(w http.ResponseWriter, r *http.Request) {
	c, cancel := reqCtx(r)
	defer cancel()
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}

	userID, userErr := middleware.UserFromRequest(r)

	if cookie, err := r.Cookie("session_id"); err == nil {
		db.DB.ExecContext(c, `DELETE FROM sessions WHERE id = ?`, cookie.Value)
	}

	http.SetCookie(w, &http.Cookie{
		Name:     "session_id",
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})

	if userErr == nil {
		ws.DisconnectUser(userID)
	}

	writeJSON(w, http.StatusOK, map[string]string{"message": "logged out"})
}