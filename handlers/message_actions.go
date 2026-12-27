package handlers

import (
	"database/sql"
	"log"
	"net/http"
	"strconv"

	"real-time-forum/db"
	"real-time-forum/media"
	"real-time-forum/middleware"
	"real-time-forum/ws"
)

func loadMessageForUser(w http.ResponseWriter, r *http.Request, me int) (id int, p db.MessageParties, ok bool) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "invalid message id")
		return 0, p, false
	}
	p, err = db.GetMessageParties(id)
	if err == sql.ErrNoRows || (err == nil && me != p.SenderID && me != p.ReceiverID) {
		writeError(w, http.StatusNotFound, "message not found")
		return 0, p, false
	}
	if err != nil {
		log.Println("message lookup:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return 0, p, false
	}
	return id, p, true
}

func DeleteMessage(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, p, ok := loadMessageForUser(w, r, me)
	if !ok {
		return
	}

	switch r.URL.Query().Get("scope") {
	case "me":
		if err := db.HideMessageForUser(id, me); err != nil {
			log.Println("hide message:", err)
			writeError(w, http.StatusInternalServerError, "server error")
			return
		}
		ws.SendToUser(me, ws.NewEvent(ws.TypeDelete, map[string]any{"message_id": id, "scope": "me"}))

	case "all":
		if me != p.SenderID {
			writeError(w, http.StatusForbidden, "you can only delete your own messages for everyone")
			return
		}
		files, err := db.DeleteMessageForAll(id, me)
		if err == db.ErrAlreadyDeleted {
			writeError(w, http.StatusConflict, "message already deleted")
			return
		}
		if err != nil {
			log.Println("delete message:", err)
			writeError(w, http.StatusInternalServerError, "server error")
			return
		}
		media.Remove(files...)
		ev := ws.NewEvent(ws.TypeDelete, map[string]any{"message_id": id, "scope": "all"})
		ws.SendToUser(p.SenderID, ev)
		ws.SendToUser(p.ReceiverID, ev)

	default:
		writeError(w, http.StatusBadRequest, `scope must be "me" or "all"`)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "deleted"})
}

var allowedReactions = map[string]bool{
	"👍": true, "❤️": true, "😂": true, "🥰": true, "😢": true, "😡": true, "🔥": true,
	"😮": true,
}

type reactionRequest struct {
	Emoji string `json:"emoji"`
}

func checkReactable(w http.ResponseWriter, r *http.Request, me int) (id int, p db.MessageParties, ok bool) {
	id, p, ok = loadMessageForUser(w, r, me)
	if !ok {
		return
	}
	hidden, err := db.IsHiddenForUser(id, me)
	if err != nil {
		log.Println("hidden check:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return 0, p, false
	}
	if hidden {
		writeError(w, http.StatusNotFound, "message not found")
		return 0, p, false
	}
	if p.Deleted {
		writeError(w, http.StatusConflict, "message was deleted")
		return 0, p, false
	}
	return id, p, true
}

func sendReactionEvent(id, actor int, emoji string, p db.MessageParties) (map[string]int, error) {
	counts, err := db.ReactionCounts(id)
	if err != nil {
		return nil, err
	}
	ev := ws.NewEvent(ws.TypeReaction, map[string]any{
		"message_id": id,
		"user_id":    actor,
		"emoji":      emoji,
		"reactions":  counts,
	})
	ws.SendToUser(p.SenderID, ev)
	ws.SendToUser(p.ReceiverID, ev)
	return counts, nil
}

func AddReaction(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, p, ok := checkReactable(w, r, me)
	if !ok {
		return
	}

	var req reactionRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if !allowedReactions[req.Emoji] {
		writeError(w, http.StatusBadRequest, "emoji not allowed")
		return
	}

	if err := db.SetReaction(id, me, req.Emoji); err != nil {
		log.Println("set reaction:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	counts, err := sendReactionEvent(id, me, req.Emoji, p)
	if err != nil {
		log.Println("reaction counts:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reactions": counts, "my_reaction": req.Emoji})
}

func RemoveReaction(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, p, ok := checkReactable(w, r, me)
	if !ok {
		return
	}
	if err := db.RemoveReaction(id, me); err != nil {
		log.Println("remove reaction:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	counts, err := sendReactionEvent(id, me, "", p)
	if err != nil {
		log.Println("reaction counts:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reactions": counts, "my_reaction": ""})
}