package ws

import (
	"encoding/json"
	"log"
	"time"
)

type Event struct {
	Type    string          `json:"type"`
	Payload json.RawMessage `json:"payload,omitempty"`
}

const (
	TypeDelete       = "delete"
	TypeReaction     = "reaction"
	TypeTyping       = "typing"
	TypeGroupMessage = "group_message"
	TypeNotification = "notification"

	TypeStoryNew     = "story_new"
	TypeStoryDeleted = "story_deleted"
	TypeStoryView    = "story_view"
	TypeStoryExpired = "story_expired"
	TypeError        = "error"
)

func NewEvent(eventType string, payload any) Event {
	raw, err := json.Marshal(payload)
	if err != nil {
		log.Println("ws: cannot marshal payload:", err)
		raw = []byte("{}")
	}
	return Event{Type: eventType, Payload: raw}
}

func (e Event) bytes() []byte {
	b, err := json.Marshal(e)
	if err != nil {
		log.Println("ws: cannot marshal event:", err)
		return nil
	}
	return b
}

func errorEvent(msg string) Event {
	return NewEvent(TypeError, map[string]string{"message": msg})
}

type typingIn struct {
	To     int  `json:"to"`
	Typing bool `json:"typing"`
}

type typingOut struct {
	From     int    `json:"from"`
	Nickname string `json:"nickname"`
	Typing   bool   `json:"typing"`
}

type groupMessageIn struct {
	GroupID int    `json:"group_id"`
	Content string `json:"content"`
}

const (
	NoteNewPost      = "new_post"
	NoteGroupMember  = "group_member"
	NoteGroupAdded   = "group_added"
	NoteJoinRequest  = "join_request"
	NoteJoinRejected = "join_rejected"
)

type Notification struct {
	Kind      string    `json:"kind"`
	ActorID   int       `json:"actor_id"`
	Nickname  string    `json:"nickname"`
	PostID    int       `json:"post_id,omitempty"`
	Title     string    `json:"title,omitempty"`
	GroupID   int       `json:"group_id,omitempty"`
	GroupName string    `json:"group_name,omitempty"`
	CreatedAt time.Time `json:"created_at"`
}