package ws

import (
	"log"
	"time"

	"real-time-forum/db"
)

func NotifyStoryNew(s db.Story) {
	Broadcast(NewEvent(TypeStoryNew, s))
}

func NotifyStoryDeleted(storyID, ownerID int) {
	Broadcast(NewEvent(TypeStoryDeleted, map[string]int{"id": storyID, "user_id": ownerID}))
}

func NotifyStoriesExpired(ids []int) {
	if len(ids) == 0 {
		return
	}
	Broadcast(NewEvent(TypeStoryExpired, map[string][]int{"ids": ids}))
}

func NotifyStoryViewed(storyID, ownerID, viewerID int) {
	nick, err := db.UserNickname(viewerID)
	if err != nil {
		log.Println("ws: story view (viewer):", err)
		return
	}
	views, err := db.StoryViewCount(storyID)
	if err != nil {
		log.Println("ws: story view (count):", err)
		return
	}
	SendToUser(ownerID, NewEvent(TypeStoryView, map[string]any{
		"story_id": storyID,
		"views":    views,
		"viewer": map[string]any{
			"user_id":   viewerID,
			"nickname":  nick,
			"viewed_at": time.Now().UTC(),
		},
	}))
}