package handlers

import (
	"log"
	"net/http"
	"strconv"

	"real-time-forum/db"
	"real-time-forum/middleware"
	"real-time-forum/ws"
)


func Users(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)

	users, err := db.ListChatUsers(me)
	if err != nil {
		log.Println("list users:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	for i := range users {
		users[i].Online = ws.IsOnline(users[i].ID) 
	}
	writeJSON(w, http.StatusOK, users)
}

const (
	defaultLimit = 10
	maxLimit     = 50
)


func Messages(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)

	other, err := strconv.Atoi(r.PathValue("userId"))
	if err != nil || other <= 0 {
		writeError(w, http.StatusBadRequest, "invalid user id")
		return
	}
	if other == me {
		writeError(w, http.StatusBadRequest, "you cannot chat with yourself")
		return
	}

	limit := intParam(r, "limit", defaultLimit)
	if limit < 1 {
		limit = defaultLimit
	}
	if limit > maxLimit {
		limit = maxLimit
	}
	offset := intParam(r, "offset", 0)
	if offset < 0 {
		offset = 0
	}

	exists, err := db.UserExists(other)
	if err != nil {
		log.Println("messages: user lookup:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	if !exists {
		writeError(w, http.StatusNotFound, "user not found")
		return
	}

	msgs, err := db.GetMessages(me, other, limit, offset)
	if err != nil {
		log.Println("messages: query:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	writeJSON(w, http.StatusOK, msgs)
}

func intParam(r *http.Request, name string, fallback int) int {
	v, err := strconv.Atoi(r.URL.Query().Get(name))
	if err != nil {
		return fallback
	}
	return v
}