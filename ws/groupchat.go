package ws

import (
	"encoding/json"
	"log"
	"strings"
	"unicode/utf8"

	"real-time-forum/db"
)

const maxGroupMessageChars = 1000

func handleGroupMessage(c *Client, raw json.RawMessage) {
	var in groupMessageIn
	if !decode(c, raw, &in) {
		return
	}

	content := strings.TrimSpace(in.Content)
	switch {
	case in.GroupID <= 0:
		c.Send(errorEvent("invalid group"))
		return
	case content == "":
		c.Send(errorEvent("message cannot be empty"))
		return
	case utf8.RuneCountInString(content) > maxGroupMessageChars:
		c.Send(errorEvent("message is too long"))
		return
	}

	isMember, err := db.IsGroupMember(in.GroupID, c.userID)
	if err != nil {
		log.Println("ws: group membership:", err)
		c.Send(errorEvent("server error"))
		return
	}
	if !isMember {
		c.Send(errorEvent("you are not a member of this group"))
		return
	}

	id, createdAt, err := db.InsertGroupMessage(in.GroupID, c.userID, content)
	if err != nil {
		log.Println("ws: save group message:", err)
		c.Send(errorEvent("could not save message"))
		return
	}

	members, err := db.GroupMemberIDs(in.GroupID)
	if err != nil {
		log.Println("ws: group members:", err)
		return 
	}

	avatar, err := db.GetAvatar(c.userID)
	if err != nil {
		log.Println("ws: group message avatar:", err)
	}

	ev := NewEvent(TypeGroupMessage, db.GroupMessage{
		ID:        int(id),
		GroupID:   in.GroupID,
		SenderID:  c.userID,
		Sender:    c.nickname,
		Avatar:    avatar,
		Content:   content,
		CreatedAt: createdAt,
	})
	for _, uid := range members {
		SendToUser(uid, ev)
	}
}