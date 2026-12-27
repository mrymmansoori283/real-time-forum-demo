package handlers

import (
	"database/sql"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"real-time-forum/db"
	"real-time-forum/media"
	"real-time-forum/middleware"
	"real-time-forum/ws"
)


const maxCaptionChars = 200

func CreateStory(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)

	name, upErr := saveImage(w, r, "image")
	if upErr != nil {
		writeError(w, upErr.status, upErr.msg)
		return
	}

	caption := strings.TrimSpace(r.FormValue("caption"))
	if utf8.RuneCountInString(caption) > maxCaptionChars {
		media.Remove(name) 
		writeError(w, http.StatusBadRequest, "caption is too long (max 200 characters)")
		return
	}

	story, err := db.CreateStory(me, name, caption)
	if err != nil {
		media.Remove(name)
		log.Println("create story:", err)
		writeError(w, http.StatusInternalServerError, "could not create story")
		return
	}
	ws.NotifyStoryNew(story)
	writeJSON(w, http.StatusCreated, story)
}

func ListStories(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	limit := intParam(r, "limit", 50)
	if limit < 1 || limit > 100 {
		limit = 50
	}
	offset := intParam(r, "offset", 0)
	if offset < 0 {
		offset = 0
	}
	groups, err := db.ListStories(me, limit, offset)
	if err != nil {
		log.Println("list stories:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	writeJSON(w, http.StatusOK, groups)
}

func MyStories(w http.ResponseWriter, r *http.Request) {
	stories, err := db.ListMyStories(middleware.UserID(r))
	if err != nil {
		log.Println("my stories:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	writeJSON(w, http.StatusOK, stories)
}

func storyID(w http.ResponseWriter, r *http.Request) (int, bool) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "invalid story id")
		return 0, false
	}
	return id, true
}

func ViewStory(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := storyID(w, r)
	if !ok {
		return
	}
	owner, err := db.GetActiveStory(id)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "story not found")
		return
	}
	if err != nil {
		log.Println("view story:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	if owner != me {
		first, err := db.RecordStoryView(id, me)
		if err != nil {
			log.Println("record view:", err)
			writeError(w, http.StatusInternalServerError, "server error")
			return
		}
		if first {
			ws.NotifyStoryViewed(id, owner, me)
		}
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "ok"})
}

func StoryViews(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := storyID(w, r)
	if !ok {
		return
	}
	owner, err := db.GetActiveStory(id)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "story not found")
		return
	}
	if err != nil {
		log.Println("story views:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	if owner != me {
		writeError(w, http.StatusForbidden, "only the owner can see who viewed a story")
		return
	}
	views, err := db.StoryViews(id)
	if err != nil {
		log.Println("story views:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	writeJSON(w, http.StatusOK, views)
}

func DeleteStory(w http.ResponseWriter, r *http.Request) {
	me := middleware.UserID(r)
	id, ok := storyID(w, r)
	if !ok {
		return
	}
	name, err := db.DeleteStory(id, me)
	if err == sql.ErrNoRows {
		writeError(w, http.StatusNotFound, "story not found")
		return
	}
	if err != nil {
		log.Println("delete story:", err)
		writeError(w, http.StatusInternalServerError, "server error")
		return
	}
	media.Remove(name)
	ws.NotifyStoryDeleted(id, me)
	writeJSON(w, http.StatusOK, map[string]string{"message": "deleted"})
}


func cleanupStories() {
	files, ids, err := db.DeleteExpiredStories()
	if err != nil {
		log.Println("story cleanup error:", err)
		return
	}
	media.Remove(files...)
	ws.NotifyStoriesExpired(ids)
	if len(files) > 0 {
		log.Printf("deleted %d expired stories", len(files))
	}
}


func StartStoryCleanup(interval time.Duration) {
	cleanupStories()
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for range ticker.C {
			cleanupStories()
		}
	}()
}