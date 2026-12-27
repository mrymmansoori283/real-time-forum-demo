package handlers

import (
	"log"
	"net/http"

	"real-time-forum/db"
	"real-time-forum/media"
	"real-time-forum/middleware"
	"real-time-forum/ws"
)


func UploadAvatar(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserID(r)

	name, upErr := saveImage(w, r, "image")
	if upErr != nil {
		writeError(w, upErr.status, upErr.msg)
		return
	}

	old, err := db.GetAvatar(userID)
	if err != nil {
		log.Println("avatar: read old:", err)
		media.Remove(name) 
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}

	url := media.URL(name)
	if err := db.SetAvatar(userID, url); err != nil {
		log.Println("avatar: save:", err)
		media.Remove(name)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}

	media.Remove(media.NameFromURL(old)) 
	announceAvatar(userID, url)
	writeJSON(w, http.StatusOK, map[string]string{"avatar": url})
}

func DeleteAvatar(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserID(r)

	old, err := db.GetAvatar(userID)
	if err != nil {
		log.Println("avatar: read old:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	if err := db.SetAvatar(userID, ""); err != nil {
		log.Println("avatar: clear:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}

	media.Remove(media.NameFromURL(old))
	announceAvatar(userID, "")
	writeJSON(w, http.StatusOK, map[string]string{"avatar": ""})
}

func announceAvatar(userID int, url string) {
	ws.Broadcast(ws.NewEvent("avatar", map[string]any{
		"user_id": userID,
		"avatar":  url,
	}))
}
