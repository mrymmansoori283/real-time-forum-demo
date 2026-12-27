package ws

import (
	"encoding/json"
	"log"
	"strings"
	"unicode/utf8"

	"real-time-forum/db"
	"real-time-forum/media"
)


const (
	maxMessageChars     = 1000
	maxImagesPerMessage = 4
)

func init() {
	Handle("message", handlePrivateMessage)
	Handle("read", handleRead)
}

func handleRead(c *Client, raw json.RawMessage) {
	var in struct {
		PeerID int `json:"peer_id"`
	}
	if !decode(c, raw, &in) {
		return
	}
	if err := db.MarkMessagesRead(c.userID, in.PeerID); err != nil {
		log.Println("ws: mark read:", err)
		return
	}
	SendToUser(c.userID, NewEvent("read", in))
}

type incomingMessage struct {
	To      int      `json:"to"`
	Content string   `json:"content"`
	Images  []string `json:"images"` 
}

func handlePrivateMessage(c *Client, raw json.RawMessage) {
	var in incomingMessage
	if err := json.Unmarshal(raw, &in); err != nil {
		c.Send(errorEvent("invalid message"))
		return
	}

	content := strings.TrimSpace(in.Content)
	images, bad := imageNames(in.Images)
	if bad != "" {
		c.Send(errorEvent(bad))
		return
	}
	switch {
	case content == "" && len(images) == 0: 
		c.Send(errorEvent("message cannot be empty"))
		return
	case utf8.RuneCountInString(content) > maxMessageChars:
		c.Send(errorEvent("message is too long"))
		return
	case in.To == c.userID:
		c.Send(errorEvent("you cannot message yourself"))
		return
	}

	exists, err := db.UserExists(in.To)
	if err != nil {
		log.Println("ws: user lookup:", err)
		c.Send(errorEvent("server error"))
		return
	}
	if !exists {
		c.Send(errorEvent("that user does not exist"))
		return
	}

	id, createdAt, err := db.InsertMessageWithImages(c.userID, in.To, content, images)
	if err != nil {
		log.Println("ws: save message:", err)
		c.Send(errorEvent("could not save message"))
		return
	}

	ev := NewEvent("message", db.Message{
		ID:         int(id),
		SenderID:   c.userID,
		Sender:     c.nickname,
		ReceiverID: in.To,
		Content:    content,
		CreatedAt:  createdAt,
		Images:     imageURLs(images),
		Reactions:  map[string]int{},
	})
	SendToUser(in.To, ev) 
	SendToUser(c.userID, ev)
}

func imageNames(urls []string) ([]string, string) {
	if len(urls) > maxImagesPerMessage {
		return nil, "too many images (max 4)"
	}
	names := make([]string, 0, len(urls))
	for _, u := range urls {
		name := media.NameFromURL(u)
		if name == "" || !media.Exists(name) {
			return nil, "invalid image"
		}
		names = append(names, name)
	}
	return names, ""
}

func imageURLs(names []string) []string {
	urls := make([]string, len(names))
	for i, n := range names {
		urls[i] = media.URL(n)
	}
	return urls
}