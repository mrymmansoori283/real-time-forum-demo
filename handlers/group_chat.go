package handlers

import (
	"net/http"

	"real-time-forum/db"
	"real-time-forum/middleware"
)

func GroupMessages(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	groupID, _, ok := groupAccess(w, r, me)
	if !ok {
		return
	}
	limit, offset := pagination(r)

	msgs, err := db.GetGroupMessages(groupID, limit, offset)
	if err != nil {
		serverError(w, "group messages", err)
		return
	}
	writeJSON(w, http.StatusOK, msgs)
}